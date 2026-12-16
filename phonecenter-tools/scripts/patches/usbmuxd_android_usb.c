/*
 * usbmuxd_android_usb.c
 *
 * Substituição non-root de usbmuxd/src/usb.c para Android NDK (ARM64).
 *
 * Arquitetura crítica sem root:
 *  1. Configura LIBUSB_OPTION_NO_DEVICE_DISCOVERY ANTES de libusb_init() para evitar
 *     qualquer varredura em /dev/bus/usb bloqueada pelo SELinux.
 *  2. Recebe File Descriptors do android.hardware.usb.UsbManager via fila thread-safe
 *     + eventfd, executando TODAS as chamadas libusb na thread única do loop usbmuxd.
 *  3. Envolve dup(android_fd) com libusb_wrap_sys_device(), seleciona a configuração
 *     Apple USBMux (Class 0xFF / SubClass 0xFE / Protocol 0x02), reivindica a interface,
 *     lê o iSerialNumber (UDID) e inicia 3 loops paralelos de Bulk IN (NUM_RX_LOOPS).
 *  4. Gerencia múltiplos iPhones simultâneos em Hub USB-C energizado isolados por
 *     (bus, address) e android_fd original.
 */

#ifdef HAVE_CONFIG_H
#include <config.h>
#endif

#include <errno.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/eventfd.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

#include <libusb.h>
#include <libimobiledevice-glue/collection.h>

#include "usb.h"
#include "log.h"
#include "device.h"
#include "utils.h"
#include "usbmuxd_android_bridge.h"

#define NUM_RX_LOOPS 3
#define ANDROID_CMD_TIMEOUT_SEC 6

struct usb_device {
    libusb_device_handle *handle;
    uint8_t bus;
    uint8_t address;
    int original_fd;      /* FD reportado pela camada Kotlin (chave de lookup para remoção) */
    int owned_fd;         /* dup(original_fd) fechado apenas após libusb_close() */
    char serial[256];
    int alive;
    uint8_t interface;
    uint8_t ep_in;
    uint8_t ep_out;
    struct collection rx_xfers;
    struct collection tx_xfers;
    int wMaxPacketSize;
    uint64_t speed;
    struct libusb_device_descriptor devdesc;
};

typedef enum {
    CMD_ADD_FD = 1,
    CMD_REMOVE_FD = 2
} android_usb_cmd_type_t;

struct android_usb_cmd {
    android_usb_cmd_type_t type;
    int original_fd;
    int owned_fd;
    uint8_t bus;
    uint8_t address;
    char *out_udid;
    size_t out_udid_len;
    int result;
    int done;
    pthread_mutex_t wait_mtx;
    pthread_cond_t wait_cond;
    struct android_usb_cmd *next;
};

static struct collection g_device_list;
static libusb_context *g_usb_ctx = NULL;
static int g_cmd_eventfd = -1;
static pthread_mutex_t g_cmd_queue_mtx = PTHREAD_MUTEX_INITIALIZER;
static struct android_usb_cmd *g_cmd_head = NULL;
static struct android_usb_cmd *g_cmd_tail = NULL;

/* ----------------------- Desconexão e limpeza de URBs ----------------------- */

static void usb_disconnect(struct usb_device *dev)
{
    if (!dev) {
        return;
    }

    if (dev->handle) {
        FOREACH(struct libusb_transfer *xfer, &dev->rx_xfers) {
            libusb_cancel_transfer(xfer);
        } ENDFOREACH

        FOREACH(struct libusb_transfer *xfer, &dev->tx_xfers) {
            libusb_cancel_transfer(xfer);
        } ENDFOREACH

        int drain_guard = 0;
        while ((collection_count(&dev->rx_xfers) > 0 || collection_count(&dev->tx_xfers) > 0) &&
               drain_guard < 500) {
            struct timeval tv = {0, 2000};
            int res = libusb_handle_events_timeout(g_usb_ctx, &tv);
            if (res < 0) {
                usbmuxd_log(LL_ERROR, "libusb_handle_events_timeout during disconnect: %s",
                            libusb_error_name(res));
                break;
            }
            drain_guard++;
        }

        libusb_release_interface(dev->handle, dev->interface);
        libusb_close(dev->handle);
        dev->handle = NULL;
    }

    collection_free(&dev->tx_xfers);
    collection_free(&dev->rx_xfers);

    /* Fecha nosso dup() SOMENTE após libusb_close() concluir */
    if (dev->owned_fd >= 0) {
        close(dev->owned_fd);
        dev->owned_fd = -1;
    }

    collection_remove(&g_device_list, dev);
    free(dev);
}

static void reap_dead_devices(void)
{
    FOREACH(struct usb_device *usbdev, &g_device_list) {
        if (!usbdev->alive) {
            usbmuxd_log(LL_INFO, "Reaping disconnected iPhone %s (bus=%u addr=%u fd=%d)",
                        usbdev->serial, usbdev->bus, usbdev->address, usbdev->original_fd);
            device_remove(usbdev);
            usb_disconnect(usbdev);
        }
    } ENDFOREACH
}

/* ------------------------- Callbacks Bulk TX / RX --------------------------- */

static void tx_callback(struct libusb_transfer *xfer)
{
    struct usb_device *dev = (struct usb_device *)xfer->user_data;
    if (xfer->status != LIBUSB_TRANSFER_COMPLETED) {
        if (xfer->status != LIBUSB_TRANSFER_CANCELLED) {
            usbmuxd_log(LL_WARNING, "TX error on dev %u-%u (%s): status=%d",
                        dev->bus, dev->address, dev->serial, xfer->status);
        }
        dev->alive = 0;
    }
    if (xfer->buffer) {
        free(xfer->buffer);
    }
    collection_remove(&dev->tx_xfers, xfer);
    libusb_free_transfer(xfer);
}

int usb_send(struct usb_device *dev, const unsigned char *buf, int length)
{
    if (!dev || !dev->handle || !dev->alive) {
        return -ENODEV;
    }

    struct libusb_transfer *xfer = libusb_alloc_transfer(0);
    if (!xfer) {
        return -ENOMEM;
    }

    libusb_fill_bulk_transfer(xfer, dev->handle, dev->ep_out,
                              (unsigned char *)buf, length, tx_callback, dev, 0);
    int res = libusb_submit_transfer(xfer);
    if (res < 0) {
        usbmuxd_log(LL_ERROR, "Failed TX submit len=%d on dev %u-%u: %s",
                    length, dev->bus, dev->address, libusb_error_name(res));
        libusb_free_transfer(xfer);
        return res;
    }
    collection_add(&dev->tx_xfers, xfer);

    /* Zero Length Packet obrigatório quando payload é múltiplo exato de wMaxPacketSize */
    if (dev->wMaxPacketSize > 0 && (length % dev->wMaxPacketSize) == 0) {
        struct libusb_transfer *zlp = libusb_alloc_transfer(0);
        if (zlp) {
            unsigned char *zbuf = (unsigned char *)malloc(1);
            libusb_fill_bulk_transfer(zlp, dev->handle, dev->ep_out,
                                      zbuf, 0, tx_callback, dev, 0);
            if (libusb_submit_transfer(zlp) == 0) {
                collection_add(&dev->tx_xfers, zlp);
            } else {
                free(zbuf);
                libusb_free_transfer(zlp);
            }
        }
    }
    return 0;
}

static void rx_callback(struct libusb_transfer *xfer)
{
    struct usb_device *dev = (struct usb_device *)xfer->user_data;
    if (xfer->status == LIBUSB_TRANSFER_COMPLETED) {
        device_data_input(dev, xfer->buffer, (uint32_t)xfer->actual_length);
        if (dev->alive) {
            int sub = libusb_submit_transfer(xfer);
            if (sub == 0) {
                return;
            }
            usbmuxd_log(LL_WARNING, "RX resubmit failed on dev %u-%u (%s): %s",
                        dev->bus, dev->address, dev->serial, libusb_error_name(sub));
        }
    } else if (xfer->status != LIBUSB_TRANSFER_CANCELLED) {
        usbmuxd_log(LL_INFO, "RX stopped on dev %u-%u (%s): status=%d",
                    dev->bus, dev->address, dev->serial, xfer->status);
    }

    free(xfer->buffer);
    collection_remove(&dev->rx_xfers, xfer);
    libusb_free_transfer(xfer);
    dev->alive = 0;
}

static int start_rx_loop(struct usb_device *dev)
{
    struct libusb_transfer *xfer = libusb_alloc_transfer(0);
    if (!xfer) {
        return -ENOMEM;
    }
    unsigned char *buf = (unsigned char *)malloc(USB_MRU);
    if (!buf) {
        libusb_free_transfer(xfer);
        return -ENOMEM;
    }
    libusb_fill_bulk_transfer(xfer, dev->handle, dev->ep_in, buf, USB_MRU, rx_callback, dev, 0);
    int res = libusb_submit_transfer(xfer);
    if (res != 0) {
        usbmuxd_log(LL_ERROR, "Failed RX submit on dev %u-%u: %s",
                    dev->bus, dev->address, libusb_error_name(res));
        free(buf);
        libusb_free_transfer(xfer);
        return res;
    }
    collection_add(&dev->rx_xfers, xfer);
    return 0;
}

/* ---------------- Seleção de Configuração e Interface USBMux ---------------- */

static int select_apple_mux_configuration(
    libusb_device *dev,
    struct usb_device *usbdev,
    libusb_device_handle *handle)
{
    int current_config = 0;
    int res = libusb_get_configuration(handle, &current_config);
    if (res != 0) {
        usbmuxd_log(LL_WARNING, "libusb_get_configuration failed (%s), assuming 0",
                    libusb_error_name(res));
        current_config = 0;
    }

    /*
     * CRÍTICO NO ANDROID / SAMSUNG ONE UI (Galaxy Tab S9):
     * iPhones modernos expõem normalmente:
     *   - Config 1: PTP apenas
     *   - Config 2: iPod Audio + HID
     *   - Config 3: PTP + Apple USBMux (FF/FE/02) — LIMPA, SEM driver Ethernet
     *   - Config 4: PTP + Apple USBMux + Apple USB Ethernet (ipheth / CDC-NCM)
     *
     * Escolher Config 4 faz o subsistema USB/Ethernet do Android reagir à interface
     * de rede recém-exposta e frequentemente causa re-enumeração (002/002 -> 002/003)
     * 2 segundos depois. Portanto:
     *   1) Se current_config JÁ tem USBMux, mantém sem chamar set_configuration();
     *   2) Caso contrário, prefere a config com USBMux SEM Ethernet (menor número de interfaces);
     *   3) Em último caso, usa qualquer config que tenha USBMux.
     */
    int best_cfg_val = -1;
    int best_score = -1;
    uint8_t best_intf = 0, best_ep_in = 0, best_ep_out = 0;
    int best_num_intfs = 0;

    for (int j = 1; j <= usbdev->devdesc.bNumConfigurations; j++) {
        struct libusb_config_descriptor *config = NULL;
        res = libusb_get_config_descriptor_by_value(dev, (uint8_t)j, &config);
        if (res != 0 || !config) {
            continue;
        }

        int has_mux = 0;
        int has_eth = 0;
        uint8_t cand_intf = 0, cand_ep_in = 0, cand_ep_out = 0;

        for (int k = 0; k < config->bNumInterfaces; k++) {
            const struct libusb_interface_descriptor *intf = &config->interface[k].altsetting[0];
            if ((intf->bInterfaceClass == 0x02 && (intf->bInterfaceSubClass == 0x0D || intf->bInterfaceSubClass == 0x06)) ||
                (intf->bInterfaceClass == 0xFF && intf->bInterfaceSubClass == 0xFD)) {
                has_eth = 1;
            }
            if (!has_mux &&
                intf->bInterfaceClass == INTERFACE_CLASS &&
                intf->bInterfaceSubClass == INTERFACE_SUBCLASS &&
                intf->bInterfaceProtocol == INTERFACE_PROTOCOL &&
                intf->bNumEndpoints == 2) {

                uint8_t ep0 = intf->endpoint[0].bEndpointAddress;
                uint8_t ep1 = intf->endpoint[1].bEndpointAddress;
                if ((ep0 & 0x80) == LIBUSB_ENDPOINT_OUT && (ep1 & 0x80) == LIBUSB_ENDPOINT_IN) {
                    cand_intf = intf->bInterfaceNumber;
                    cand_ep_out = ep0;
                    cand_ep_in = ep1;
                    has_mux = 1;
                } else if ((ep1 & 0x80) == LIBUSB_ENDPOINT_OUT && (ep0 & 0x80) == LIBUSB_ENDPOINT_IN) {
                    cand_intf = intf->bInterfaceNumber;
                    cand_ep_out = ep1;
                    cand_ep_in = ep0;
                    has_mux = 1;
                }
            }
        }

        if (has_mux) {
            int score = 100;
            if (config->bConfigurationValue == current_config) {
                score += 1000; /* Já ativa — zero disruptura no barramento USB */
            }
            if (!has_eth) {
                score += 200; /* Evita interface Ethernet/CDC-NCM no Android */
            }
            score -= config->bNumInterfaces; /* Prefere configuração mais enxuta */

            usbmuxd_log(LL_INFO, "USB cfg=%d (intfs=%d, mux=1, eth=%d, score=%d) on dev %u-%u",
                        config->bConfigurationValue, config->bNumInterfaces, has_eth, score,
                        usbdev->bus, usbdev->address);

            if (score > best_score) {
                best_score = score;
                best_cfg_val = config->bConfigurationValue;
                best_intf = cand_intf;
                best_ep_in = cand_ep_in;
                best_ep_out = cand_ep_out;
                best_num_intfs = config->bNumInterfaces;
            }
        }

        libusb_free_config_descriptor(config);
    }

    if (best_cfg_val < 0) {
        usbmuxd_log(LL_ERROR, "Apple USBMux interface (FF/FE/02) not found on dev %u-%u",
                    usbdev->bus, usbdev->address);
        return -ENODEV;
    }

    usbdev->interface = best_intf;
    usbdev->ep_in = best_ep_in;
    usbdev->ep_out = best_ep_out;

    if (current_config != best_cfg_val) {
        usbmuxd_log(LL_INFO, "Switching USB config %d -> %d (intfs=%d) on dev %u-%u",
                    current_config, best_cfg_val, best_num_intfs, usbdev->bus, usbdev->address);

        /* Destaca drivers de kernel da configuração atual antes de trocar */
        struct libusb_config_descriptor *cur_cfg_desc = NULL;
        if (current_config > 0 && libusb_get_config_descriptor_by_value(dev, (uint8_t)current_config, &cur_cfg_desc) == 0 && cur_cfg_desc) {
            for (int k = 0; k < cur_cfg_desc->bNumInterfaces; k++) {
                int ifnum = cur_cfg_desc->interface[k].altsetting[0].bInterfaceNumber;
                if (libusb_kernel_driver_active(handle, ifnum) == 1) {
                    libusb_detach_kernel_driver(handle, ifnum);
                }
            }
            libusb_free_config_descriptor(cur_cfg_desc);
        }

        res = libusb_set_configuration(handle, best_cfg_val);
        if (res != 0) {
            usbmuxd_log(LL_WARNING, "libusb_set_configuration(%d) failed: %s",
                        best_cfg_val, libusb_error_name(res));
            return res;
        }
    } else {
        usbmuxd_log(LL_INFO, "Keeping active USB config %d (USBMux ready) on dev %u-%u",
                    current_config, usbdev->bus, usbdev->address);
    }

    if (libusb_kernel_driver_active(handle, usbdev->interface) == 1) {
        libusb_detach_kernel_driver(handle, usbdev->interface);
    }

    res = libusb_claim_interface(handle, usbdev->interface);
    if (res != 0) {
        usbmuxd_log(LL_ERROR, "libusb_claim_interface(%u) failed on %u-%u: %s",
                    usbdev->interface, usbdev->bus, usbdev->address, libusb_error_name(res));
        return res;
    }

    return 0;
}

static int read_and_format_udid(
    libusb_device_handle *handle,
    uint8_t serial_idx,
    char *out_serial,
    size_t out_len)
{
    unsigned char raw[256];
    memset(raw, 0, sizeof(raw));

    int len = libusb_get_string_descriptor_ascii(handle, serial_idx, raw, (int)(sizeof(raw) - 2));
    if (len <= 0) {
        usbmuxd_log(LL_ERROR, "libusb_get_string_descriptor_ascii(iSerial=%u) failed: %d",
                    serial_idx, len);
        return (len < 0) ? len : -EIO;
    }
    raw[len] = '\0';

    /*
     * CRÍTICO (iPhones A12+ / iOS moderno):
     * O descritor USB UTF-16LE do iSerialNumber frequentemente inclui um caractere
     * NUL final (0x0000), fazendo libusb_get_string_descriptor_ascii() retornar len=25
     * enquanto strlen(raw)==24. Como libusbmuxd::sanitize_udid() testa strlen()==24 e
     * insere o hífen no índice 8, precisamos medir com strlen() após aparar controles/espaços.
     */
    size_t slen = strlen((const char *)raw);
    while (slen > 0 && raw[slen - 1] <= 0x20) {
        raw[--slen] = '\0';
    }

    /* Formato Apple moderno (iPhone XS/11..16+, 24 dígitos hex -> XXXXXXXX-XXXXXXXXXXXXXXXX) */
    if (slen == 24 && (size_t)(slen + 2) <= out_len) {
        memcpy(out_serial, raw, 8);
        out_serial[8] = '-';
        memcpy(out_serial + 9, raw + 8, 16);
        out_serial[25] = '\0';
    } else {
        snprintf(out_serial, out_len, "%s", (const char *)raw);
    }

    usbmuxd_log(LL_INFO, "Parsed iSerialNumber (rawLen=%d, slen=%zu) -> UDID=%s",
                len, slen, out_serial);
    return 0;
}

/* ---------------- Execução de Comandos na Thread do Loop USB ---------------- */

static int handle_cmd_add_fd(struct android_usb_cmd *cmd)
{
    /* Impede registro duplicado do mesmo FD ou mesmo endereço no Hub */
    FOREACH(struct usb_device *existing, &g_device_list) {
        if (existing->original_fd == cmd->original_fd ||
            (existing->bus == cmd->bus && existing->address == cmd->address && existing->alive)) {
            if (cmd->out_udid && cmd->out_udid_len > 0) {
                snprintf(cmd->out_udid, cmd->out_udid_len, "%s", existing->serial);
            }
            close(cmd->owned_fd);
            cmd->owned_fd = -1;
            return 0;
        }
    } ENDFOREACH

    libusb_device_handle *handle = NULL;
    int res = libusb_wrap_sys_device(g_usb_ctx, (intptr_t)cmd->owned_fd, &handle);
    if (res != 0 || !handle) {
        usbmuxd_log(LL_ERROR, "libusb_wrap_sys_device(fd=%d) failed: %s",
                    cmd->owned_fd, libusb_error_name(res));
        close(cmd->owned_fd);
        cmd->owned_fd = -1;
        return res != 0 ? res : -EIO;
    }

    libusb_device *dev = libusb_get_device(handle);
    struct libusb_device_descriptor devdesc;
    res = libusb_get_device_descriptor(dev, &devdesc);
    if (res != 0) {
        usbmuxd_log(LL_ERROR, "libusb_get_device_descriptor failed: %s", libusb_error_name(res));
        libusb_close(handle);
        close(cmd->owned_fd);
        return res;
    }

    if (devdesc.idVendor != VID_APPLE) {
        usbmuxd_log(LL_WARNING, "Ignoring non-Apple USB device %04x:%04x",
                    devdesc.idVendor, devdesc.idProduct);
        libusb_close(handle);
        close(cmd->owned_fd);
        return -EINVAL;
    }

    struct usb_device *usbdev = (struct usb_device *)calloc(1, sizeof(struct usb_device));
    if (!usbdev) {
        libusb_close(handle);
        close(cmd->owned_fd);
        return -ENOMEM;
    }

    uint8_t detected_bus = libusb_get_bus_number(dev);
    uint8_t detected_addr = libusb_get_device_address(dev);
    usbdev->bus = (detected_bus != 0) ? detected_bus : cmd->bus;
    usbdev->address = (detected_addr != 0) ? detected_addr : cmd->address;
    usbdev->original_fd = cmd->original_fd;
    usbdev->owned_fd = cmd->owned_fd;
    usbdev->handle = handle;
    usbdev->devdesc = devdesc;
    usbdev->alive = 1;
    collection_init(&usbdev->rx_xfers);
    collection_init(&usbdev->tx_xfers);

    res = select_apple_mux_configuration(dev, usbdev, handle);
    if (res != 0) {
        usb_disconnect(usbdev);
        return res;
    }

    usbdev->wMaxPacketSize = libusb_get_max_packet_size(dev, usbdev->ep_out);
    if (usbdev->wMaxPacketSize <= 0) {
        usbdev->wMaxPacketSize = 512;
    }

    switch (libusb_get_device_speed(dev)) {
        case LIBUSB_SPEED_LOW:        usbdev->speed = 1500000ULL; break;
        case LIBUSB_SPEED_FULL:       usbdev->speed = 12000000ULL; break;
        case LIBUSB_SPEED_SUPER:      usbdev->speed = 5000000000ULL; break;
        case LIBUSB_SPEED_SUPER_PLUS: usbdev->speed = 10000000000ULL; break;
        case LIBUSB_SPEED_HIGH:
        default:                      usbdev->speed = 480000000ULL; break;
    }

    res = read_and_format_udid(handle, devdesc.iSerialNumber, usbdev->serial, sizeof(usbdev->serial));
    if (res != 0) {
        usb_disconnect(usbdev);
        return res;
    }

    /* Se o mesmo iPhone re-enumerou em novo endereço (ex.: 2-2 -> 2-3), remove a sessão antiga antes */
    FOREACH(struct usb_device *old_dev, &g_device_list) {
        if (strcmp(old_dev->serial, usbdev->serial) == 0) {
            usbmuxd_log(LL_INFO, "Replacing stale USB session for UDID=%s (old %u-%u fd=%d -> new %u-%u fd=%d)",
                        usbdev->serial, old_dev->bus, old_dev->address, old_dev->original_fd,
                        usbdev->bus, usbdev->address, usbdev->original_fd);
            old_dev->alive = 0;
            device_remove(old_dev);
            usb_disconnect(old_dev);
        }
    } ENDFOREACH

    collection_add(&g_device_list, usbdev);

    if (device_add(usbdev) < 0) {
        usbmuxd_log(LL_ERROR, "device_add() failed for UDID=%s", usbdev->serial);
        usb_disconnect(usbdev);
        return -EIO;
    }

    int started = 0;
    for (int i = 0; i < NUM_RX_LOOPS; i++) {
        if (start_rx_loop(usbdev) == 0) {
            started++;
        }
    }
    if (started == 0) {
        usbmuxd_log(LL_ERROR, "Failed to start any Bulk RX loop for UDID=%s", usbdev->serial);
        device_remove(usbdev);
        usb_disconnect(usbdev);
        return -EIO;
    }

    if (cmd->out_udid && cmd->out_udid_len > 0) {
        snprintf(cmd->out_udid, cmd->out_udid_len, "%s", usbdev->serial);
    }

    usbmuxd_log(LL_NOTICE,
                "Registered iPhone UDID=%s PID=0x%04x bus=%u addr=%u ep=%02x/%02x rxLoops=%d",
                usbdev->serial, devdesc.idProduct, usbdev->bus, usbdev->address,
                usbdev->ep_in, usbdev->ep_out, started);
    return 0;
}

static int handle_cmd_remove_fd(struct android_usb_cmd *cmd)
{
    int found = 0;
    FOREACH(struct usb_device *usbdev, &g_device_list) {
        if (usbdev->original_fd == cmd->original_fd) {
            usbmuxd_log(LL_INFO, "Ejecting iPhone UDID=%s (fd=%d)",
                        usbdev->serial, cmd->original_fd);
            usbdev->alive = 0;
            device_remove(usbdev);
            usb_disconnect(usbdev);
            found = 1;
            break;
        }
    } ENDFOREACH
    return found ? 0 : -ENOENT;
}

static void drain_command_queue(void)
{
    uint64_t ev_val = 0;
    if (g_cmd_eventfd >= 0) {
        while (read(g_cmd_eventfd, &ev_val, sizeof(ev_val)) > 0) {}
    }

    for (;;) {
        pthread_mutex_lock(&g_cmd_queue_mtx);
        struct android_usb_cmd *cmd = g_cmd_head;
        if (cmd) {
            g_cmd_head = cmd->next;
            if (!g_cmd_head) {
                g_cmd_tail = NULL;
            }
        }
        pthread_mutex_unlock(&g_cmd_queue_mtx);

        if (!cmd) {
            break;
        }

        int rc = (cmd->type == CMD_ADD_FD) ? handle_cmd_add_fd(cmd) : handle_cmd_remove_fd(cmd);

        pthread_mutex_lock(&cmd->wait_mtx);
        cmd->result = rc;
        cmd->done = 1;
        pthread_cond_signal(&cmd->wait_cond);
        pthread_mutex_unlock(&cmd->wait_mtx);
    }
}

static int enqueue_and_wait_cmd(struct android_usb_cmd *cmd)
{
    if (g_cmd_eventfd < 0 || !g_usb_ctx) {
        return -ENODEV;
    }

    cmd->result = -ETIMEDOUT;
    cmd->done = 0;
    cmd->next = NULL;
    pthread_mutex_init(&cmd->wait_mtx, NULL);
    pthread_cond_init(&cmd->wait_cond, NULL);

    pthread_mutex_lock(&g_cmd_queue_mtx);
    if (g_cmd_tail) {
        g_cmd_tail->next = cmd;
        g_cmd_tail = cmd;
    } else {
        g_cmd_head = g_cmd_tail = cmd;
    }
    pthread_mutex_unlock(&g_cmd_queue_mtx);

    uint64_t one = 1;
    ssize_t w = write(g_cmd_eventfd, &one, sizeof(one));
    (void)w;

    struct timespec ts;
    clock_gettime(CLOCK_REALTIME, &ts);
    ts.tv_sec += ANDROID_CMD_TIMEOUT_SEC;

    pthread_mutex_lock(&cmd->wait_mtx);
    while (!cmd->done) {
        int wr = pthread_cond_timedwait(&cmd->wait_cond, &cmd->wait_mtx, &ts);
        if (wr == ETIMEDOUT) {
            break;
        }
    }
    int rc = cmd->result;
    pthread_mutex_unlock(&cmd->wait_mtx);

    pthread_cond_destroy(&cmd->wait_cond);
    pthread_mutex_destroy(&cmd->wait_mtx);
    return rc;
}

/* ------------------- API Pública da Bridge Android FD ----------------------- */

int usbmuxd_android_inject_fd(
    int android_fd,
    int bus_num,
    int dev_addr,
    char *out_udid,
    size_t out_udid_len)
{
    if (android_fd < 0) {
        return -EINVAL;
    }
    int owned_fd = dup(android_fd);
    if (owned_fd < 0) {
        return -errno;
    }

    struct android_usb_cmd cmd;
    memset(&cmd, 0, sizeof(cmd));
    cmd.type = CMD_ADD_FD;
    cmd.original_fd = android_fd;
    cmd.owned_fd = owned_fd;
    cmd.bus = (uint8_t)(bus_num & 0xFF);
    cmd.address = (uint8_t)(dev_addr & 0xFF);
    cmd.out_udid = out_udid;
    cmd.out_udid_len = out_udid_len;

    int rc = enqueue_and_wait_cmd(&cmd);
    if (rc == -ETIMEDOUT && cmd.owned_fd >= 0) {
        close(cmd.owned_fd);
    }
    return rc;
}

int usbmuxd_android_eject_fd(int android_fd)
{
    if (android_fd < 0) {
        return -EINVAL;
    }
    struct android_usb_cmd cmd;
    memset(&cmd, 0, sizeof(cmd));
    cmd.type = CMD_REMOVE_FD;
    cmd.original_fd = android_fd;
    cmd.owned_fd = -1;
    return enqueue_and_wait_cmd(&cmd);
}

int usbmuxd_android_device_count(void)
{
    return collection_count(&g_device_list);
}

/* ---------------- Implementação do Contrato usbmuxd/src/usb.h --------------- */

int usb_init(void)
{
    /*
     * PASSO CRÍTICO NO ANDROID SEM ROOT (libusb 1.0.27+):
     * Usa libusb_init_context() com LIBUSB_OPTION_NO_DEVICE_DISCOVERY diretamente na
     * criação do contexto para impedir qualquer leitura de /dev/bus/usb ou netlink udev.
     */
    struct libusb_init_option options[1];
    options[0].option = LIBUSB_OPTION_NO_DEVICE_DISCOVERY;
    options[0].value.ival = 0;

    int res = libusb_init_context(&g_usb_ctx, options, 1);
    if (res != LIBUSB_SUCCESS) {
        usbmuxd_log(LL_FATAL, "libusb_init_context failed on Android: %s", libusb_error_name(res));
        return -1;
    }

    g_cmd_eventfd = eventfd(0, EFD_NONBLOCK | EFD_CLOEXEC);
    if (g_cmd_eventfd < 0) {
        usbmuxd_log(LL_FATAL, "eventfd creation failed: %s", strerror(errno));
        libusb_exit(g_usb_ctx);
        g_usb_ctx = NULL;
        return -1;
    }

    collection_init(&g_device_list);
    usbmuxd_log(LL_NOTICE, "Android non-root libusb backend initialized (FD injection mode)");
    return 0;
}

void usb_shutdown(void)
{
    drain_command_queue();
    FOREACH(struct usb_device *usbdev, &g_device_list) {
        device_remove(usbdev);
        usb_disconnect(usbdev);
    } ENDFOREACH
    collection_free(&g_device_list);

    if (g_cmd_eventfd >= 0) {
        close(g_cmd_eventfd);
        g_cmd_eventfd = -1;
    }
    if (g_usb_ctx) {
        libusb_exit(g_usb_ctx);
        g_usb_ctx = NULL;
    }
}

int usb_discover(void)
{
    /* Descoberta passiva desabilitada: dispositivos entram via UsbManager -> inject_fd */
    return collection_count(&g_device_list);
}

void usb_autodiscover(int enable)
{
    (void)enable;
}

const char *usb_get_serial(struct usb_device *dev)
{
    return (dev && dev->handle) ? dev->serial : NULL;
}

uint32_t usb_get_location(struct usb_device *dev)
{
    return (dev && dev->handle) ? (((uint32_t)dev->bus << 16) | (uint32_t)dev->address) : 0;
}

uint16_t usb_get_pid(struct usb_device *dev)
{
    return (dev && dev->handle) ? dev->devdesc.idProduct : 0;
}

uint64_t usb_get_speed(struct usb_device *dev)
{
    return (dev && dev->handle) ? dev->speed : 0;
}

void usb_get_fds(struct fdlist *list)
{
    if (g_cmd_eventfd >= 0) {
        fdlist_add(list, FD_USB, g_cmd_eventfd, POLLIN);
    }
    if (!g_usb_ctx) {
        return;
    }
    const struct libusb_pollfd **usbfds = libusb_get_pollfds(g_usb_ctx);
    if (!usbfds) {
        return;
    }
    for (const struct libusb_pollfd **p = usbfds; *p; p++) {
        fdlist_add(list, FD_USB, (*p)->fd, (*p)->events);
    }
    libusb_free_pollfds(usbfds);
}

int usb_get_timeout(void)
{
    if (!g_usb_ctx) {
        return 100;
    }
    struct timeval tv;
    int res = libusb_get_next_timeout(g_usb_ctx, &tv);
    if (res <= 0) {
        return 100;
    }
    int msec = (int)(tv.tv_sec * 1000 + tv.tv_usec / 1000);
    return (msec > 100) ? 100 : msec;
}

int usb_process(void)
{
    drain_command_queue();
    if (!g_usb_ctx) {
        return 0;
    }
    struct timeval tv = {0, 0};
    int res = libusb_handle_events_timeout(g_usb_ctx, &tv);
    reap_dead_devices();
    return res;
}

int usb_process_timeout(int msec)
{
    drain_command_queue();
    if (!g_usb_ctx) {
        return 0;
    }
    struct timeval tv;
    tv.tv_sec = msec / 1000;
    tv.tv_usec = (msec % 1000) * 1000;
    int res = libusb_handle_events_timeout(g_usb_ctx, &tv);
    reap_dead_devices();
    return res;
}
