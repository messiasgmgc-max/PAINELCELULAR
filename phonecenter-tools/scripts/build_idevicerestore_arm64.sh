#!/usr/bin/env bash
set -euo pipefail

# 1. Upgrades libirecovery-1.0.a with Android FD registry (irecv_android_set_recovery_fd)
#    hooked directly into irecv_open_with_ecid() so idevicerestore works without root across reboots.
# 2. Cross-compiles official idevicerestore as libidevicerestore.a for Android arm64-v8a (API 26).

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
NDK="${ANDROID_NDK_HOME:-/opt/android-sdk/ndk/26.3.11579264}"
TOOLCHAIN="$NDK/toolchains/llvm/prebuilt/linux-x86_64"
PREFIX="$ROOT_DIR/app/src/main/cpp/third_party/arm64-v8a"
BUILD_ROOT="$ROOT_DIR/.native-build"
SRC_DIR="$BUILD_ROOT/src"
STAMP_DIR="$BUILD_ROOT/stamps-arm64-v8a-api26"

export CC="$TOOLCHAIN/bin/aarch64-linux-android26-clang"
export CXX="$TOOLCHAIN/bin/aarch64-linux-android26-clang++"
export AR="$TOOLCHAIN/bin/llvm-ar"
export RANLIB="$TOOLCHAIN/bin/llvm-ranlib"
export STRIP="$TOOLCHAIN/bin/llvm-strip"
export PKG_CONFIG_PATH="$PREFIX/lib/pkgconfig"
export PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig"
export CFLAGS="-fPIC -O2 -I$PREFIX/include -I$PREFIX/include/libusb-1.0 -I$PREFIX/include/libxml2"
export LDFLAGS="-L$PREFIX/lib -Wl,-z,max-page-size=16384"

JOBS="$(nproc)"

# ---------------------------------------------------------------------------
# 1. Patch libirecovery with irecv_android_set_recovery_fd() + hook irecv_open_with_ecid()
# ---------------------------------------------------------------------------
if [[ ! -f "$STAMP_DIR/12-libirecovery-registry.done" ]]; then
    echo "=== [1/2] Patching libirecovery with Android FD registry ==="
    python3 - "$SRC_DIR/libirecovery" <<'PYEOF'
import sys, pathlib
root = pathlib.Path(sys.argv[1])
hdr = root / "include" / "libirecovery.h"
src = root / "src" / "libirecovery.c"

htxt = hdr.read_text()
if "irecv_android_set_recovery_fd" not in htxt:
    anchor = "irecv_error_t irecv_open_with_android_fd("
    patch_h = "void irecv_android_set_recovery_fd(int fd);\nint irecv_android_get_recovery_fd(void);\n" + anchor
    assert anchor in htxt, "Anchor not found in libirecovery.h"
    hdr.write_text(htxt.replace(anchor, patch_h, 1))

stxt = src.read_text()
if "irecv_android_set_recovery_fd" not in stxt:
    reg_code = r'''
/* Android non-root active Recovery/DFU FD registry for idevicerestore */
#include <stdatomic.h>
static _Atomic int g_android_recovery_fd = -1;
void irecv_android_set_recovery_fd(int fd) {
    atomic_store(&g_android_recovery_fd, fd);
}
int irecv_android_get_recovery_fd(void) {
    return atomic_load(&g_android_recovery_fd);
}
'''
    # Insert right before irecv_open_with_ecid
    open_sig = "irecv_error_t irecv_open_with_ecid(irecv_client_t* pclient, uint64_t ecid)\n{"
    assert open_sig in stxt, "irecv_open_with_ecid signature not found"
    hook = reg_code + "\n" + open_sig + r'''
#ifdef __ANDROID__
    int afd = irecv_android_get_recovery_fd();
    if (afd < 0) {
        return IRECV_E_UNABLE_TO_CONNECT;
    }
    irecv_error_t aerr = irecv_open_with_android_fd(pclient, afd);
    if (aerr == IRECV_E_SUCCESS && ecid != 0 && *pclient && (*pclient)->device_info.ecid != 0 && (*pclient)->device_info.ecid != ecid) {
        irecv_close(*pclient);
        *pclient = NULL;
        return IRECV_E_NO_DEVICE;
    }
    return aerr;
#endif
'''
    stxt = stxt.replace(open_sig, hook, 1)
    src.write_text(stxt)
print("libirecovery Android FD registry hook installed!")
PYEOF

    cd "$SRC_DIR/libirecovery"
    make -j"$JOBS"
    make install
    touch "$STAMP_DIR/12-libirecovery-registry.done"
fi

# ---------------------------------------------------------------------------
# 2. Cross-compile idevicerestore as libidevicerestore.a for arm64-v8a
# ---------------------------------------------------------------------------
if [[ ! -f "$STAMP_DIR/13-idevicerestore.done" ]]; then
    echo "=== [2/2] Cross-compiling idevicerestore -> libidevicerestore.a (arm64-v8a) ==="
    cd "$SRC_DIR/idevicerestore"

    # Rename CLI main() -> idevicerestore_cli_main() so we can link cleanly into libapplebatch_jni.so
    python3 - "$SRC_DIR/idevicerestore/src/idevicerestore.c" <<'PYEOF'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
txt = p.read_text()
if "int idevicerestore_cli_main(int argc" not in txt:
    assert "int main(int argc, char* argv[])" in txt, "main() signature not found in idevicerestore.c"
    txt = txt.replace("int main(int argc, char* argv[])", "int idevicerestore_cli_main(int argc, char* argv[])", 1)
    p.write_text(txt)
print("Renamed main() -> idevicerestore_cli_main() in idevicerestore.c")
PYEOF

    NOCONFIGURE=1 ./autogen.sh
    ./configure \
        --host=aarch64-linux-android \
        --prefix="$PREFIX" \
        CFLAGS="$CFLAGS -DHAVE_OPENSSL" \
        LIBS="-L$PREFIX/lib -limobiledevice-1.0 -lirecovery-1.0 -lusbmuxd-2.0 -ltatsu -limobiledevice-glue-1.0 -lplist-2.0 -lzip -lcurl -lxml2 -lusb-1.0 -lssl -lcrypto -lz -lm" \
        libimobiledevice_CFLAGS="-I$PREFIX/include" \
        libimobiledevice_LIBS="-L$PREFIX/lib -limobiledevice-1.0" \
        libirecovery_CFLAGS="-I$PREFIX/include" \
        libirecovery_LIBS="-L$PREFIX/lib -lirecovery-1.0" \
        libplist_CFLAGS="-I$PREFIX/include" \
        libplist_LIBS="-L$PREFIX/lib -lplist-2.0" \
        libtatsu_CFLAGS="-I$PREFIX/include" \
        libtatsu_LIBS="-L$PREFIX/lib -ltatsu" \
        limd_glue_CFLAGS="-I$PREFIX/include" \
        limd_glue_LIBS="-L$PREFIX/lib -limobiledevice-glue-1.0" \
        libzip_CFLAGS="-I$PREFIX/include" \
        libzip_LIBS="-L$PREFIX/lib -lzip -lz" \
        libcurl_CFLAGS="-I$PREFIX/include" \
        libcurl_LIBS="-L$PREFIX/lib -lcurl -lssl -lcrypto -lz" \
        openssl_CFLAGS="-I$PREFIX/include" \
        openssl_LIBS="-L$PREFIX/lib -lssl -lcrypto" \
        zlib_CFLAGS="" \
        zlib_LIBS="-lz"

    # Build object files in src/ (link step of CLI binary may fail because main() was renamed, which is expected!)
    make -C src -j"$JOBS" || true

    # Verify all .o files compiled and archive them into libidevicerestore.a
    OBJ_COUNT=$(ls src/*.o 2>/dev/null | wc -l)
    echo "Compiled idevicerestore object files: $OBJ_COUNT"
    if [[ "$OBJ_COUNT" -lt 15 ]]; then
        echo "ERROR: Too few idevicerestore object files compiled ($OBJ_COUNT)!"
        exit 1
    fi

    "$AR" rcs "$PREFIX/lib/libidevicerestore.a" src/*.o
    "$RANLIB" "$PREFIX/lib/libidevicerestore.a"

    mkdir -p "$PREFIX/include/idevicerestore"
    cp -f src/idevicerestore.h src/log.h "$PREFIX/include/idevicerestore/"

    touch "$STAMP_DIR/13-idevicerestore.done"
fi

ls -lh "$PREFIX/lib/libirecovery-1.0.a" "$PREFIX/lib/libidevicerestore.a"
echo "=== libidevicerestore.a (ARM64 Android) built successfully! ==="
