#ifndef USBMUXD_ANDROID_BRIDGE_H
#define USBMUXD_ANDROID_BRIDGE_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/**
 * Callback de log redirecionado do núcleo C (usbmuxd/libusb) para JNI/Kotlin.
 * level: 0=FATAL, 1=ERROR, 2=WARNING, 3=NOTICE, 4=INFO, 5=DEBUG
 */
typedef void (*usbmuxd_android_log_cb_t)(int level, const char *tag, const char *message);

/**
 * Inicializa o multiplexador usbmuxd embarcado em thread dedicada (sem root),
 * escutando em um UNIX domain socket privado do app Android.
 *
 * @param socket_path  Ex.: "/data/user/0/com.applebatch.activator/cache/usbmuxd.sock"
 * @param lockdown_dir Ex.: "/data/user/0/com.applebatch.activator/files/lockdown"
 * @param log_cb       Callback opcional para console em tempo real no Compose
 * @return 0 em sucesso, negativo em caso de erro
 */
int usbmuxd_android_start(
    const char *socket_path,
    const char *lockdown_dir,
    usbmuxd_android_log_cb_t log_cb
);

/**
 * Encerra limpo a thread do multiplexador, cancela todas as transferências libusb
 * pendentes, fecha handles/FDs duplicados e remove o socket Unix.
 */
void usbmuxd_android_stop(void);

/**
 * Injeta um File Descriptor obtido via android.hardware.usb.UsbDeviceConnection.getFileDescriptor()
 * diretamente na thread I/O do usbmuxd embarcado (via eventfd + libusb_wrap_sys_device).
 *
 * O FD passado é duplicado internamente com dup() para isolamento completo contra
 * fechamentos assíncronos ou reciclagem de descritores pela camada Java/Kotlin.
 *
 * @param android_fd   File Descriptor bruto da API Android UsbManager
 * @param bus_num      Número do barramento USB (extraído de /dev/bus/usb/BBB/DDD)
 * @param dev_addr     Endereço do dispositivo no barramento (DDD)
 * @param out_udid     Buffer de saída para o UDID normalizado do iPhone
 * @param out_udid_len Tamanho do buffer out_udid (recomendado >= 64)
 * @return 0 em sucesso, código de erro negativo caso contrário
 */
int usbmuxd_android_inject_fd(
    int android_fd,
    int bus_num,
    int dev_addr,
    char *out_udid,
    size_t out_udid_len
);

/**
 * Remove o iPhone associado ao File Descriptor original da camada Kotlin,
 * cancelando URBs ativas, liberando a interface USB e encerrando o dup(fd).
 *
 * @param android_fd File Descriptor original usado em usbmuxd_android_inject_fd
 * @return 0 em sucesso, -ENOENT se já removido
 */
int usbmuxd_android_eject_fd(int android_fd);

/**
 * Retorna a contagem atual de iPhones ativos no multiplexador embarcado.
 */
int usbmuxd_android_device_count(void);

/**
 * Escreve resumo de diagnóstico interno (loop, socket, dispositivos USB/mux) em out_buf.
 */
void usbmuxd_android_get_diag(char *out_buf, size_t out_len);

#ifdef __cplusplus
}
#endif

#endif /* USBMUXD_ANDROID_BRIDGE_H */
