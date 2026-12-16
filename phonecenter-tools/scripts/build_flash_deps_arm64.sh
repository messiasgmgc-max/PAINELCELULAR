#!/usr/bin/env bash
set -euo pipefail

# Cross-compiles Phase 2 Flash dependencies for Android arm64-v8a (API 26):
#   1. libzip (static, for streaming .ipsw ZIP entries)
#   2. libirecovery (static, patched with irecv_open_with_android_fd for non-root Android USB FDs)

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
NDK="${ANDROID_NDK_HOME:-/opt/android-sdk/ndk/26.3.11579264}"
TOOLCHAIN="$NDK/toolchains/llvm/prebuilt/linux-x86_64"
PREFIX="$ROOT_DIR/app/src/main/cpp/third_party/arm64-v8a"
BUILD_ROOT="$ROOT_DIR/.native-build"
SRC_DIR="$BUILD_ROOT/src"
STAMP_DIR="$BUILD_ROOT/stamps-arm64-v8a-api26"

mkdir -p "$SRC_DIR" "$STAMP_DIR"

export CC="$TOOLCHAIN/bin/aarch64-linux-android26-clang"
export CXX="$TOOLCHAIN/bin/aarch64-linux-android26-clang++"
export AR="$TOOLCHAIN/bin/llvm-ar"
export RANLIB="$TOOLCHAIN/bin/llvm-ranlib"
export STRIP="$TOOLCHAIN/bin/llvm-strip"
export PKG_CONFIG_PATH="$PREFIX/lib/pkgconfig"
export PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig"
export CFLAGS="-fPIC -O2 -I$PREFIX/include"
export LDFLAGS="-L$PREFIX/lib -Wl,-z,max-page-size=16384"

JOBS="$(nproc)"

# ---------------------------------------------------------------------------
# 1. libzip 1.11.2 (static)
# ---------------------------------------------------------------------------
if [[ ! -f "$STAMP_DIR/10-libzip.done" ]]; then
    echo "=== [1/2] Building libzip 1.11.2 for arm64-v8a ==="
    if [[ ! -d "$SRC_DIR/libzip" ]]; then
        git clone --depth 1 --branch v1.11.2 https://github.com/nih-at/libzip.git "$SRC_DIR/libzip"
    fi
    rm -rf "$BUILD_ROOT/build-libzip"
    cmake -S "$SRC_DIR/libzip" -B "$BUILD_ROOT/build-libzip" \
        -DCMAKE_TOOLCHAIN_FILE="$NDK/build/cmake/android.toolchain.cmake" \
        -DANDROID_ABI=arm64-v8a \
        -DANDROID_PLATFORM=android-26 \
        -DCMAKE_INSTALL_PREFIX="$PREFIX" \
        -DBUILD_SHARED_LIBS=OFF \
        -DENABLE_COMMONCRYPTO=OFF \
        -DENABLE_GNUTLS=OFF \
        -DENABLE_MBEDTLS=OFF \
        -DENABLE_OPENSSL=OFF \
        -DENABLE_WINDOWS_CRYPTO=OFF \
        -DENABLE_BZIP2=OFF \
        -DENABLE_LZMA=OFF \
        -DENABLE_ZSTD=OFF \
        -DBUILD_TOOLS=OFF \
        -DBUILD_REGRESS=OFF \
        -DBUILD_OSSFUZZ=OFF \
        -DBUILD_EXAMPLES=OFF \
        -DBUILD_DOC=OFF
    cmake --build "$BUILD_ROOT/build-libzip" -j"$JOBS"
    cmake --install "$BUILD_ROOT/build-libzip"
    touch "$STAMP_DIR/10-libzip.done"
fi

# ---------------------------------------------------------------------------
# 2. libirecovery (static + Android non-root FD injection patch)
# ---------------------------------------------------------------------------
if [[ ! -f "$STAMP_DIR/11-libirecovery.done" ]]; then
    echo "=== [2/2] Building libirecovery (Android FD patched) for arm64-v8a ==="
    if [[ ! -d "$SRC_DIR/libirecovery" ]]; then
        git clone --depth 1 https://github.com/libimobiledevice/libirecovery.git "$SRC_DIR/libirecovery"
    fi

    # Inject irecv_open_with_android_fd() into libirecovery header & source
    python3 - "$SRC_DIR/libirecovery" <<'PYEOF'
import sys, pathlib
root = pathlib.Path(sys.argv[1])
hdr = root / "include" / "libirecovery.h"
src = root / "src" / "libirecovery.c"

htxt = hdr.read_text()
if "irecv_open_with_android_fd" not in htxt:
    anchor = "irecv_error_t irecv_open_with_ecid("
    patch_h = "irecv_error_t irecv_open_with_android_fd(irecv_client_t* client, int fd);\n" + anchor
    assert anchor in htxt, "Header anchor not found in libirecovery.h"
    hdr.write_text(htxt.replace(anchor, patch_h, 1))

stxt = src.read_text()
if "irecv_open_with_android_fd" not in stxt:
    android_fn = r'''
/* Android non-root USB FD injection for PhoneCenterTools */
#include <unistd.h>
irecv_error_t irecv_open_with_android_fd(irecv_client_t* pclient, int fd)
{
    if (!pclient || fd < 0) return IRECV_E_INVALID_INPUT;
    *pclient = NULL;

    libusb_context* ctx = NULL;
    struct libusb_init_option opts[1];
    opts[0].option = LIBUSB_OPTION_NO_DEVICE_DISCOVERY;
    if (libusb_init_context(&ctx, opts, 1) != 0 || !ctx) {
        return IRECV_E_UNABLE_TO_CONNECT;
    }

    int dup_fd = dup(fd);
    if (dup_fd < 0) {
        libusb_exit(ctx);
        return IRECV_E_UNABLE_TO_CONNECT;
    }

    libusb_device_handle* handle = NULL;
    if (libusb_wrap_sys_device(ctx, (intptr_t)dup_fd, &handle) != 0 || !handle) {
        close(dup_fd);
        libusb_exit(ctx);
        return IRECV_E_UNABLE_TO_CONNECT;
    }

    libusb_device* dev = libusb_get_device(handle);
    struct libusb_device_descriptor desc;
    memset(&desc, 0, sizeof(desc));
    if (libusb_get_device_descriptor(dev, &desc) != 0 || desc.idVendor != APPLE_VENDOR_ID) {
        libusb_close(handle);
        close(dup_fd);
        libusb_exit(ctx);
        return IRECV_E_NO_DEVICE;
    }

    irecv_client_t client = (irecv_client_t)calloc(1, sizeof(struct irecv_client_private));
    if (!client) {
        libusb_close(handle);
        close(dup_fd);
        libusb_exit(ctx);
        return IRECV_E_OUT_OF_MEMORY;
    }

    client->handle = handle;
    client->mode = desc.idProduct;
    client->usb_interface = 0;
    client->usb_alt_interface = 0;

    /* Read iSerialNumber and parse CPID/BDID/ECID/SRTG/NONC/PWND */
    char serial[256];
    memset(serial, 0, sizeof(serial));
    if (desc.iSerialNumber > 0) {
        libusb_get_string_descriptor_ascii(handle, desc.iSerialNumber, (unsigned char*)serial, sizeof(serial) - 1);
    }
    irecv_load_device_info_from_iboot_string(client, serial);

    if (client->mode != IRECV_K_DFU_MODE && client->mode != IRECV_K_WTF_MODE) {
        libusb_set_configuration(handle, 1);
        libusb_claim_interface(handle, 0);
        libusb_set_interface_alt_setting(handle, 0, 1);
        client->usb_alt_interface = 1;
    } else {
        libusb_claim_interface(handle, 0);
    }

    *pclient = client;
    return IRECV_E_SUCCESS;
}
'''
    src.write_text(stxt + "\n" + android_fn)
print("Patched libirecovery with irecv_open_with_android_fd()!")
PYEOF

    cd "$SRC_DIR/libirecovery"
    NOCONFIGURE=1 ./autogen.sh
    ./configure \
        --host=aarch64-linux-android \
        --prefix="$PREFIX" \
        --enable-static \
        --disable-shared \
        --without-cython \
        --disable-udev \
        libusb_CFLAGS="-I$PREFIX/include/libusb-1.0" \
        libusb_LIBS="-L$PREFIX/lib -lusb-1.0" \
        limd_glue_CFLAGS="-I$PREFIX/include" \
        limd_glue_LIBS="-L$PREFIX/lib -limobiledevice-glue-1.0 -lplist-2.0"
    make -j"$JOBS"
    make install
    touch "$STAMP_DIR/11-libirecovery.done"
fi

ls -lh "$PREFIX/lib/libzip.a" "$PREFIX/lib/libirecovery-1.0.a"
echo "=== Phase 2 Flash native deps built successfully! ==="
