cmake_minimum_required(VERSION 3.22.1)
project(applebatch_jni LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_C_STANDARD 11)

if(NOT ANDROID_ABI STREQUAL "arm64-v8a")
    message(FATAL_ERROR "Este projeto requer ABI arm64-v8a (atual: ${ANDROID_ABI}).")
endif()

set(THIRD_PARTY_DIR "${CMAKE_CURRENT_SOURCE_DIR}/third_party/${ANDROID_ABI}")
set(THIRD_PARTY_INC "${THIRD_PARTY_DIR}/include")
set(THIRD_PARTY_LIB "${THIRD_PARTY_DIR}/lib")

# Helper para importar bibliotecas estáticas pré-compiladas por scripts/build_deps_arm64.sh
function(add_prebuilt_static_lib TARGET_NAME LIB_FILENAME)
    set(LIB_PATH "${THIRD_PARTY_LIB}/${LIB_FILENAME}")
    if(NOT EXISTS "${LIB_PATH}")
        message(WARNING
            "Biblioteca estática ausente: ${LIB_PATH}\n"
            "Execute ./scripts/build_deps_arm64.sh antes de compilar o APK.")
    endif()
    add_library(${TARGET_NAME} STATIC IMPORTED GLOBAL)
    set_target_properties(${TARGET_NAME} PROPERTIES IMPORTED_LOCATION "${LIB_PATH}")
endfunction()

# Dependências estáticas ARM64 na ordem de resolução do linker (topo -> base)
add_prebuilt_static_lib(idevicerestore_static     "libidevicerestore.a")
add_prebuilt_static_lib(ideviceactivation_static  "libideviceactivation-1.0.a")
add_prebuilt_static_lib(imobiledevice_static      "libimobiledevice-1.0.a")
add_prebuilt_static_lib(irecovery_static          "libirecovery-1.0.a")
add_prebuilt_static_lib(embedded_usbmuxd_static   "libembedded_usbmuxd.a")
add_prebuilt_static_lib(usbmuxd_client_static     "libusbmuxd-2.0.a")
add_prebuilt_static_lib(tatsu_static              "libtatsu.a")
add_prebuilt_static_lib(imobiledevice_glue_static "libimobiledevice-glue-1.0.a")
add_prebuilt_static_lib(plist_static              "libplist-2.0.a")
add_prebuilt_static_lib(zip_static                "libzip.a")
add_prebuilt_static_lib(lz4_static                "liblz4.a")
add_prebuilt_static_lib(curl_static               "libcurl.a")
add_prebuilt_static_lib(xml2_static               "libxml2.a")
add_prebuilt_static_lib(usb_static                "libusb-1.0.a")
add_prebuilt_static_lib(ssl_static                "libssl.a")
add_prebuilt_static_lib(crypto_static             "libcrypto.a")

add_library(applebatch_jni SHARED
    native-lib.cpp
)

target_include_directories(applebatch_jni PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/include"
    "${THIRD_PARTY_INC}"
    "${THIRD_PARTY_INC}/libxml2"
    "${THIRD_PARTY_INC}/libusb-1.0"
)

target_compile_definitions(applebatch_jni PRIVATE
    IDEVICE_ACTIVATION_STATIC=1
    LIBIMOBILEDEVICE_STATIC=1
    USBMUXD_STATIC=1
)

# Alinhamento 16KB para conformidade Android 15+ (ARM64) e gc-sections para reduzir tamanho
target_link_options(applebatch_jni PRIVATE
    "-Wl,-z,max-page-size=16384"
    "-Wl,--gc-sections"
)

# Ordem exata de linkagem estática (dependentes antes das bases; --start-group resolve ciclos mutuais)
target_link_libraries(applebatch_jni PRIVATE
    "-Wl,--start-group"
    idevicerestore_static
    ideviceactivation_static
    imobiledevice_static
    irecovery_static
    embedded_usbmuxd_static
    usbmuxd_client_static
    tatsu_static
    imobiledevice_glue_static
    plist_static
    zip_static
    lz4_static
    curl_static
    xml2_static
    usb_static
    ssl_static
    crypto_static
    "-Wl,--end-group"
    log
    z
    m
)
