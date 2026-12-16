/*
 * usbmuxd_android_runtime.c
 *
 * Runtime embarcado (in-process) do multiplexador usbmuxd para Android sem root.
 * Substitui usbmuxd/src/main.c:
 *  - Não faz fork/daemonize, não toca em /var/run/usbmuxd nem em /var/lib/lockdown.
 *  - Cria um UNIX domain socket dentro do diretório privado do aplicativo (cacheDir).
 *  - Executa o poll loop de clientes libusbmuxd + FDs libusb em thread dedicada.
 *  - Registra hooks de FD e endereço de socket diretamente no libusbmuxd.
 */

#ifdef HAVE_CONFIG_H
#include <config.h>
#endif

#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <stdarg.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/eventfd.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>
#if defined(__ANDROID__)
#include <android/log.h>
#endif

#include <usbmuxd.h>

#include "utils.h"
#include "client.h"
#include "device.h"
#include "log.h"
#include "preflight.h"
#include "usb.h"
#include "usbmuxd_android_bridge.h"

/* Símbolos globais esperados por módulos internos do usbmuxd */
int should_exit = 0;
int should_discover = 0;
int no_preflight = 1;
unsigned int log_level = LL_INFO;

static pthread_t g_loop_thread;
static atomic_int g_running = 0;
static atomic_int g_loop_alive = 0;
static atomic_uint_fast64_t g_loop_ticks = 0;
static int g_listen_fd = -1;
static int g_stop_eventfd = -1;
static char g_socket_path[256] = {0};
static usbmuxd_android_log_cb_t g_log_cb = NULL;

void log_enable_syslog(void) {}
void log_disable_syslog(void) {}

void usbmuxd_android_get_diag(char *out_buf, size_t out_len)
{
    if (!out_buf || out_len == 0) return;
    struct stat st;
    int sock_ok = (g_socket_path[0] != '\0' && stat(g_socket_path, &st) == 0 && S_ISSOCK(st.st_mode)) ? 1 : 0;
    snprintf(out_buf, out_len,
             "running=%d alive=%d ticks=%llu listen_fd=%d sock_ok=%d usb_devs=%d mux_devs=%d",
             atomic_load(&g_running),
             atomic_load(&g_loop_alive),
             (unsigned long long)atomic_load(&g_loop_ticks),
             g_listen_fd,
             sock_ok,
             usbmuxd_android_device_count(),
             device_get_count(0));
}

/*
 * Sem preflight automático em background: nossa camada JNI/Kotlin gerencia
 * lockdownd/pareamento/ativação de forma isolada por UDID. Assim que o iPhone
 * responde o pacote de versão USBMux, tornamo-lo imediatamente visível aos clientes.
 */
void preflight_device_remove_cb(void *data)
{
    (void)data;
}

void preflight_worker_device_add(struct device_info *info)
{
    device_set_visible(info);
}

void usbmuxd_log(enum loglevel level, const char *fmt, ...)
{
    if ((unsigned int)level > log_level) {
        return;
    }
    char buf[1024];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(buf, sizeof(buf), fmt, ap);
    va_end(ap);

#if defined(__ANDROID__)
    int prio = ANDROID_LOG_INFO;
    if (level <= LL_ERROR) prio = ANDROID_LOG_ERROR;
    else if (level == LL_WARNING) prio = ANDROID_LOG_WARN;
    else if (level >= LL_DEBUG) prio = ANDROID_LOG_DEBUG;
    __android_log_print(prio, "usbmuxd-embedded", "%s", buf);
#endif

    if (g_log_cb) {
        g_log_cb((int)level, "usbmuxd", buf);
    }
}

static void emit_log(int level, const char *msg)
{
    usbmuxd_log((enum loglevel)level, "%s", msg);
}

static int create_android_unix_socket(const char *path)
{
    struct sockaddr_un bind_addr;
    if (strlen(path) >= sizeof(bind_addr.sun_path)) {
        emit_log(1, "Socket path exceeds sun_path limit (108 bytes)");
        return -ENAMETOOLONG;
    }

    unlink(path);

    int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (fd < 0) {
        return -errno;
    }

    int flags = fcntl(fd, F_GETFL, 0);
    if (flags >= 0) {
        fcntl(fd, F_SETFL, flags | O_NONBLOCK);
    }

    memset(&bind_addr, 0, sizeof(bind_addr));
    bind_addr.sun_family = AF_UNIX;
    strncpy(bind_addr.sun_path, path, sizeof(bind_addr.sun_path) - 1);

    if (bind(fd, (struct sockaddr *)&bind_addr, sizeof(bind_addr)) != 0) {
        int err = -errno;
        close(fd);
        return err;
    }

    if (listen(fd, 64) != 0) {
        int err = -errno;
        close(fd);
        unlink(path);
        return err;
    }

    chmod(path, 0600);
    return fd;
}

static void *usbmuxd_event_loop(void *arg)
{
    (void)arg;
    struct fdlist pollfds;
    fdlist_create(&pollfds);

    atomic_store(&g_loop_alive, 1);
    emit_log(4, "Embedded usbmuxd event loop started");

    while (atomic_load(&g_running) && !should_exit) {
        atomic_fetch_add(&g_loop_ticks, 1);

        fdlist_reset(&pollfds);
        if (g_listen_fd >= 0) {
            fdlist_add(&pollfds, FD_LISTEN, g_listen_fd, POLLIN);
        }
        if (g_stop_eventfd >= 0) {
            fdlist_add(&pollfds, FD_USB, g_stop_eventfd, POLLIN);
        }
        client_get_fds(&pollfds);
        usb_get_fds(&pollfds);

        int timeout = usb_get_timeout();
        if (timeout < 0 || timeout > 250) {
            timeout = 250;
        }

        int cnt = poll(pollfds.fds, pollfds.count, timeout);
        if (cnt < 0) {
            if (errno == EINTR) {
                continue;
            }
            usbmuxd_log(LL_ERROR, "poll() error in embedded usbmuxd loop: %s", strerror(errno));
            break;
        }

        /* Processa fila de FDs Android + eventos pendentes libusb */
        int usb_ready = (cnt == 0);
        for (int i = 0; i < pollfds.count && cnt > 0; i++) {
            short rev = pollfds.fds[i].revents;
            if (!rev) {
                continue;
            }
            if (pollfds.fds[i].fd == g_stop_eventfd) {
                uint64_t dummy = 0;
                (void)read(g_stop_eventfd, &dummy, sizeof(dummy));
                should_exit = 1;
                break;
            }
            switch (pollfds.owners[i]) {
                case FD_LISTEN:
                    if (rev & (POLLERR | POLLHUP | POLLNVAL)) {
                        usbmuxd_log(LL_WARNING, "Listen socket revents=0x%x — recriando socket usbmuxd", rev);
                        if (g_listen_fd >= 0) {
                            close(g_listen_fd);
                        }
                        g_listen_fd = create_android_unix_socket(g_socket_path);
                    } else {
                        client_accept(g_listen_fd);
                    }
                    break;
                case FD_CLIENT:
                    /* Garante fechamento imediato quando cliente fecha sem POLLIN/POLLOUT */
                    if ((rev & (POLLERR | POLLHUP | POLLNVAL)) && !(rev & (POLLIN | POLLOUT))) {
                        rev |= POLLIN;
                    }
                    client_process(pollfds.fds[i].fd, rev);
                    break;
                case FD_USB:
                    usb_ready = 1;
                    break;
                default:
                    break;
            }
        }

        if (usb_ready && !should_exit) {
            usb_process();
        }
    }

    atomic_store(&g_loop_alive, 0);
    fdlist_free(&pollfds);
    device_kill_connections();
    usb_shutdown();
    device_shutdown();
    client_shutdown();

    if (g_listen_fd >= 0) {
        close(g_listen_fd);
        g_listen_fd = -1;
    }
    if (g_socket_path[0] != '\0') {
        unlink(g_socket_path);
    }

    emit_log(4, "Embedded usbmuxd event loop stopped cleanly");
    return NULL;
}

int usbmuxd_android_start(
    const char *socket_path,
    const char *lockdown_dir,
    usbmuxd_android_log_cb_t log_cb)
{
    if (atomic_load(&g_running)) {
        return 0;
    }
    if (!socket_path || !lockdown_dir) {
        return -EINVAL;
    }

    signal(SIGPIPE, SIG_IGN);
    g_log_cb = log_cb;
    should_exit = 0;
    log_level = LL_INFO;

    mkdir(lockdown_dir, 0700);
    setenv("USBMUXD_LOCKDOWN_DIR", lockdown_dir, 1);
    setenv("LIBIMOBILEDEVICE_CONFIG_DIR", lockdown_dir, 1);

    snprintf(g_socket_path, sizeof(g_socket_path), "%s", socket_path);

    char sock_addr[320];
    snprintf(sock_addr, sizeof(sock_addr), "UNIX:%s", socket_path);
    setenv("USBMUXD_SOCKET_ADDRESS", sock_addr, 1);
    usbmuxd_set_socket_address(sock_addr);
    usbmuxd_set_android_fd_hooks(usbmuxd_android_inject_fd, usbmuxd_android_eject_fd);

    g_listen_fd = create_android_unix_socket(socket_path);
    if (g_listen_fd < 0) {
        return g_listen_fd;
    }

    g_stop_eventfd = eventfd(0, EFD_NONBLOCK | EFD_CLOEXEC);
    if (g_stop_eventfd < 0) {
        int err = -errno;
        close(g_listen_fd);
        g_listen_fd = -1;
        return err;
    }

    client_init();
    device_init();
    if (usb_init() < 0) {
        device_shutdown();
        client_shutdown();
        close(g_stop_eventfd);
        close(g_listen_fd);
        g_stop_eventfd = -1;
        g_listen_fd = -1;
        return -EIO;
    }

    atomic_store(&g_running, 1);
    int pr = pthread_create(&g_loop_thread, NULL, usbmuxd_event_loop, NULL);
    if (pr != 0) {
        atomic_store(&g_running, 0);
        usb_shutdown();
        device_shutdown();
        client_shutdown();
        close(g_stop_eventfd);
        close(g_listen_fd);
        g_stop_eventfd = -1;
        g_listen_fd = -1;
        return -pr;
    }

    return 0;
}

void usbmuxd_android_stop(void)
{
    if (!atomic_exchange(&g_running, 0)) {
        return;
    }
    should_exit = 1;
    if (g_stop_eventfd >= 0) {
        uint64_t one = 1;
        (void)write(g_stop_eventfd, &one, sizeof(one));
    }
    pthread_join(g_loop_thread, NULL);
    if (g_stop_eventfd >= 0) {
        close(g_stop_eventfd);
        g_stop_eventfd = -1;
    }
    usbmuxd_set_android_fd_hooks(NULL, NULL);
}
