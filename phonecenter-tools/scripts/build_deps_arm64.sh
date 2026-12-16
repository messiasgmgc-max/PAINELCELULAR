#!/usr/bin/env bash
# ==============================================================================
# build_deps_arm64.sh
# Cross-compilação completa (Android NDK r26+ / arm64-v8a) da stack Apple/iOS:
#   1. OpenSSL 3.x (TLS para lockdownd + libcurl HTTPS)
#   2. libusb 1.0.27 (com suporte non-root via LIBUSB_OPTION_NO_DEVICE_DISCOVERY + wrap_sys_device)
#   3. libxml2 (parser XML/BuddyML exigido por libideviceactivation)
#   4. libcurl (cliente HTTP/TLS para libtatsu e albert.apple.com)
#   5. libplist
#   6. libimobiledevice-glue
#   7. libtatsu
#   8. libusbmuxd (patcheado para socket app-private + hooks Android FD)
#   9. usbmuxd embutido (libembedded_usbmuxd.a com injeção direta de FD sem root)
#  10. libimobiledevice (patcheado para userpref dir sem /var/lib/lockdown)
#  11. libideviceactivation (patcheado para CA bundle Android + timeouts)
#
# Uso:
#   export ANDROID_NDK_HOME=/path/to/android-ndk-r26d
#   ./scripts/build_deps_arm64.sh
# ==============================================================================
set -euo pipefail

# ------------------------------- Configuração ---------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
PATCHES_DIR="${SCRIPT_DIR}/patches"

API_LEVEL="${API_LEVEL:-26}"
ABI="arm64-v8a"
TARGET_HOST="aarch64-linux-android"
TARGET_CLANG_PREFIX="${TARGET_HOST}${API_LEVEL}"

WORK_DIR="${WORK_DIR:-${PROJECT_ROOT}/.native-build}"
SRC_DIR="${WORK_DIR}/src"
PREFIX="${PROJECT_ROOT}/app/src/main/cpp/third_party/${ABI}"
STAMP_DIR="${WORK_DIR}/stamps-${ABI}-api${API_LEVEL}"

JOBS="${JOBS:-$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)}"

# Versões fixadas para builds determinísticos e patches limpos
OPENSSL_VER="3.3.2"
LIBUSB_VER="1.0.27"
LIBXML2_VER="2.13.5"
CURL_VER="8.11.1"
LIBPLIST_VER="2.6.0"
LIBGLUE_VER="1.3.1"
LIBTATSU_VER="1.0.4"
LIBUSBMUXD_VER="2.1.0"
USBMUXD_REF="master"
LIBIMOBILEDEVICE_REF="master"
LIBIDEVICEACTIVATION_REF="master"

# ----------------------------- Validação do NDK -------------------------------
if [[ -z "${ANDROID_NDK_HOME:-}" ]]; then
    if [[ -n "${ANDROID_NDK_ROOT:-}" ]]; then
        ANDROID_NDK_HOME="${ANDROID_NDK_ROOT}"
    else
        echo "[ERRO] Defina ANDROID_NDK_HOME apontando para o Android NDK r26+ (ex.: ~/Android/Sdk/ndk/26.3.11579264)." >&2
        exit 1
    fi
fi

if [[ ! -d "${ANDROID_NDK_HOME}" ]]; then
    echo "[ERRO] ANDROID_NDK_HOME não encontrado: ${ANDROID_NDK_HOME}" >&2
    exit 1
fi

case "$(uname -s)" in
    Linux*)  HOST_TAG="linux-x86_64" ;;
    Darwin*) HOST_TAG="darwin-x86_64" ;;
    *)       echo "[ERRO] Host não suportado: $(uname -s)" >&2; exit 1 ;;
esac

TOOLCHAIN="${ANDROID_NDK_HOME}/toolchains/llvm/prebuilt/${HOST_TAG}"
if [[ ! -d "${TOOLCHAIN}" ]]; then
    echo "[ERRO] Toolchain LLVM do NDK não encontrado em: ${TOOLCHAIN}" >&2
    exit 1
fi

# Verificar ferramentas de host obrigatórias para autotools/cmake
for tool in git curl tar make autoconf automake libtoolize pkg-config python3 perl; do
    if ! command -v "${tool}" >/dev/null 2>&1; then
        echo "[ERRO] Ferramenta de host obrigatória ausente: ${tool}" >&2
        echo "       Ubuntu/Debian: sudo apt-get install -y build-essential git curl autoconf automake libtool-bin pkg-config python3 perl" >&2
        exit 1
    fi
done

mkdir -p "${SRC_DIR}" "${PREFIX}/lib/pkgconfig" "${PREFIX}/include" "${STAMP_DIR}"

# Android NDK inclui libz/zlib.h no sysroot mas nao fornece zlib.pc para pkg-config
cat > "${PREFIX}/lib/pkgconfig/zlib.pc" <<'EOF'
Name: zlib
Description: Android NDK sysroot zlib
Version: 1.3.1
Libs: -lz
Cflags:
EOF

# ------------------------- Variáveis do Cross-Compiler ------------------------
export ANDROID_NDK_ROOT="${ANDROID_NDK_HOME}"
export PATH="${TOOLCHAIN}/bin:${PATH}"

export CC="${TOOLCHAIN}/bin/${TARGET_CLANG_PREFIX}-clang"
export CXX="${TOOLCHAIN}/bin/${TARGET_CLANG_PREFIX}-clang++"
export AR="${TOOLCHAIN}/bin/llvm-ar"
export AS="${CC}"
export LD="${TOOLCHAIN}/bin/ld.lld"
export RANLIB="${TOOLCHAIN}/bin/llvm-ranlib"
export STRIP="${TOOLCHAIN}/bin/llvm-strip"
export NM="${TOOLCHAIN}/bin/llvm-nm"
export SYSROOT="${TOOLCHAIN}/sysroot"

# Isola completamente o pkg-config para jamais contaminar o cross-build com libs do host
export PKG_CONFIG_PATH=""
export PKG_CONFIG_LIBDIR="${PREFIX}/lib/pkgconfig"
export PKG_CONFIG_SYSROOT_DIR=""

export COMMON_CPPFLAGS="-I${PREFIX}/include"
export COMMON_CFLAGS="-fPIC -O2 -ffunction-sections -fdata-sections ${COMMON_CPPFLAGS}"
export COMMON_CXXFLAGS="${COMMON_CFLAGS} -std=c++17"
# Alinhamento 16KB exigido pelo Android 15+ (Google Play ARM64 requirement)
export COMMON_LDFLAGS="-L${PREFIX}/lib -Wl,-z,max-page-size=16384"

export CPPFLAGS="${COMMON_CPPFLAGS}"
export CFLAGS="${COMMON_CFLAGS}"
export CXXFLAGS="${COMMON_CXXFLAGS}"
export LDFLAGS="${COMMON_LDFLAGS}"

# Evita falsos negativos do Autoconf 2.71+ durante cross-compilação com Clang NDK
export ac_cv_func_malloc_0_nonnull=yes
export ac_cv_func_realloc_0_nonnull=yes
export ac_cv_c_undeclared_builtin_options='none needed'

log_step() {
    echo ""
    echo "================================================================================"
    echo "[BUILD ${ABI} / API ${API_LEVEL}] $1"
    echo "================================================================================"
}

download_tarball() {
    local url="$1"
    local archive="$2"
    local extract_dir="$3"
    if [[ ! -f "${SRC_DIR}/${archive}" ]]; then
        echo "--> Baixando ${url}"
        curl -fL --retry 3 -o "${SRC_DIR}/${archive}" "${url}"
    fi
    if [[ ! -d "${SRC_DIR}/${extract_dir}" ]]; then
        mkdir -p "${SRC_DIR}/${extract_dir}"
        tar -xf "${SRC_DIR}/${archive}" -C "${SRC_DIR}/${extract_dir}" --strip-components=1
    fi
}

clone_repo() {
    local url="$1"
    local dir="$2"
    local ref="$3"
    if [[ ! -d "${SRC_DIR}/${dir}/.git" ]]; then
        echo "--> Clonando ${url} (${ref})"
        git clone --depth 1 --branch "${ref}" "${url}" "${SRC_DIR}/${dir}" 2>/dev/null || {
            git clone "${url}" "${SRC_DIR}/${dir}"
            git -C "${SRC_DIR}/${dir}" checkout "${ref}"
        }
    fi
}

apply_patch_once() {
    local target_dir="$1"
    local patch_file="$2"
    local marker="${target_dir}/.applied_$(basename "${patch_file}")"
    if [[ -f "${marker}" ]]; then
        echo "--> Patch já aplicado: $(basename "${patch_file}")"
        return 0
    fi
    echo "--> Aplicando patch: $(basename "${patch_file}")"
    patch -d "${target_dir}" -p1 --forward < "${patch_file}"
    touch "${marker}"
}

# ==============================================================================
# 1. OpenSSL 3.x (ARM64 estático com -fPIC)
# ==============================================================================
build_openssl() {
    [[ -f "${STAMP_DIR}/01-openssl.done" ]] && return 0
    log_step "1/11 Compilando OpenSSL ${OPENSSL_VER}"

    download_tarball \
        "https://github.com/openssl/openssl/releases/download/openssl-${OPENSSL_VER}/openssl-${OPENSSL_VER}.tar.gz" \
        "openssl-${OPENSSL_VER}.tar.gz" \
        "openssl-${OPENSSL_VER}"

    pushd "${SRC_DIR}/openssl-${OPENSSL_VER}" >/dev/null
    make distclean >/dev/null 2>&1 || true

    # OpenSSL Configure espera CC=clang com TOOLCHAIN/bin no PATH
    CC=clang CXX=clang++ ./Configure android-arm64 \
        -D__ANDROID_API__="${API_LEVEL}" \
        -fPIC \
        no-shared \
        no-tests \
        no-ui-console \
        no-comp \
        --prefix="${PREFIX}" \
        --openssldir="${PREFIX}/ssl"

    make -j"${JOBS}" build_libs
    make install_dev
    popd >/dev/null
    touch "${STAMP_DIR}/01-openssl.done"
}

# ==============================================================================
# 2. libusb 1.0.27 (Non-root Android FD via libusb_wrap_sys_device)
# ==============================================================================
build_libusb() {
    [[ -f "${STAMP_DIR}/02-libusb.done" ]] && return 0
    log_step "2/11 Compilando libusb ${LIBUSB_VER} (Android usbfs sem udev/root)"

    download_tarball \
        "https://github.com/libusb/libusb/releases/download/v${LIBUSB_VER}/libusb-${LIBUSB_VER}.tar.bz2" \
        "libusb-${LIBUSB_VER}.tar.bz2" \
        "libusb-${LIBUSB_VER}"

    local dir="${SRC_DIR}/libusb-${LIBUSB_VER}"
    apply_patch_once "${dir}" "${PATCHES_DIR}/01-libusb-android-fd.patch"

    pushd "${dir}" >/dev/null
    make distclean >/dev/null 2>&1 || true
    ./configure \
        --host="${TARGET_HOST}" \
        --prefix="${PREFIX}" \
        --enable-static \
        --disable-shared \
        --disable-udev \
        --enable-log \
        --disable-examples-build \
        --disable-tests-build

    make -j"${JOBS}"
    make install
    popd >/dev/null
    touch "${STAMP_DIR}/02-libusb.done"
}

# ==============================================================================
# 3. libxml2 (dependência do parser BuddyML/XML do libideviceactivation)
# ==============================================================================
build_libxml2() {
    [[ -f "${STAMP_DIR}/03-libxml2.done" ]] && return 0
    log_step "3/11 Compilando libxml2 ${LIBXML2_VER}"

    local minor="${LIBXML2_VER%.*}"
    download_tarball \
        "https://download.gnome.org/sources/libxml2/${minor}/libxml2-${LIBXML2_VER}.tar.xz" \
        "libxml2-${LIBXML2_VER}.tar.xz" \
        "libxml2-${LIBXML2_VER}"

    pushd "${SRC_DIR}/libxml2-${LIBXML2_VER}" >/dev/null
    make distclean >/dev/null 2>&1 || true
    ./configure \
        --host="${TARGET_HOST}" \
        --prefix="${PREFIX}" \
        --enable-static \
        --disable-shared \
        --without-python \
        --without-lzma \
        --without-iconv \
        --without-icu \
        --with-zlib \
        --without-http \
        --without-ftp

    make -j"${JOBS}"
    make install
    popd >/dev/null
    touch "${STAMP_DIR}/03-libxml2.done"
}

# ==============================================================================
# 4. libcurl (dependência de libtatsu e libideviceactivation contra albert.apple.com)
# ==============================================================================
build_libcurl() {
    [[ -f "${STAMP_DIR}/04-libcurl.done" ]] && return 0
    log_step "4/11 Compilando libcurl ${CURL_VER} (OpenSSL + TLS 1.2/1.3)"

    download_tarball \
        "https://curl.se/download/curl-${CURL_VER}.tar.xz" \
        "curl-${CURL_VER}.tar.xz" \
        "curl-${CURL_VER}"

    pushd "${SRC_DIR}/curl-${CURL_VER}" >/dev/null
    make distclean >/dev/null 2>&1 || true
    ./configure \
        --host="${TARGET_HOST}" \
        --prefix="${PREFIX}" \
        --enable-static \
        --disable-shared \
        --with-openssl="${PREFIX}" \
        --with-zlib \
        --without-libpsl \
        --without-libidn2 \
        --without-zstd \
        --without-brotli \
        --without-nghttp2 \
        --disable-ldap \
        --disable-ldaps \
        --disable-rtsp \
        --disable-dict \
        --disable-telnet \
        --disable-tftp \
        --disable-pop3 \
        --disable-imap \
        --disable-smb \
        --disable-smtp \
        --disable-gopher \
        --disable-mqtt \
        --disable-manual \
        --disable-docs \
        --enable-ipv6 \
        --enable-threaded-resolver

    make -j"${JOBS}"
    make install
    popd >/dev/null
    touch "${STAMP_DIR}/04-libcurl.done"
}

# ==============================================================================
# 5. libplist (serialização XML / Binary / JSON Plist da Apple)
# ==============================================================================
build_libplist() {
    [[ -f "${STAMP_DIR}/05-libplist.done" ]] && return 0
    log_step "5/11 Compilando libplist ${LIBPLIST_VER}"

    download_tarball \
        "https://github.com/libimobiledevice/libplist/releases/download/${LIBPLIST_VER}/libplist-${LIBPLIST_VER}.tar.bz2" \
        "libplist-${LIBPLIST_VER}.tar.bz2" \
        "libplist-${LIBPLIST_VER}"

    pushd "${SRC_DIR}/libplist-${LIBPLIST_VER}" >/dev/null
    make distclean >/dev/null 2>&1 || true
    ./configure \
        --host="${TARGET_HOST}" \
        --prefix="${PREFIX}" \
        --enable-static \
        --disable-shared \
        --without-cython \
        --without-tools \
        --without-tests

    make -j"${JOBS}"
    make install
    popd >/dev/null
    touch "${STAMP_DIR}/05-libplist.done"
}

# ==============================================================================
# 6. libimobiledevice-glue (sockets, threads, coleções, utilitários comuns)
# ==============================================================================
build_libglue() {
    [[ -f "${STAMP_DIR}/06-libimobiledevice-glue.done" ]] && return 0
    log_step "6/11 Compilando libimobiledevice-glue ${LIBGLUE_VER}"

    download_tarball \
        "https://github.com/libimobiledevice/libimobiledevice-glue/releases/download/${LIBGLUE_VER}/libimobiledevice-glue-${LIBGLUE_VER}.tar.bz2" \
        "libimobiledevice-glue-${LIBGLUE_VER}.tar.bz2" \
        "libimobiledevice-glue-${LIBGLUE_VER}"

    pushd "${SRC_DIR}/libimobiledevice-glue-${LIBGLUE_VER}" >/dev/null
    make distclean >/dev/null 2>&1 || true
    ./configure \
        --host="${TARGET_HOST}" \
        --prefix="${PREFIX}" \
        --enable-static \
        --disable-shared

    make -j"${JOBS}"
    make install
    popd >/dev/null
    touch "${STAMP_DIR}/06-libimobiledevice-glue.done"
}

# ==============================================================================
# 7. libtatsu (Apple Tatsu Signing Server / TSS client)
# ==============================================================================
build_libtatsu() {
    [[ -f "${STAMP_DIR}/07-libtatsu.done" ]] && return 0
    log_step "7/11 Compilando libtatsu ${LIBTATSU_VER}"

    download_tarball \
        "https://github.com/libimobiledevice/libtatsu/releases/download/${LIBTATSU_VER}/libtatsu-${LIBTATSU_VER}.tar.bz2" \
        "libtatsu-${LIBTATSU_VER}.tar.bz2" \
        "libtatsu-${LIBTATSU_VER}"

    pushd "${SRC_DIR}/libtatsu-${LIBTATSU_VER}" >/dev/null
    make distclean >/dev/null 2>&1 || true
    ./configure \
        --host="${TARGET_HOST}" \
        --prefix="${PREFIX}" \
        --enable-static \
        --disable-shared \
        LIBS="-lcurl -lssl -lcrypto -lz"

    make -j"${JOBS}"
    make install
    popd >/dev/null
    touch "${STAMP_DIR}/07-libtatsu.done"
}

# ==============================================================================
# 8. libusbmuxd (com Patch Android Socket App-Private + Hooks de FD)
# ==============================================================================
build_libusbmuxd() {
    [[ -f "${STAMP_DIR}/08-libusbmuxd.done" ]] && return 0
    log_step "8/11 Compilando libusbmuxd ${LIBUSBMUXD_VER} (Patch Android FD/Socket)"

    download_tarball \
        "https://github.com/libimobiledevice/libusbmuxd/releases/download/${LIBUSBMUXD_VER}/libusbmuxd-${LIBUSBMUXD_VER}.tar.bz2" \
        "libusbmuxd-${LIBUSBMUXD_VER}.tar.bz2" \
        "libusbmuxd-${LIBUSBMUXD_VER}"

    local dir="${SRC_DIR}/libusbmuxd-${LIBUSBMUXD_VER}"
    apply_patch_once "${dir}" "${PATCHES_DIR}/02-libusbmuxd-android-fd.patch"

    pushd "${dir}" >/dev/null
    make distclean >/dev/null 2>&1 || true
    ./configure \
        --host="${TARGET_HOST}" \
        --prefix="${PREFIX}" \
        --enable-static \
        --disable-shared \
        --without-inotify \
        --without-tools

    make -j"${JOBS}"
    make install
    popd >/dev/null
    touch "${STAMP_DIR}/08-libusbmuxd.done"
}

# ==============================================================================
# 9. Embedded usbmuxd (libembedded_usbmuxd.a - In-Process USB Multiplexer sem Root)
#    Substitui usb.c/main.c originais pelos adaptadores non-root com
#    LIBUSB_OPTION_NO_DEVICE_DISCOVERY + libusb_wrap_sys_device(fd)
# ==============================================================================
build_embedded_usbmuxd() {
    [[ -f "${STAMP_DIR}/09-embedded-usbmuxd.done" ]] && return 0
    log_step "9/11 Compilando libembedded_usbmuxd.a (Multiplexador USB-C Hub sem Root)"

    clone_repo "https://github.com/libimobiledevice/usbmuxd.git" "usbmuxd" "${USBMUXD_REF}"
    local dir="${SRC_DIR}/usbmuxd"

    # Aplica patch mínimo em conf.c para honrar USBMUXD_LOCKDOWN_DIR no sandbox Android
    python3 - "${dir}/src/conf.c" <<'PYEOF'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
txt = p.read_text()
if "USBMUXD_LOCKDOWN_DIR" not in txt:
    target = "if (__config_dir)\n\t\treturn __config_dir;"
    inject = """if (__config_dir)
\t\treturn __config_dir;

\tconst char *android_lockdown = getenv("USBMUXD_LOCKDOWN_DIR");
\tif (android_lockdown && android_lockdown[0] != '\\0') {
\t\t__config_dir = strdup(android_lockdown);
\t\treturn __config_dir;
\t}"""
    assert target in txt, "conf.c target block not found"
    p.write_text(txt.replace(target, inject, 1))
    print("--> conf.c adaptado para USBMUXD_LOCKDOWN_DIR")
PYEOF

    # Gera config.h mínimo para Android ARM64
    local obj_dir="${WORK_DIR}/obj-embedded-usbmuxd"
    rm -rf "${obj_dir}"
    mkdir -p "${obj_dir}"

    cat > "${obj_dir}/config.h" <<'EOF'
#pragma once
#define PACKAGE "usbmuxd"
#define PACKAGE_NAME "usbmuxd"
#define VERSION "1.1.1-android-embedded"
#define PACKAGE_VERSION "1.1.1-android-embedded"
#define PACKAGE_STRING "usbmuxd 1.1.1-android-embedded"
#define HAVE_SYS_TYPES_H 1
#define HAVE_CLOCK_GETTIME 1
#define HAVE_PPOLL 1
#define HAVE_LIBUSB_HOTPLUG_API 0
#define WITHOUT_PREFLIGHT 1
EOF

    local usbmux_cflags=(
        ${COMMON_CFLAGS}
        -DHAVE_CONFIG_H
        -DUSBMUXD_ANDROID_EMBEDDED=1
        # Keep the embedded daemon log level separate from idevicerestore.
        -Dlog_level=usbmuxd_android_log_level
        -I"${obj_dir}"
        -I"${dir}/src"
        -I"${PROJECT_ROOT}/app/src/main/cpp/include"
        -I"${PREFIX}/include/libusb-1.0"
        -I"${PREFIX}/include"
    )

    # Compila o núcleo original do protocolo usbmux (device.c, client.c, utils.c, conf.c)
    # log.c é substituído pelo usbmuxd_log() em usbmuxd_android_runtime.c (logcat + JNI)
    local core_sources=(
        "${dir}/src/device.c"
        "${dir}/src/client.c"
        "${dir}/src/utils.c"
        "${dir}/src/conf.c"
        "${PATCHES_DIR}/usbmuxd_android_usb.c"
        "${PATCHES_DIR}/usbmuxd_android_runtime.c"
    )

    local objs=()
    for src in "${core_sources[@]}"; do
        local base
        base="$(basename "${src}" .c)"
        echo "  CC  ${base}.c"
        "${CC}" "${usbmux_cflags[@]}" -c "${src}" -o "${obj_dir}/${base}.o"
        objs+=("${obj_dir}/${base}.o")
    done

    "${AR}" rcs "${PREFIX}/lib/libembedded_usbmuxd.a" "${objs[@]}"
    "${RANLIB}" "${PREFIX}/lib/libembedded_usbmuxd.a"
    cp "${PROJECT_ROOT}/app/src/main/cpp/include/usbmuxd_android_bridge.h" "${PREFIX}/include/"

    touch "${STAMP_DIR}/09-embedded-usbmuxd.done"
}

# ==============================================================================
# 10. libimobiledevice (lockdownd, mobileactivation, diagnostics_relay + OpenSSL)
# ==============================================================================
build_libimobiledevice() {
    [[ -f "${STAMP_DIR}/10-libimobiledevice.done" ]] && return 0
    log_step "10/11 Compilando libimobiledevice (Patch userpref Android Sandbox)"

    clone_repo "https://github.com/libimobiledevice/libimobiledevice.git" "libimobiledevice" "${LIBIMOBILEDEVICE_REF}"
    local dir="${SRC_DIR}/libimobiledevice"

    # Redireciona /var/lib/lockdown para LIBIMOBILEDEVICE_CONFIG_DIR no sandbox do app
    python3 - "${dir}/common/userpref.c" <<'PYEOF'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
txt = p.read_text()
if "LIBIMOBILEDEVICE_CONFIG_DIR" not in txt:
    target = "if (__config_dir)\n\t\treturn __config_dir;"
    inject = """if (__config_dir)
\t\treturn __config_dir;

\tconst char *android_dir = getenv("LIBIMOBILEDEVICE_CONFIG_DIR");
\tif (android_dir && android_dir[0] != '\\0') {
\t\t__config_dir = strdup(android_dir);
\t\treturn __config_dir;
\t}"""
    assert target in txt, "userpref.c target block not found"
    p.write_text(txt.replace(target, inject, 1))
    print("--> common/userpref.c adaptado para LIBIMOBILEDEVICE_CONFIG_DIR")
PYEOF

    # Android Bionic possui pthread_once integrado na libc (sem libpthread.a separada)
    python3 - "${dir}/configure.ac" <<'PYEOF'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
txt = p.read_text()
old = "AC_CHECK_LIB(pthread, [pthread_once], [], [AC_MSG_ERROR([pthread with pthread_once required to build $PACKAGE_NAME])])"
new = "AC_SEARCH_LIBS([pthread_once], [pthread], [], [AC_MSG_ERROR([pthread with pthread_once required to build $PACKAGE_NAME])])"
if old in txt:
    p.write_text(txt.replace(old, new, 1))
    print("--> configure.ac adaptado para Bionic pthread_once (AC_SEARCH_LIBS)")
PYEOF

    pushd "${dir}" >/dev/null
    NOCONFIGURE=1 ./autogen.sh
    make distclean >/dev/null 2>&1 || true
    ./configure \
        --host="${TARGET_HOST}" \
        --prefix="${PREFIX}" \
        --enable-static \
        --disable-shared \
        --without-cython \
        --without-tools \
        --with-openssl \
        openssl_CFLAGS="-I${PREFIX}/include" \
        openssl_LIBS="-L${PREFIX}/lib -lssl -lcrypto" \
        LIBS="-lcurl -lssl -lcrypto -lz"

    make -j"${JOBS}"
    make install
    popd >/dev/null
    touch "${STAMP_DIR}/10-libimobiledevice.done"
}

# ==============================================================================
# 11. libideviceactivation (comunicação oficial com albert.apple.com)
# ==============================================================================
build_libideviceactivation() {
    [[ -f "${STAMP_DIR}/11-libideviceactivation.done" ]] && return 0
    log_step "11/11 Compilando libideviceactivation (Patch CA Bundle Android + Timeout)"

    clone_repo "https://github.com/libimobiledevice/libideviceactivation.git" "libideviceactivation" "${LIBIDEVICEACTIVATION_REF}"
    local dir="${SRC_DIR}/libideviceactivation"

    apply_patch_once "${dir}" "${PATCHES_DIR}/03-libideviceactivation-android-ca.patch"

    pushd "${dir}" >/dev/null
    if [[ ! -f configure ]]; then
        NOCONFIGURE=1 ./autogen.sh
    fi
    make distclean >/dev/null 2>&1 || true
    ./configure \
        --host="${TARGET_HOST}" \
        --prefix="${PREFIX}" \
        --enable-static \
        --disable-shared \
        --without-tools \
        LIBS="-limobiledevice-1.0 -lusbmuxd-2.0 -ltatsu -limobiledevice-glue-1.0 -lplist-2.0 -lcurl -lxml2 -lssl -lcrypto -lz"

    make -j"${JOBS}"
    make install
    popd >/dev/null
    touch "${STAMP_DIR}/11-libideviceactivation.done"
}

# ============================ Execução Ordenada ===============================
main() {
    echo "Android NDK : ${ANDROID_NDK_HOME}"
    echo "Target ABI  : ${ABI} (${TARGET_CLANG_PREFIX})"
    echo "Prefix Out  : ${PREFIX}"
    echo "Parallelism : ${JOBS} jobs"

    build_openssl
    build_libusb
    build_libxml2
    build_libcurl
    build_libplist
    build_libglue
    build_libtatsu
    build_libusbmuxd
    build_embedded_usbmuxd
    build_libimobiledevice
    build_libideviceactivation

    log_step "CONCLUÍDO! Bibliotecas estáticas ARM64 instaladas em: ${PREFIX}/lib"
    ls -lh "${PREFIX}/lib"/*.a
}

main "$@"
