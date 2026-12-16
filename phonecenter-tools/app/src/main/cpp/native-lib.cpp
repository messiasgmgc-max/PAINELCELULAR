/*
 * native-lib.cpp
 *
 * Camada JNI C++20 (ARM64) integrando toda a stack nativa estilo 3uTools sem root:
 *  - usbmuxd embarcado non-root (injeção direta de File Descriptors via libusb_wrap_sys_device)
 *  - libimobiledevice:
 *      • lockdownd (info completa, dump de propriedades, pair, enter_recovery, deactivate)
 *      • diagnostics_relay (GasGauge, IORegistry AppleSmartBattery, restart, shutdown)
 *      • mobileactivationd + libideviceactivation (drmHandshake + ativação oficial albert.apple.com)
 *      • installation_proxy (listagem e desinstalação de aplicativos)
 *      • afc (navegação real de diretórios/arquivos de mídia)
 *      • syslog_relay (captura ao vivo do syslog do iOS)
 *  - Pool thread-safe de sessões isoladas por UDID e FD para Hub USB-C energizado
 */

#include <jni.h>
#include <android/log.h>

#include <atomic>
#include <cctype>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <future>
#include <iomanip>
#include <memory>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#include <unistd.h>

#include <curl/curl.h>
#include <libusb.h>
#include <plist/plist.h>
extern "C" {
#include <libtatsu/tss.h>
#include <libirecovery.h>
#include <zip.h>
#include <idevicerestore/idevicerestore.h>
#include <idevicerestore/log.h>
extern int global_quit_flag;
}
#include <usbmuxd.h>
#include <libimobiledevice/libimobiledevice.h>
#include <libimobiledevice/lockdown.h>
#include <libimobiledevice/mobileactivation.h>
#include <libimobiledevice/diagnostics_relay.h>
#include <libimobiledevice/installation_proxy.h>
#include <libimobiledevice/afc.h>
#include <libimobiledevice/sbservices.h>
#include <libimobiledevice/syslog_relay.h>
#include <libimobiledevice/property_list_service.h>
#include <libideviceactivation.h>

#include <fstream>
#include <random>

#include "usbmuxd_android_bridge.h"
#include "device_session_registry.hpp"

namespace {

constexpr const char* kLogTag = "AppleBatchJNI";
constexpr const char* kLockdownLabel = "AppleBatchActivator";

// Códigos de retorno estruturados de nativeActivateDevice
constexpr jint ACT_OK                       = 0;
constexpr jint ACT_ALREADY_ACTIVATED        = 1;
constexpr jint ACT_ERR_NOT_REGISTERED       = -1;
constexpr jint ACT_ERR_DEVICE_NOT_FOUND     = -2;
constexpr jint ACT_ERR_LOCKDOWN_FAILED      = -3;
constexpr jint ACT_ERR_MOBILEACTIVATION     = -4;
constexpr jint ACT_ERR_DRM_HANDSHAKE        = -5;
constexpr jint ACT_ERR_SERVER_REJECTED      = -6;
constexpr jint ACT_ERR_ACTIVATION_LOCKED    = -7;
constexpr jint ACT_ERR_SIM_REQUIRED         = -8;
constexpr jint ACT_ERR_APPLY_RECORD_FAILED  = -9;
constexpr jint ACT_ERR_NETWORK_OR_TLS       = -10;
constexpr jint ACT_ERR_TIMEOUT              = -11;

// Estado global JNI e runtime nativo
JavaVM* g_jvm = nullptr;
jclass g_bridge_class = nullptr;
jmethodID g_on_native_log_mid = nullptr;
std::mutex g_jni_log_mutex;

std::once_flag g_curl_init_once;
std::atomic<bool> g_initialized{false};
applebatch::DeviceSessionRegistry g_sessions;

// Estado global do Syslog Relay ao vivo (um stream ativo por vez)
std::mutex g_syslog_mutex;
idevice_t g_syslog_dev = nullptr;
syslog_relay_client_t g_syslog_client = nullptr;
std::string g_syslog_udid;
std::string g_syslog_line_buf;

// ---------------------------- RAII Smart Handles -----------------------------

struct IdeviceDeleter {
    void operator()(idevice_t p) const { if (p) idevice_free(p); }
};
struct LockdownDeleter {
    void operator()(lockdownd_client_t p) const { if (p) lockdownd_client_free(p); }
};
struct ServiceDescDeleter {
    void operator()(lockdownd_service_descriptor_t p) const {
        if (p) lockdownd_service_descriptor_free(p);
    }
};
struct MobileActivationDeleter {
    void operator()(mobileactivation_client_t p) const {
        if (p) mobileactivation_client_free(p);
    }
};
struct DiagnosticsRelayDeleter {
    void operator()(diagnostics_relay_client_t p) const {
        if (p) {
            diagnostics_relay_goodbye(p);
            diagnostics_relay_client_free(p);
        }
    }
};
struct InstProxyDeleter {
    void operator()(instproxy_client_t p) const {
        if (p) instproxy_client_free(p);
    }
};
struct AfcClientDeleter {
    void operator()(afc_client_t p) const {
        if (p) afc_client_free(p);
    }
};
struct PlistDeleter {
    void operator()(plist_t p) const { if (p) plist_free(p); }
};
struct ActReqDeleter {
    void operator()(idevice_activation_request_t p) const {
        if (p) idevice_activation_request_free(p);
    }
};
struct ActRespDeleter {
    void operator()(idevice_activation_response_t p) const {
        if (p) idevice_activation_response_free(p);
    }
};

using UniqueIdevice     = std::unique_ptr<std::remove_pointer_t<idevice_t>, IdeviceDeleter>;
using UniqueLockdown    = std::unique_ptr<std::remove_pointer_t<lockdownd_client_t>, LockdownDeleter>;
using UniqueServiceDesc = std::unique_ptr<std::remove_pointer_t<lockdownd_service_descriptor_t>, ServiceDescDeleter>;
using UniqueMobileAct   = std::unique_ptr<std::remove_pointer_t<mobileactivation_client_t>, MobileActivationDeleter>;
using UniqueDiagRelay   = std::unique_ptr<std::remove_pointer_t<diagnostics_relay_client_t>, DiagnosticsRelayDeleter>;
using UniqueInstProxy   = std::unique_ptr<std::remove_pointer_t<instproxy_client_t>, InstProxyDeleter>;
using UniqueAfcClient   = std::unique_ptr<std::remove_pointer_t<afc_client_t>, AfcClientDeleter>;
using UniquePlist       = std::unique_ptr<std::remove_pointer_t<plist_t>, PlistDeleter>;
using UniqueActReq      = std::unique_ptr<std::remove_pointer_t<idevice_activation_request_t>, ActReqDeleter>;
using UniqueActResp     = std::unique_ptr<std::remove_pointer_t<idevice_activation_response_t>, ActRespDeleter>;

// ------------------------ Utilitários JNI & Logging --------------------------

class JniThreadEnv {
public:
    JniThreadEnv() {
        if (!g_jvm) return;
        jint status = g_jvm->GetEnv(reinterpret_cast<void**>(&env_), JNI_VERSION_1_6);
        if (status == JNI_EDETACHED) {
            if (g_jvm->AttachCurrentThread(&env_, nullptr) == JNI_OK) {
                attached_ = true;
            }
        }
    }
    ~JniThreadEnv() {
        if (attached_ && g_jvm) {
            g_jvm->DetachCurrentThread();
        }
    }
    JNIEnv* get() const { return env_; }

private:
    JNIEnv* env_ = nullptr;
    bool attached_ = false;
};

void emitNativeLog(int level, const std::string& tag, const std::string& message) {
    int prio = ANDROID_LOG_INFO;
    if (level <= 1) prio = ANDROID_LOG_ERROR;
    else if (level == 2) prio = ANDROID_LOG_WARN;
    else if (level >= 5) prio = ANDROID_LOG_DEBUG;
    __android_log_print(prio, tag.c_str(), "%s", message.c_str());

    std::lock_guard<std::mutex> lock(g_jni_log_mutex);
    if (!g_jvm || !g_bridge_class || !g_on_native_log_mid) {
        return;
    }

    JniThreadEnv thread_env;
    JNIEnv* env = thread_env.get();
    if (!env) return;

    jstring jtag = env->NewStringUTF(tag.c_str());
    jstring jmsg = env->NewStringUTF(message.c_str());
    if (jtag && jmsg) {
        env->CallStaticVoidMethod(g_bridge_class, g_on_native_log_mid, static_cast<jint>(level), jtag, jmsg);
        if (env->ExceptionCheck()) {
            env->ExceptionClear();
        }
    }
    if (jtag) env->DeleteLocalRef(jtag);
    if (jmsg) env->DeleteLocalRef(jmsg);
}

void usbmuxdLogBridge(int level, const char* tag, const char* message) {
    if (!message) return;
    emitNativeLog(level, tag ? tag : "usbmuxd", message);
}

std::string jstringToStd(JNIEnv* env, jstring jstr) {
    if (!jstr) return {};
    const char* chars = env->GetStringUTFChars(jstr, nullptr);
    if (!chars) return {};
    std::string out(chars);
    env->ReleaseStringUTFChars(jstr, chars);
    return out;
}

std::string escapeJson(const std::string& input) {
    std::ostringstream oss;
    for (unsigned char c : input) {
        switch (c) {
            case '\"': oss << "\\\""; break;
            case '\\': oss << "\\\\"; break;
            case '\b': oss << "\\b";  break;
            case '\f': oss << "\\f";  break;
            case '\n': oss << "\\n";  break;
            case '\r': oss << "\\r";  break;
            case '\t': oss << "\\t";  break;
            default:
                if (c < 0x20) {
                    oss << "\\u" << std::hex << std::setw(4) << std::setfill('0') << static_cast<int>(c) << std::dec;
                } else {
                    oss << static_cast<char>(c);
                }
        }
    }
    return oss.str();
}

// ----------------------- Helpers de Leitura Plist ----------------------------

std::string getLockdownString(lockdownd_client_t lockdown, const char* domain, const char* key) {
    plist_t raw = nullptr;
    if (lockdownd_get_value(lockdown, domain, key, &raw) != LOCKDOWN_E_SUCCESS || !raw) {
        return "";
    }
    UniquePlist node(raw);
    if (plist_get_node_type(node.get()) == PLIST_STRING) {
        char* val = nullptr;
        plist_get_string_val(node.get(), &val);
        if (!val) return "";
        std::string result(val);
        free(val);
        return result;
    }
    if (plist_get_node_type(node.get()) == PLIST_UINT) {
        uint64_t u = 0;
        plist_get_uint_val(node.get(), &u);
        return std::to_string(u);
    }
    return "";
}

bool getLockdownBool(lockdownd_client_t lockdown, const char* domain, const char* key, bool fallback = false) {
    plist_t raw = nullptr;
    if (lockdownd_get_value(lockdown, domain, key, &raw) != LOCKDOWN_E_SUCCESS || !raw) {
        return fallback;
    }
    UniquePlist node(raw);
    if (plist_get_node_type(node.get()) != PLIST_BOOLEAN) {
        return fallback;
    }
    uint8_t val = 0;
    plist_get_bool_val(node.get(), &val);
    return val != 0;
}

int64_t getLockdownInt(lockdownd_client_t lockdown, const char* domain, const char* key, int64_t fallback = -1) {
    plist_t raw = nullptr;
    if (lockdownd_get_value(lockdown, domain, key, &raw) != LOCKDOWN_E_SUCCESS || !raw) {
        return fallback;
    }
    UniquePlist node(raw);
    if (plist_get_node_type(node.get()) != PLIST_UINT) {
        return fallback;
    }
    uint64_t val = 0;
    plist_get_uint_val(node.get(), &val);
    return static_cast<int64_t>(val);
}

uint64_t getLockdownUInt(lockdownd_client_t lockdown, const char* domain, const char* key, uint64_t fallback = 0) {
    plist_t raw = nullptr;
    if (lockdownd_get_value(lockdown, domain, key, &raw) != LOCKDOWN_E_SUCCESS || !raw) {
        return fallback;
    }
    UniquePlist node(raw);
    if (plist_get_node_type(node.get()) != PLIST_UINT) {
        return fallback;
    }
    uint64_t val = 0;
    plist_get_uint_val(node.get(), &val);
    return val;
}

std::string getDictString(plist_t dict, const char* key) {
    if (!dict || plist_get_node_type(dict) != PLIST_DICT) return "";
    plist_t item = plist_dict_get_item(dict, key);
    if (!item || plist_get_node_type(item) != PLIST_STRING) return "";
    char* val = nullptr;
    plist_get_string_val(item, &val);
    if (!val) return "";
    std::string out(val);
    free(val);
    return out;
}

int64_t getDictInt(plist_t dict, const char* key, int64_t fallback = -1) {
    if (!dict || plist_get_node_type(dict) != PLIST_DICT) return fallback;
    plist_t item = plist_dict_get_item(dict, key);
    if (!item) return fallback;
    plist_type t = plist_get_node_type(item);
    if (t == PLIST_UINT) {
        uint64_t v = 0;
        plist_get_uint_val(item, &v);
        return static_cast<int64_t>(v);
    }
    if (t == PLIST_REAL) {
        double d = 0.0;
        plist_get_real_val(item, &d);
        return static_cast<int64_t>(std::llround(d));
    }
    return fallback;
}

bool getDictBool(plist_t dict, const char* key, bool fallback = false) {
    if (!dict || plist_get_node_type(dict) != PLIST_DICT) return fallback;
    plist_t item = plist_dict_get_item(dict, key);
    if (!item || plist_get_node_type(item) != PLIST_BOOLEAN) return fallback;
    uint8_t v = 0;
    plist_get_bool_val(item, &v);
    return v != 0;
}

std::string plistScalarToString(plist_t node) {
    if (!node) return "";
    switch (plist_get_node_type(node)) {
        case PLIST_STRING: {
            char* s = nullptr;
            plist_get_string_val(node, &s);
            std::string out = s ? s : "";
            free(s);
            return out;
        }
        case PLIST_BOOLEAN: {
            uint8_t b = 0;
            plist_get_bool_val(node, &b);
            return b ? "true" : "false";
        }
        case PLIST_UINT: {
            uint64_t u = 0;
            plist_get_uint_val(node, &u);
            return std::to_string(u);
        }
        case PLIST_REAL: {
            double d = 0.0;
            plist_get_real_val(node, &d);
            std::ostringstream oss;
            oss << std::fixed << std::setprecision(2) << d;
            return oss.str();
        }
        case PLIST_DATA: {
            char* data = nullptr;
            uint64_t len = 0;
            plist_get_data_val(node, &data, &len);
            free(data);
            return "<binary " + std::to_string(len) + " bytes>";
        }
        case PLIST_ARRAY:
            return "<array[" + std::to_string(plist_array_get_size(node)) + "]>";
        case PLIST_DICT:
            return "<dict{" + std::to_string(plist_dict_get_size(node)) + "}>";
        default:
            return "";
    }
}

std::string toHexUpper(uint64_t val, int width = 0) {
    std::ostringstream oss;
    oss << std::uppercase << std::hex;
    if (width > 0) oss << std::setw(width) << std::setfill('0');
    oss << val;
    return oss.str();
}

uint32_t parseIosVersionPacked(const std::string& version_str) {
    int major = 0, minor = 0, patch = 0;
    if (std::sscanf(version_str.c_str(), "%d.%d.%d", &major, &minor, &patch) >= 2) {
        return ((major & 0xFF) << 16) | ((minor & 0xFF) << 8) | (patch & 0xFF);
    }
    return 0;
}

bool containsCaseInsensitive(const std::string& haystack, const char* needle) {
    if (!needle || !*needle) return false;
    std::string h = haystack;
    std::string n = needle;
    for (auto& c : h) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    for (auto& c : n) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return h.find(n) != std::string::npos;
}

// Busca recursiva leve por chave em árvore IORegistry plist (para AppleSmartBattery)
plist_t findDictContainingKey(plist_t node, const char* key, int depth = 0) {
    if (!node || depth > 8) return nullptr;
    plist_type t = plist_get_node_type(node);
    if (t == PLIST_DICT) {
        if (plist_dict_get_item(node, key) != nullptr) {
            return node;
        }
        plist_dict_iter it = nullptr;
        plist_dict_new_iter(node, &it);
        if (!it) return nullptr;
        char* k = nullptr;
        plist_t val = nullptr;
        plist_t found = nullptr;
        do {
            k = nullptr;
            val = nullptr;
            plist_dict_next_item(node, it, &k, &val);
            if (k) {
                free(k);
                if (val && !found) {
                    found = findDictContainingKey(val, key, depth + 1);
                }
            }
        } while (k && !found);
        free(it);
        return found;
    }
    if (t == PLIST_ARRAY) {
        uint32_t sz = plist_array_get_size(node);
        for (uint32_t i = 0; i < sz; ++i) {
            plist_t found = findDictContainingKey(plist_array_get_item(node, i), key, depth + 1);
            if (found) return found;
        }
    }
    return nullptr;
}

// --------------------- Helpers de Sessão usbmux & Bateria --------------------

bool openIdeviceWithDiag(const std::string& udid, UniqueIdevice& out_dev, const char* tag) {
    idevice_t raw_dev = nullptr;
    idevice_error_t derr = idevice_new_with_options(&raw_dev, udid.c_str(), IDEVICE_LOOKUP_USBMUX);
    if (derr == IDEVICE_E_SUCCESS && raw_dev) {
        out_dev.reset(raw_dev);
        return true;
    }

    auto stripHyphens = [](const std::string& s) {
        std::string out;
        out.reserve(s.size());
        for (char c : s) {
            if (c != '-') out.push_back(static_cast<char>(std::toupper(static_cast<unsigned char>(c))));
        }
        return out;
    };
    const std::string target_plain = stripHyphens(udid);

    usbmuxd_device_info_t* dev_list = nullptr;
    int list_rc = usbmuxd_get_device_list(&dev_list);
    std::string found_list;
    std::string matched_udid;
    if (list_rc > 0 && dev_list) {
        for (int i = 0; dev_list[i].handle > 0; ++i) {
            if (!found_list.empty()) found_list += ", ";
            found_list += dev_list[i].udid;
            if (dev_list[i].conn_type == CONNECTION_TYPE_USB &&
                stripHyphens(dev_list[i].udid) == target_plain) {
                matched_udid = dev_list[i].udid;
            }
        }
        usbmuxd_device_list_free(&dev_list);
    } else if (dev_list) {
        usbmuxd_device_list_free(&dev_list);
    }

    if (!matched_udid.empty()) {
        raw_dev = nullptr;
        if (idevice_new_with_options(&raw_dev, matched_udid.c_str(), IDEVICE_LOOKUP_USBMUX) == IDEVICE_E_SUCCESS && raw_dev) {
            out_dev.reset(raw_dev);
            return true;
        }
    }

    char diag_buf[256] = {0};
    usbmuxd_android_get_diag(diag_buf, sizeof(diag_buf));
    emitNativeLog(1, tag ? tag : "usbmux",
                  "[" + udid + "] idevice_new_with_options falhou (derr=" + std::to_string(derr) +
                  ", list_rc=" + std::to_string(list_rc) +
                  ", visible=[" + found_list + "], diag={" + diag_buf + "})");
    return false;
}

struct SmartBatteryData {
    int64_t cycle_count = -1;
    int64_t design_cap = -1;
    int64_t fcc = -1;
    int64_t nominal_cap = -1;
    int64_t raw_max_cap = -1;
    int64_t raw_curr_cap = -1;
    int64_t actual_mah = -1;
    int64_t health_pct = -1;
    int64_t current_pct = -1;
    int64_t voltage_mv = -1;
    int64_t amperage_ma = 0;
    int64_t temp_centi_c = -1;
    double temp_c = -1.0;
    bool is_charging = false;
    bool ext_connected = false;
    std::string battery_serial;
    int64_t adapter_watts = -1;
    int64_t adapter_voltage_mv = -1;
    int64_t adapter_current_ma = -1;
};

void parseSmartBatteryDict(plist_t sb, SmartBatteryData& out) {
    if (!sb || plist_get_node_type(sb) != PLIST_DICT) return;
    int64_t cc = getDictInt(sb, "CycleCount", -1);
    if (cc >= 0) out.cycle_count = cc;
    int64_t dc = getDictInt(sb, "DesignCapacity", -1);
    if (dc > 0) out.design_cap = dc;
    int64_t nc = getDictInt(sb, "NominalChargeCapacity", -1);
    if (nc > 0) out.nominal_cap = nc;
    int64_t rmc = getDictInt(sb, "AppleRawMaxCapacity", -1);
    if (rmc > 0) out.raw_max_cap = rmc;
    int64_t rcc = getDictInt(sb, "AppleRawCurrentCapacity", -1);
    if (rcc >= 0) out.raw_curr_cap = rcc;
    int64_t v = getDictInt(sb, "Voltage", -1);
    if (v > 0) out.voltage_mv = v;
    if (plist_dict_get_item(sb, "InstantAmperage") != nullptr) {
        out.amperage_ma = getDictInt(sb, "InstantAmperage", out.amperage_ma);
    } else if (plist_dict_get_item(sb, "Amperage") != nullptr) {
        out.amperage_ma = getDictInt(sb, "Amperage", out.amperage_ma);
    }
    int64_t t = getDictInt(sb, "Temperature", -1);
    if (t > 0) out.temp_centi_c = t;
    int64_t cp = getDictInt(sb, "CurrentCapacity", -1);
    if (cp >= 0) out.current_pct = cp;
    if (plist_dict_get_item(sb, "IsCharging") != nullptr) {
        out.is_charging = getDictBool(sb, "IsCharging", out.is_charging);
    }
    if (plist_dict_get_item(sb, "ExternalConnected") != nullptr) {
        out.ext_connected = getDictBool(sb, "ExternalConnected", out.ext_connected);
    }
    std::string ser = getDictString(sb, "Serial");
    if (!ser.empty()) out.battery_serial = ser;

    plist_t adapter = plist_dict_get_item(sb, "AdapterDetails");
    if (adapter && plist_get_node_type(adapter) == PLIST_DICT) {
        int64_t w = getDictInt(adapter, "Watts", -1);
        if (w >= 0) out.adapter_watts = w;
        int64_t av = getDictInt(adapter, "AdapterVoltage", -1);
        if (av > 0) out.adapter_voltage_mv = av;
        int64_t ac = getDictInt(adapter, "Current", -1);
        if (ac > 0) out.adapter_current_ma = ac;
    }
}

void readSmartBatteryFromDiag(diagnostics_relay_client_t diag, SmartBatteryData& out) {
    if (!diag) return;

    // 1. GasGauge (rápido e compatível com todos os iOS, inclusive na tela Hello)
    plist_t gg_raw = nullptr;
    if (diagnostics_relay_request_diagnostics(diag, "GasGauge", &gg_raw) == DIAGNOSTICS_RELAY_E_SUCCESS && gg_raw) {
        UniquePlist gg_root(gg_raw);
        plist_t gg = plist_dict_get_item(gg_root.get(), "GasGauge");
        if (!gg || plist_get_node_type(gg) != PLIST_DICT) gg = gg_root.get();
        int64_t cc = getDictInt(gg, "CycleCount", -1);
        if (cc >= 0) out.cycle_count = cc;
        int64_t dc = getDictInt(gg, "DesignCapacity", -1);
        if (dc > 0) out.design_cap = dc;
        int64_t f = getDictInt(gg, "FullChargeCapacity", -1);
        if (f > 0) out.fcc = f;
    }

    // 2. IORegistry AppleSmartBattery (NominalChargeCapacity, AppleRawMaxCapacity, mV, mA, °C, Serial)
    plist_t ioreg_raw = nullptr;
    if (diagnostics_relay_query_ioregistry_entry(diag, "AppleSmartBattery", nullptr, &ioreg_raw) == DIAGNOSTICS_RELAY_E_SUCCESS && ioreg_raw) {
        UniquePlist ioreg_root(ioreg_raw);
        plist_t sb = findDictContainingKey(ioreg_root.get(), "NominalChargeCapacity");
        if (!sb) sb = findDictContainingKey(ioreg_root.get(), "CycleCount");
        if (!sb) sb = findDictContainingKey(ioreg_root.get(), "DesignCapacity");
        parseSmartBatteryDict(sb, out);
    }

    // 3. Fallback IOPMPowerSource (útil em versões recentes iOS 18/26/27 quando AppleSmartBattery muda de nó)
    if (out.nominal_cap <= 0 && out.voltage_mv <= 0) {
        plist_t iopm_raw = nullptr;
        if (diagnostics_relay_query_ioregistry_entry(diag, nullptr, "IOPMPowerSource", &iopm_raw) == DIAGNOSTICS_RELAY_E_SUCCESS && iopm_raw) {
            UniquePlist iopm_root(iopm_raw);
            plist_t sb = findDictContainingKey(iopm_root.get(), "NominalChargeCapacity");
            if (!sb) sb = findDictContainingKey(iopm_root.get(), "CycleCount");
            if (!sb) sb = findDictContainingKey(iopm_root.get(), "Voltage");
            parseSmartBatteryDict(sb, out);
        }
    }

    out.actual_mah = (out.nominal_cap > 0)
        ? out.nominal_cap
        : ((out.raw_max_cap > 0) ? out.raw_max_cap : (out.fcc > 100 ? out.fcc : -1));

    if (out.actual_mah > 0 && out.design_cap > 0) {
        int64_t p = static_cast<int64_t>(
            std::llround((static_cast<double>(out.actual_mah) * 100.0) / static_cast<double>(out.design_cap)));
        out.health_pct = (p > 100) ? 100 : p;
    } else if (out.fcc > 0 && out.fcc <= 100) {
        out.health_pct = out.fcc;
    }

    out.temp_c = (out.temp_centi_c > 0) ? (static_cast<double>(out.temp_centi_c) / 100.0) : -1.0;
}

// --------------------- Abertura Isolada de lockdownd -------------------------

lockdownd_error_t connectLockdown(
    idevice_t device,
    UniqueLockdown& out_lockdown,
    bool& out_paired,
    const std::string& udid)
{
    lockdownd_client_t raw = nullptr;
    lockdownd_error_t err = lockdownd_client_new_with_handshake(device, &raw, kLockdownLabel);
    if (err == LOCKDOWN_E_SUCCESS && raw) {
        out_lockdown.reset(raw);
        out_paired = true;
        return LOCKDOWN_E_SUCCESS;
    }

    emitNativeLog(2, "lockdownd",
                  "[" + udid + "] Handshake SSL/pareamento retornou erro " + std::to_string(err) +
                  " — tentando sessão básica (unpaired/unactivated).");

    raw = nullptr;
    err = lockdownd_client_new(device, &raw, kLockdownLabel);
    if (err == LOCKDOWN_E_SUCCESS && raw) {
        out_lockdown.reset(raw);
        out_paired = false;
    }
    return err;
}

// ------------- 1. Diagnóstico Principal 3uTools (nativeGetDeviceInfo) --------

std::string queryDeviceInfoImpl(const std::string& udid) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) {
        return "{\"error\":\"Dispositivo não registrado no pool USB\",\"udid\":\"" + escapeJson(udid) + "\"}";
    }

    std::lock_guard<std::mutex> device_lock(*session->op_mutex);
    if (!session->active.load(std::memory_order_acquire)) {
        return "{\"error\":\"Dispositivo desconectado\",\"udid\":\"" + escapeJson(udid) + "\"}";
    }

    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "lockdownd")) {
        return "{\"error\":\"Falha ao abrir sessão usbmux\",\"code\":-3}";
    }

    UniqueLockdown lockdown;
    bool paired = false;
    lockdownd_error_t lerr = connectLockdown(device.get(), lockdown, paired, udid);
    if (lerr != LOCKDOWN_E_SUCCESS || !lockdown) {
        emitNativeLog(1, "lockdownd", "[" + udid + "] Falha ao conectar lockdownd: " + std::to_string(lerr));
        return "{\"error\":\"Falha no handshake lockdownd\",\"code\":" + std::to_string(lerr) + "}";
    }

    emitNativeLog(4, "lockdownd", "[" + udid + "] Handshake concluído (paired=" + std::string(paired ? "true" : "false") + "). Lendo domínios 3uTools...");

    // Domínio geral (NULL)
    const std::string product_type    = getLockdownString(lockdown.get(), nullptr, "ProductType");
    const std::string product_name    = getLockdownString(lockdown.get(), nullptr, "ProductName");
    const std::string ios_version     = getLockdownString(lockdown.get(), nullptr, "ProductVersion");
    const std::string build_version   = getLockdownString(lockdown.get(), nullptr, "BuildVersion");
    const std::string serial_number   = getLockdownString(lockdown.get(), nullptr, "SerialNumber");
    const std::string imei            = getLockdownString(lockdown.get(), nullptr, "InternationalMobileEquipmentIdentity");
    const std::string imei2           = getLockdownString(lockdown.get(), nullptr, "InternationalMobileEquipmentIdentity2");
    const std::string meid            = getLockdownString(lockdown.get(), nullptr, "MobileEquipmentIdentifier");
    const std::string iccid           = getLockdownString(lockdown.get(), nullptr, "IntegratedCircuitCardIdentity");
    const std::string phone_number    = getLockdownString(lockdown.get(), nullptr, "PhoneNumber");
    const std::string device_name     = getLockdownString(lockdown.get(), nullptr, "DeviceName");
    const std::string model_number    = getLockdownString(lockdown.get(), nullptr, "ModelNumber");
    const std::string region_info     = getLockdownString(lockdown.get(), nullptr, "RegionInfo");
    const std::string hardware_model  = getLockdownString(lockdown.get(), nullptr, "HardwareModel");
    const std::string hardware_plat   = getLockdownString(lockdown.get(), nullptr, "HardwarePlatform");
    const std::string cpu_arch        = getLockdownString(lockdown.get(), nullptr, "CPUArchitecture");
    const std::string wifi_mac        = getLockdownString(lockdown.get(), nullptr, "WiFiAddress");
    const std::string bt_mac          = getLockdownString(lockdown.get(), nullptr, "BluetoothAddress");
    const std::string device_color    = getLockdownString(lockdown.get(), nullptr, "DeviceColor");
    const std::string enclosure_color = getLockdownString(lockdown.get(), nullptr, "DeviceEnclosureColor");
    const std::string mlb_serial      = getLockdownString(lockdown.get(), nullptr, "MLBSerialNumber");
    const std::string baseband        = getLockdownString(lockdown.get(), nullptr, "BasebandVersion");
    const std::string act_state       = getLockdownString(lockdown.get(), nullptr, "ActivationState");
    const std::string sim_status      = getLockdownString(lockdown.get(), nullptr, "SIMStatus");
    const bool act_ack                = getLockdownBool(lockdown.get(), nullptr, "ActivationStateAcknowledged", false);
    const bool passcode_protected     = getLockdownBool(lockdown.get(), nullptr, "PasswordProtected", false);
    const bool production_soc         = getLockdownBool(lockdown.get(), nullptr, "ProductionSOC", true);

    const uint64_t ecid_raw           = getLockdownUInt(lockdown.get(), nullptr, "UniqueChipID", 0);
    const uint64_t chip_id            = getLockdownUInt(lockdown.get(), nullptr, "ChipID", 0);
    const uint64_t board_id           = getLockdownUInt(lockdown.get(), nullptr, "BoardId", 0);
    const std::string ecid_hex        = ecid_raw ? toHexUpper(ecid_raw, 16) : "";
    const std::string ecid_dec        = ecid_raw ? std::to_string(ecid_raw) : "";

    // Heurística leve de Jailbreak (serviço com.apple.afc2 presente em aparelhos com JB clássico)
    bool jailbroken = false;
    if (paired) {
        lockdownd_service_descriptor_t afc2_svc = nullptr;
        if (lockdownd_start_service(lockdown.get(), "com.apple.afc2", &afc2_svc) == LOCKDOWN_E_SUCCESS && afc2_svc) {
            jailbroken = true;
            lockdownd_service_descriptor_free(afc2_svc);
        }
    }

    // Domínio de bateria (com.apple.mobile.battery)
    const int64_t battery_level = getLockdownInt(lockdown.get(), "com.apple.mobile.battery", "BatteryCurrentCapacity", -1);
    const bool battery_charging = getLockdownBool(lockdown.get(), "com.apple.mobile.battery", "BatteryIsCharging", false);

    // Domínio de armazenamento estilo barra colorida 3uTools (com.apple.disk_usage)
    const int64_t total_disk_bytes   = getLockdownInt(lockdown.get(), "com.apple.disk_usage", "TotalDiskCapacity", -1);
    const int64_t total_data_cap     = getLockdownInt(lockdown.get(), "com.apple.disk_usage", "TotalDataCapacity", -1);
    const int64_t total_data_avail   = getLockdownInt(lockdown.get(), "com.apple.disk_usage", "TotalDataAvailable", -1);
    const int64_t total_sys_cap      = getLockdownInt(lockdown.get(), "com.apple.disk_usage", "TotalSystemCapacity", -1);
    const int64_t app_usage_bytes    = getLockdownInt(lockdown.get(), "com.apple.disk_usage", "MobileApplicationUsage", 0);
    const int64_t camera_usage_bytes = getLockdownInt(lockdown.get(), "com.apple.disk_usage", "CameraUsage", 0);
    const int64_t photo_usage_bytes  = getLockdownInt(lockdown.get(), "com.apple.disk_usage", "PhotoUsage", 0);
    const int64_t audio_usage_bytes  = getLockdownInt(lockdown.get(), "com.apple.disk_usage", "AudioUsage", 0);
    const int64_t video_usage_bytes  = getLockdownInt(lockdown.get(), "com.apple.disk_usage", "VideoUsage", 0);

    // Domínio iCloud / Find My iPhone (com.apple.fmip)
    std::string icloud_fmi_status = "Unknown";
    {
        plist_t fmip_raw = nullptr;
        if (lockdownd_get_value(lockdown.get(), "com.apple.fmip", "IsAssociated", &fmip_raw) == LOCKDOWN_E_SUCCESS && fmip_raw) {
            UniquePlist fmip(fmip_raw);
            if (plist_get_node_type(fmip.get()) == PLIST_BOOLEAN) {
                uint8_t associated = 0;
                plist_get_bool_val(fmip.get(), &associated);
                icloud_fmi_status = associated ? "ON (Find My Associado)" : "OFF";
            }
        }
    }

    // Domínios MDM / DEP / Supervision
    bool mdm_supervised = getLockdownBool(lockdown.get(), "com.apple.mobile.chaperone", "DeviceIsChaperoned", false);
    if (getLockdownBool(lockdown.get(), "com.apple.mobile.cloud_configuration", "IsSupervised", false)) {
        mdm_supervised = true;
    }
    const bool mdm_unremovable = getLockdownBool(lockdown.get(), "com.apple.mobile.cloud_configuration", "IsMDMUnremovable", false);
    const std::string mdm_org  = getLockdownString(lockdown.get(), "com.apple.mobile.cloud_configuration", "OrganizationName");

    // Telemetria completa de bateria na leitura inicial (GasGauge + AppleSmartBattery + IOPMPowerSource)
    SmartBatteryData sb;
    sb.current_pct = battery_level;
    sb.is_charging = battery_charging;

    if (paired) {
        lockdownd_service_descriptor_t svc_raw = nullptr;
        if (lockdownd_start_service(lockdown.get(), "com.apple.mobile.diagnostics_relay", &svc_raw) == LOCKDOWN_E_SUCCESS && svc_raw) {
            UniqueServiceDesc svc(svc_raw);
            diagnostics_relay_client_t diag_raw = nullptr;
            if (diagnostics_relay_client_new(device.get(), svc.get(), &diag_raw) == DIAGNOSTICS_RELAY_E_SUCCESS && diag_raw) {
                UniqueDiagRelay diag(diag_raw);
                readSmartBatteryFromDiag(diag.get(), sb);
            }
        }
    }

    const int64_t final_cur_pct = (sb.current_pct >= 0) ? sb.current_pct : battery_level;

    std::ostringstream json;
    json << "{"
         << "\"udid\":\"" << escapeJson(udid) << "\","
         << "\"busNum\":" << session->bus_num << ","
         << "\"devAddr\":" << session->dev_addr << ","
         << "\"fileDescriptor\":" << session->android_fd << ","
         << "\"paired\":" << (paired ? "true" : "false") << ","
         << "\"jailbroken\":" << (jailbroken ? "true" : "false") << ","
         << "\"productionSoc\":" << (production_soc ? "true" : "false") << ","
         << "\"productType\":\"" << escapeJson(product_type) << "\","
         << "\"productName\":\"" << escapeJson(product_name) << "\","
         << "\"deviceName\":\"" << escapeJson(device_name) << "\","
         << "\"iosVersion\":\"" << escapeJson(ios_version) << "\","
         << "\"buildVersion\":\"" << escapeJson(build_version) << "\","
         << "\"serialNumber\":\"" << escapeJson(serial_number) << "\","
         << "\"imei\":\"" << escapeJson(imei) << "\","
         << "\"imei2\":\"" << escapeJson(imei2) << "\","
         << "\"meid\":\"" << escapeJson(meid) << "\","
         << "\"iccid\":\"" << escapeJson(iccid) << "\","
         << "\"phoneNumber\":\"" << escapeJson(phone_number) << "\","
         << "\"ecidHex\":\"" << escapeJson(ecid_hex) << "\","
         << "\"ecidDec\":\"" << escapeJson(ecid_dec) << "\","
         << "\"chipId\":\"" << (chip_id ? "0x" + toHexUpper(chip_id) : "") << "\","
         << "\"boardId\":\"" << (board_id ? "0x" + toHexUpper(board_id) : "") << "\","
         << "\"modelNumber\":\"" << escapeJson(model_number) << "\","
         << "\"regionInfo\":\"" << escapeJson(region_info) << "\","
         << "\"hardwareModel\":\"" << escapeJson(hardware_model) << "\","
         << "\"hardwarePlatform\":\"" << escapeJson(hardware_plat) << "\","
         << "\"cpuArchitecture\":\"" << escapeJson(cpu_arch) << "\","
         << "\"wifiAddress\":\"" << escapeJson(wifi_mac) << "\","
         << "\"bluetoothAddress\":\"" << escapeJson(bt_mac) << "\","
         << "\"deviceColor\":\"" << escapeJson(device_color) << "\","
         << "\"enclosureColor\":\"" << escapeJson(enclosure_color) << "\","
         << "\"mlbSerialNumber\":\"" << escapeJson(mlb_serial) << "\","
         << "\"basebandVersion\":\"" << escapeJson(baseband) << "\","
         << "\"simStatus\":\"" << escapeJson(sim_status) << "\","
         << "\"totalDiskBytes\":" << total_disk_bytes << ","
         << "\"storage\":{"
         << "\"totalDiskBytes\":" << total_disk_bytes << ","
         << "\"totalDataCapacity\":" << total_data_cap << ","
         << "\"totalDataAvailable\":" << total_data_avail << ","
         << "\"totalSystemCapacity\":" << total_sys_cap << ","
         << "\"appUsageBytes\":" << app_usage_bytes << ","
         << "\"mediaUsageBytes\":" << (camera_usage_bytes + photo_usage_bytes + audio_usage_bytes + video_usage_bytes)
         << "},"
         << "\"battery\":{"
         << "\"currentCapacity\":" << final_cur_pct << ","
         << "\"isCharging\":" << (sb.is_charging ? "true" : "false") << ","
         << "\"cycleCount\":" << sb.cycle_count << ","
         << "\"designCapacityMah\":" << sb.design_cap << ","
         << "\"fullChargeCapacity\":" << sb.fcc << ","
         << "\"actualCapacityMah\":" << sb.actual_mah << ","
         << "\"rawCurrentCapacityMah\":" << sb.raw_curr_cap << ","
         << "\"healthPercent\":" << sb.health_pct << ","
         << "\"voltageMv\":" << sb.voltage_mv << ","
         << "\"instantAmperageMa\":" << sb.amperage_ma << ","
         << "\"temperatureC\":" << std::fixed << std::setprecision(1) << sb.temp_c << ","
         << "\"externalConnected\":" << (sb.ext_connected ? "true" : "false") << ","
         << "\"batterySerial\":\"" << escapeJson(sb.battery_serial) << "\","
         << "\"adapterWatts\":" << sb.adapter_watts << ","
         << "\"adapterVoltageMv\":" << sb.adapter_voltage_mv << ","
         << "\"adapterCurrentMa\":" << sb.adapter_current_ma
         << "},"
         << "\"security\":{"
         << "\"activationState\":\"" << escapeJson(act_state.empty() ? "Unknown" : act_state) << "\","
         << "\"activationAcknowledged\":" << (act_ack ? "true" : "false") << ","
         << "\"passcodeProtected\":" << (passcode_protected ? "true" : "false") << ","
         << "\"icloudFmiStatus\":\"" << escapeJson(icloud_fmi_status) << "\","
         << "\"mdmSupervised\":" << (mdm_supervised ? "true" : "false") << ","
         << "\"mdmUnremovable\":" << (mdm_unremovable ? "true" : "false") << ","
         << "\"mdmOrganization\":\"" << escapeJson(mdm_org) << "\""
         << "}"
         << "}";

    emitNativeLog(4, "lockdownd",
                  "[" + udid + "] Diagnóstico 3uTools lido: " + product_type +
                  " | iOS " + ios_version + " | SN=" + serial_number +
                  " | State=" + act_state + " | Bat=" + std::to_string(sb.health_pct) + "% (" +
                  std::to_string(sb.cycle_count) + "c, " + std::to_string(sb.actual_mah) + "/" +
                  std::to_string(sb.design_cap) + " mAh, " + std::to_string(sb.voltage_mv) + " mV)");

    return json.str();
}

// -------- 2. Dump Completo de Propriedades (View iDevice Details) ------------

std::string queryFullDeviceDetailsImpl(const std::string& udid) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) return "{\"error\":\"Dispositivo não registrado\"}";

    std::lock_guard<std::mutex> device_lock(*session->op_mutex);
    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "details")) {
        return "{\"error\":\"Falha ao abrir sessão usbmux\"}";
    }

    UniqueLockdown lockdown;
    bool paired = false;
    if (connectLockdown(device.get(), lockdown, paired, udid) != LOCKDOWN_E_SUCCESS || !lockdown) {
        return "{\"error\":\"Falha ao conectar lockdownd\"}";
    }

    plist_t all_raw = nullptr;
    if (lockdownd_get_value(lockdown.get(), nullptr, nullptr, &all_raw) != LOCKDOWN_E_SUCCESS || !all_raw) {
        return "{\"error\":\"Não foi possível ler o dicionário completo do lockdownd\"}";
    }
    UniquePlist all_dict(all_raw);

    std::ostringstream json;
    json << "{\"items\":[";
    plist_dict_iter it = nullptr;
    plist_dict_new_iter(all_dict.get(), &it);
    bool first = true;
    if (it) {
        char* key = nullptr;
        plist_t val = nullptr;
        do {
            key = nullptr;
            val = nullptr;
            plist_dict_next_item(all_dict.get(), it, &key, &val);
            if (key) {
                std::string kstr(key);
                free(key);
                std::string vstr = plistScalarToString(val);
                if (!vstr.empty()) {
                    if (!first) json << ",";
                    first = false;
                    json << "{\"key\":\"" << escapeJson(kstr)
                         << "\",\"value\":\"" << escapeJson(vstr) << "\"}";
                }
            }
        } while (key);
        free(it);
    }
    json << "]}";
    return json.str();
}

// ------ 3. Detalhes Avançados de Bateria (IORegistry AppleSmartBattery) ------

std::string queryBatteryDetailsImpl(const std::string& udid) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) return "{\"error\":\"Dispositivo não registrado\"}";

    std::lock_guard<std::mutex> device_lock(*session->op_mutex);
    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "battery")) {
        return "{\"error\":\"Dispositivo inacessível via usbmux\"}";
    }

    diagnostics_relay_client_t diag_raw = nullptr;
    if (diagnostics_relay_client_start_service(device.get(), &diag_raw, kLockdownLabel) != DIAGNOSTICS_RELAY_E_SUCCESS || !diag_raw) {
        return "{\"error\":\"Pareamento (Confiar no Tablet) necessário para acessar diagnostics_relay\"}";
    }
    UniqueDiagRelay diag(diag_raw);

    SmartBatteryData sb;
    readSmartBatteryFromDiag(diag.get(), sb);

    std::ostringstream json;
    json << "{"
         << "\"udid\":\"" << escapeJson(udid) << "\","
         << "\"cycleCount\":" << sb.cycle_count << ","
         << "\"designCapacityMah\":" << sb.design_cap << ","
         << "\"actualCapacityMah\":" << sb.actual_mah << ","
         << "\"rawCurrentCapacityMah\":" << sb.raw_curr_cap << ","
         << "\"healthPercent\":" << sb.health_pct << ","
         << "\"currentPercent\":" << sb.current_pct << ","
         << "\"voltageMv\":" << sb.voltage_mv << ","
         << "\"instantAmperageMa\":" << sb.amperage_ma << ","
         << "\"temperatureC\":" << std::fixed << std::setprecision(1) << sb.temp_c << ","
         << "\"isCharging\":" << (sb.is_charging ? "true" : "false") << ","
         << "\"externalConnected\":" << (sb.ext_connected ? "true" : "false") << ","
         << "\"batterySerial\":\"" << escapeJson(sb.battery_serial) << "\","
         << "\"adapterWatts\":" << sb.adapter_watts << ","
         << "\"adapterVoltageMv\":" << sb.adapter_voltage_mv << ","
         << "\"adapterCurrentMa\":" << sb.adapter_current_ma
         << "}";

    emitNativeLog(4, "battery",
                  "[" + udid + "] AppleSmartBattery: " + std::to_string(sb.health_pct) + "% | " +
                  std::to_string(sb.cycle_count) + " ciclos | " + std::to_string(sb.actual_mah) + "/" +
                  std::to_string(sb.design_cap) + " mAh | " + std::to_string(sb.voltage_mv) + " mV");
    return json.str();
}

// -------- 4. Gerenciador de Aplicativos 3uTools (installation_proxy) ---------

std::string listInstalledAppsImpl(const std::string& udid) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) return "{\"error\":\"Dispositivo não registrado\"}";

    std::lock_guard<std::mutex> device_lock(*session->op_mutex);
    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "apps")) {
        return "{\"error\":\"Dispositivo inacessível via usbmux\"}";
    }

    instproxy_client_t ipc_raw = nullptr;
    if (instproxy_client_start_service(device.get(), &ipc_raw, kLockdownLabel) != INSTPROXY_E_SUCCESS || !ipc_raw) {
        return "{\"error\":\"Falha ao iniciar installation_proxy (verifique se o iPhone confiou no tablet)\"}";
    }
    UniqueInstProxy ipc(ipc_raw);

    plist_t opts = instproxy_client_options_new();
    instproxy_client_options_add(opts, "ApplicationType", "Any", nullptr);
    instproxy_client_options_set_return_attributes(
        opts,
        "CFBundleIdentifier",
        "CFBundleDisplayName",
        "CFBundleName",
        "CFBundleShortVersionString",
        "ApplicationType",
        "StaticDiskUsage",
        "DynamicDiskUsage",
        nullptr
    );

    plist_t apps_raw = nullptr;
    instproxy_error_t err = instproxy_browse(ipc.get(), opts, &apps_raw);
    instproxy_client_options_free(opts);

    if (err != INSTPROXY_E_SUCCESS || !apps_raw) {
        return "{\"error\":\"instproxy_browse falhou (code=" + std::to_string(err) + ")\"}";
    }
    UniquePlist apps(apps_raw);

    std::ostringstream json;
    json << "{\"apps\":[";
    uint32_t count = (plist_get_node_type(apps.get()) == PLIST_ARRAY) ? plist_array_get_size(apps.get()) : 0;
    bool first = true;
    for (uint32_t i = 0; i < count; ++i) {
        plist_t item = plist_array_get_item(apps.get(), i);
        if (!item || plist_get_node_type(item) != PLIST_DICT) continue;
        std::string bundle_id = getDictString(item, "CFBundleIdentifier");
        if (bundle_id.empty()) continue;
        std::string display_name = getDictString(item, "CFBundleDisplayName");
        if (display_name.empty()) display_name = getDictString(item, "CFBundleName");
        if (display_name.empty()) display_name = bundle_id;
        std::string version   = getDictString(item, "CFBundleShortVersionString");
        std::string app_type  = getDictString(item, "ApplicationType");
        int64_t static_bytes  = getDictInt(item, "StaticDiskUsage", 0);
        int64_t dynamic_bytes = getDictInt(item, "DynamicDiskUsage", 0);

        if (!first) json << ",";
        first = false;
        json << "{"
             << "\"bundleId\":\"" << escapeJson(bundle_id) << "\","
             << "\"name\":\"" << escapeJson(display_name) << "\","
             << "\"version\":\"" << escapeJson(version) << "\","
             << "\"appType\":\"" << escapeJson(app_type.empty() ? "User" : app_type) << "\","
             << "\"staticBytes\":" << static_bytes << ","
             << "\"dynamicBytes\":" << dynamic_bytes
             << "}";
    }
    json << "]}";
    emitNativeLog(4, "apps", "[" + udid + "] " + std::to_string(count) + " aplicativo(s) listado(s) via installation_proxy.");
    return json.str();
}

jint uninstallAppImpl(const std::string& udid, const std::string& bundle_id) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) return -1;

    std::lock_guard<std::mutex> device_lock(*session->op_mutex);
    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "apps")) {
        return -2;
    }

    instproxy_client_t ipc_raw = nullptr;
    if (instproxy_client_start_service(device.get(), &ipc_raw, kLockdownLabel) != INSTPROXY_E_SUCCESS || !ipc_raw) {
        return -3;
    }
    UniqueInstProxy ipc(ipc_raw);

    emitNativeLog(4, "apps", "[" + udid + "] Desinstalando " + bundle_id + "...");
    instproxy_error_t err = instproxy_uninstall(ipc.get(), bundle_id.c_str(), nullptr, nullptr, nullptr);
    if (err == INSTPROXY_E_SUCCESS) {
        emitNativeLog(3, "apps", "[" + udid + "] App removido: " + bundle_id);
        return 0;
    }
    emitNativeLog(1, "apps", "[" + udid + "] Falha ao remover " + bundle_id + " (err=" + std::to_string(err) + ")");
    return static_cast<jint>(err);
}

// ---------- 5. Explorador de Arquivos 3uTools (com.apple.afc) ----------------

std::string listAfcDirectoryImpl(const std::string& udid, const std::string& raw_path) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) return "{\"error\":\"Dispositivo não registrado\"}";

    std::lock_guard<std::mutex> device_lock(*session->op_mutex);
    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "afc")) {
        return "{\"error\":\"Dispositivo inacessível via usbmux\"}";
    }

    afc_client_t afc_raw = nullptr;
    if (afc_client_start_service(device.get(), &afc_raw, kLockdownLabel) != AFC_E_SUCCESS || !afc_raw) {
        return "{\"error\":\"Falha ao abrir serviço AFC (verifique se o iPhone confiou no tablet)\"}";
    }
    UniqueAfcClient afc(afc_raw);

    std::string path = raw_path.empty() ? "/" : raw_path;
    char** entries = nullptr;
    afc_error_t err = afc_read_directory(afc.get(), path.c_str(), &entries);
    if (err != AFC_E_SUCCESS || !entries) {
        return "{\"error\":\"Falha ao ler diretório AFC: " + escapeJson(path) + " (err=" + std::to_string(err) + ")\"}";
    }

    std::ostringstream json;
    json << "{\"path\":\"" << escapeJson(path) << "\",\"entries\":[";
    bool first = true;
    int count = 0;

    for (int i = 0; entries[i] != nullptr && count < 400; ++i) {
        std::string name(entries[i]);
        if (name == "." || name == "..") continue;

        std::string full_path = (path == "/") ? ("/" + name) : (path + "/" + name);
        bool is_dir = false;
        int64_t size_bytes = 0;
        int64_t mtime_ns = 0;

        char** finfo = nullptr;
        if (afc_get_file_info(afc.get(), full_path.c_str(), &finfo) == AFC_E_SUCCESS && finfo) {
            for (int k = 0; finfo[k] != nullptr && finfo[k + 1] != nullptr; k += 2) {
                if (std::strcmp(finfo[k], "st_ifmt") == 0) {
                    is_dir = (std::strcmp(finfo[k + 1], "S_IFDIR") == 0);
                } else if (std::strcmp(finfo[k], "st_size") == 0) {
                    size_bytes = std::strtoll(finfo[k + 1], nullptr, 10);
                } else if (std::strcmp(finfo[k], "st_mtime") == 0) {
                    mtime_ns = std::strtoll(finfo[k + 1], nullptr, 10);
                }
            }
            afc_dictionary_free(finfo);
        }

        if (!first) json << ",";
        first = false;
        json << "{"
             << "\"name\":\"" << escapeJson(name) << "\","
             << "\"path\":\"" << escapeJson(full_path) << "\","
             << "\"isDirectory\":" << (is_dir ? "true" : "false") << ","
             << "\"sizeBytes\":" << size_bytes << ","
             << "\"modifiedMs\":" << (mtime_ns / 1000000LL)
             << "}";
        count++;
    }
    afc_dictionary_free(entries);
    json << "]}";
    return json.str();
}

// -------- 6. Toolbox 3uTools: Pair, Deactivate, Restart, Shutdown, Recovery --

jint pairDeviceImpl(const std::string& udid) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) return -1;
    std::lock_guard<std::mutex> device_lock(*session->op_mutex);

    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "toolbox")) {
        return -2;
    }

    lockdownd_client_t raw_ld = nullptr;
    if (lockdownd_client_new(device.get(), &raw_ld, kLockdownLabel) != LOCKDOWN_E_SUCCESS || !raw_ld) {
        return -3;
    }
    UniqueLockdown lockdown(raw_ld);

    emitNativeLog(4, "toolbox", "[" + udid + "] Solicitando pareamento (toque em 'Confiar' na tela do iPhone)...");
    lockdownd_error_t err = lockdownd_pair(lockdown.get(), nullptr);
    if (err == LOCKDOWN_E_SUCCESS) {
        emitNativeLog(3, "toolbox", "[" + udid + "] Pareamento concluído com sucesso!");
        return 0;
    }
    emitNativeLog(2, "toolbox", "[" + udid + "] Resultado de pareamento: code=" + std::to_string(err));
    return static_cast<jint>(err);
}

jint deactivateDeviceImpl(const std::string& udid) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) return -1;
    std::lock_guard<std::mutex> device_lock(*session->op_mutex);

    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "toolbox")) {
        return -2;
    }

    UniqueLockdown lockdown;
    bool paired = false;
    if (connectLockdown(device.get(), lockdown, paired, udid) != LOCKDOWN_E_SUCCESS || !lockdown) {
        return -3;
    }

    lockdownd_service_descriptor_t svc_raw = nullptr;
    if (lockdownd_start_service(lockdown.get(), MOBILEACTIVATION_SERVICE_NAME, &svc_raw) == LOCKDOWN_E_SUCCESS && svc_raw) {
        UniqueServiceDesc svc(svc_raw);
        mobileactivation_client_t ma_raw = nullptr;
        if (mobileactivation_client_new(device.get(), svc.get(), &ma_raw) == MOBILEACTIVATION_E_SUCCESS && ma_raw) {
            UniqueMobileAct ma(ma_raw);
            if (mobileactivation_deactivate(ma.get()) == MOBILEACTIVATION_E_SUCCESS) {
                emitNativeLog(3, "toolbox", "[" + udid + "] Dispositivo desativado via mobileactivationd.");
                return 0;
            }
        }
    }

    if (lockdownd_deactivate(lockdown.get()) == LOCKDOWN_E_SUCCESS) {
        emitNativeLog(3, "toolbox", "[" + udid + "] Dispositivo desativado via lockdownd.");
        return 0;
    }
    emitNativeLog(1, "toolbox", "[" + udid + "] Falha ao desativar dispositivo.");
    return -4;
}

jint powerActionImpl(const std::string& udid, bool is_shutdown) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) return -1;
    std::lock_guard<std::mutex> device_lock(*session->op_mutex);

    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "toolbox")) {
        return -2;
    }

    diagnostics_relay_client_t diag_raw = nullptr;
    if (diagnostics_relay_client_start_service(device.get(), &diag_raw, kLockdownLabel) != DIAGNOSTICS_RELAY_E_SUCCESS || !diag_raw) {
        emitNativeLog(1, "toolbox", "[" + udid + "] diagnostics_relay indisponível (pareie/confie no iPhone primeiro).");
        return -3;
    }
    UniqueDiagRelay diag(diag_raw);

    diagnostics_relay_error_t err = is_shutdown
        ? diagnostics_relay_shutdown(diag.get(), DIAGNOSTICS_RELAY_ACTION_FLAG_WAIT_FOR_DISCONNECT)
        : diagnostics_relay_restart(diag.get(), DIAGNOSTICS_RELAY_ACTION_FLAG_WAIT_FOR_DISCONNECT);

    if (err == DIAGNOSTICS_RELAY_E_SUCCESS) {
        emitNativeLog(3, "toolbox", "[" + udid + "] Comando " + std::string(is_shutdown ? "DESLIGAR" : "REINICIAR") + " enviado.");
        return 0;
    }
    emitNativeLog(1, "toolbox", "[" + udid + "] Falha ao enviar comando de energia (err=" + std::to_string(err) + ").");
    return static_cast<jint>(err);
}

jint enterRecoveryImpl(const std::string& udid) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) return -1;
    std::lock_guard<std::mutex> device_lock(*session->op_mutex);

    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "toolbox")) {
        return -2;
    }

    UniqueLockdown lockdown;
    bool paired = false;
    if (connectLockdown(device.get(), lockdown, paired, udid) != LOCKDOWN_E_SUCCESS || !lockdown) {
        return -3;
    }

    lockdownd_error_t err = lockdownd_enter_recovery(lockdown.get());
    if (err == LOCKDOWN_E_SUCCESS) {
        emitNativeLog(3, "toolbox", "[" + udid + "] Comando Enter Recovery Mode enviado!");
        return 0;
    }
    emitNativeLog(1, "toolbox", "[" + udid + "] Falha em lockdownd_enter_recovery (err=" + std::to_string(err) + ").");
    return static_cast<jint>(err);
}

// -------- 7. Captura ao Vivo de Syslog do iOS (syslog_relay) -----------------

void syslogCharCallback(char c, void* /*user_data*/) {
    if (c == '\0') return;
    if (c == '\n') {
        std::string line;
        std::string udid_copy;
        {
            std::lock_guard<std::mutex> lk(g_syslog_mutex);
            line.swap(g_syslog_line_buf);
            udid_copy = g_syslog_udid;
        }
        if (!line.empty()) {
            if (line.back() == '\r') line.pop_back();
            emitNativeLog(5, "iOS-Syslog", "[" + udid_copy.substr(0, 8) + "] " + line);
        }
    } else {
        std::lock_guard<std::mutex> lk(g_syslog_mutex);
        if (g_syslog_line_buf.size() < 600) {
            g_syslog_line_buf.push_back(c);
        }
    }
}

void stopSyslogInternal() {
    std::lock_guard<std::mutex> lk(g_syslog_mutex);
    if (g_syslog_client) {
        syslog_relay_stop_capture(g_syslog_client);
        syslog_relay_client_free(g_syslog_client);
        g_syslog_client = nullptr;
    }
    if (g_syslog_dev) {
        idevice_free(g_syslog_dev);
        g_syslog_dev = nullptr;
    }
    g_syslog_line_buf.clear();
    g_syslog_udid.clear();
}

// -------- 8. Fluxo Oficial de Ativação Apple (libideviceactivation) ----------

jint activateDeviceImpl(const std::string& udid) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) {
        emitNativeLog(1, "activation", "[" + udid + "] Sessão USB não encontrada no pool.");
        return ACT_ERR_NOT_REGISTERED;
    }

    std::lock_guard<std::mutex> device_lock(*session->op_mutex);
    if (!session->active.load(std::memory_order_acquire)) {
        return ACT_ERR_NOT_REGISTERED;
    }

    emitNativeLog(4, "activation", "[" + udid + "] Iniciando fluxo de ativação oficial (albert.apple.com)...");

    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "activation")) {
        emitNativeLog(1, "activation", "[" + udid + "] Dispositivo inacessível via usbmux.");
        return ACT_ERR_DEVICE_NOT_FOUND;
    }

    UniqueLockdown lockdown;
    bool paired = false;
    if (connectLockdown(device.get(), lockdown, paired, udid) != LOCKDOWN_E_SUCCESS || !lockdown) {
        emitNativeLog(1, "activation", "[" + udid + "] Falha no handshake lockdownd.");
        return ACT_ERR_LOCKDOWN_FAILED;
    }

    const std::string ios_ver = getLockdownString(lockdown.get(), nullptr, "ProductVersion");
    const uint32_t packed_ver = parseIosVersionPacked(ios_ver);
    const std::string act_state = getLockdownString(lockdown.get(), nullptr, "ActivationState");

    emitNativeLog(4, "activation",
                  "[" + udid + "] lockdownd OK | iOS " + ios_ver + " | ActivationState=" + act_state);

    if (!act_state.empty() && act_state != "Unactivated") {
        emitNativeLog(3, "activation", "[" + udid + "] Dispositivo já ativado (" + act_state + ").");
        return ACT_ALREADY_ACTIVATED;
    }

    bool use_mobileactivation = false;
    bool session_mode = false;
    UniqueMobileAct ma;
    {
        lockdownd_service_descriptor_t svc_raw = nullptr;
        if (lockdownd_start_service(lockdown.get(), MOBILEACTIVATION_SERVICE_NAME, &svc_raw) == LOCKDOWN_E_SUCCESS && svc_raw) {
            UniqueServiceDesc svc(svc_raw);
            mobileactivation_client_t ma_raw = nullptr;
            if (mobileactivation_client_new(device.get(), svc.get(), &ma_raw) != MOBILEACTIVATION_E_SUCCESS || !ma_raw) {
                emitNativeLog(1, "activation", "[" + udid + "] Falha ao conectar em mobileactivationd.");
                return ACT_ERR_MOBILEACTIVATION;
            }
            ma.reset(ma_raw);
            use_mobileactivation = true;
        }
    }

    UniqueActReq request;

    if (use_mobileactivation) {
        plist_t ainfo_raw = nullptr;
        if (packed_ver >= 0x0A0000 ||
            mobileactivation_create_activation_info(ma.get(), &ainfo_raw) != MOBILEACTIVATION_E_SUCCESS) {
            session_mode = true;
        }
        ma.reset();

        if (session_mode) {
            emitNativeLog(4, "activation", "[" + udid + "] Fase 1/3: Coletando SessionInfo para drmHandshake...");
            mobileactivation_client_t ma_raw = nullptr;
            if (mobileactivation_client_start_service(device.get(), &ma_raw, kLockdownLabel) != MOBILEACTIVATION_E_SUCCESS || !ma_raw) {
                emitNativeLog(1, "activation", "[" + udid + "] Erro ao abrir mobileactivationd (Fase 1).");
                return ACT_ERR_MOBILEACTIVATION;
            }
            ma.reset(ma_raw);

            plist_t blob_raw = nullptr;
            if (mobileactivation_create_activation_session_info(ma.get(), &blob_raw) != MOBILEACTIVATION_E_SUCCESS || !blob_raw) {
                emitNativeLog(1, "activation", "[" + udid + "] Falha em create_activation_session_info.");
                return ACT_ERR_DRM_HANDSHAKE;
            }
            UniquePlist blob(blob_raw);
            ma.reset();

            idevice_activation_request_t hs_req_raw = nullptr;
            if (idevice_activation_drm_handshake_request_new(
                    IDEVICE_ACTIVATION_CLIENT_MOBILE_ACTIVATION, &hs_req_raw) != IDEVICE_ACTIVATION_E_SUCCESS || !hs_req_raw) {
                return ACT_ERR_DRM_HANDSHAKE;
            }
            UniqueActReq hs_req(hs_req_raw);
            idevice_activation_request_set_fields(hs_req.get(), blob.get());

            emitNativeLog(4, "albert.apple.com", "[" + udid + "] POST /deviceservices/drmHandshake ...");
            idevice_activation_response_t hs_resp_raw = nullptr;
            idevice_activation_error_t aerr = idevice_activation_send_request(hs_req.get(), &hs_resp_raw);
            if (aerr != IDEVICE_ACTIVATION_E_SUCCESS || !hs_resp_raw) {
                emitNativeLog(1, "albert.apple.com",
                              "[" + udid + "] Falha HTTP/TLS no drmHandshake (err=" + std::to_string(aerr) + ").");
                return ACT_ERR_NETWORK_OR_TLS;
            }
            UniqueActResp hs_resp(hs_resp_raw);

            plist_t hs_fields_raw = nullptr;
            idevice_activation_response_get_fields(hs_resp.get(), &hs_fields_raw);
            UniquePlist hs_fields(hs_fields_raw);
            hs_resp.reset();

            emitNativeLog(4, "activation", "[" + udid + "] Fase 2/3: Gerando ActivationInfo assinado com sessão...");
            ma_raw = nullptr;
            if (mobileactivation_client_start_service(device.get(), &ma_raw, kLockdownLabel) != MOBILEACTIVATION_E_SUCCESS || !ma_raw) {
                return ACT_ERR_MOBILEACTIVATION;
            }
            ma.reset(ma_raw);

            if (mobileactivation_create_activation_info_with_session(ma.get(), hs_fields.get(), &ainfo_raw) != MOBILEACTIVATION_E_SUCCESS ||
                !ainfo_raw || plist_get_node_type(ainfo_raw) != PLIST_DICT) {
                if (ainfo_raw) plist_free(ainfo_raw);
                emitNativeLog(1, "activation", "[" + udid + "] Falha em create_activation_info_with_session.");
                return ACT_ERR_MOBILEACTIVATION;
            }
            ma.reset();
        } else if (!ainfo_raw || plist_get_node_type(ainfo_raw) != PLIST_DICT) {
            if (ainfo_raw) plist_free(ainfo_raw);
            return ACT_ERR_MOBILEACTIVATION;
        }

        idevice_activation_request_t act_req_raw = nullptr;
        if (idevice_activation_request_new(
                IDEVICE_ACTIVATION_CLIENT_MOBILE_ACTIVATION, &act_req_raw) != IDEVICE_ACTIVATION_E_SUCCESS || !act_req_raw) {
            plist_free(ainfo_raw);
            return ACT_ERR_MOBILEACTIVATION;
        }
        request.reset(act_req_raw);

        plist_t request_fields = plist_new_dict();
        plist_dict_set_item(request_fields, "activation-info", ainfo_raw);
        idevice_activation_request_set_fields(request.get(), request_fields);
        plist_free(request_fields);
    } else {
        idevice_activation_request_t act_req_raw = nullptr;
        if (idevice_activation_request_new_from_lockdownd(
                IDEVICE_ACTIVATION_CLIENT_MOBILE_ACTIVATION, lockdown.get(), &act_req_raw) != IDEVICE_ACTIVATION_E_SUCCESS || !act_req_raw) {
            return ACT_ERR_LOCKDOWN_FAILED;
        }
        request.reset(act_req_raw);
    }

    lockdown.reset();

    constexpr int kMaxServerSteps = 5;
    for (int step = 1; step <= kMaxServerSteps; ++step) {
        const char* target_url = nullptr;
        idevice_activation_request_get_url(request.get(), &target_url);
        emitNativeLog(4, "albert.apple.com",
                      "[" + udid + "] Fase 3/3 (step " + std::to_string(step) + "): POST " +
                      std::string(target_url ? target_url : "https://albert.apple.com/deviceservices/deviceActivation"));

        idevice_activation_response_t resp_raw = nullptr;
        idevice_activation_error_t aerr = idevice_activation_send_request(request.get(), &resp_raw);
        if (aerr != IDEVICE_ACTIVATION_E_SUCCESS || !resp_raw) {
            emitNativeLog(1, "albert.apple.com",
                          "[" + udid + "] Erro de rede/TLS ou parsing na resposta da Apple (err=" + std::to_string(aerr) + ").");
            return ACT_ERR_NETWORK_OR_TLS;
        }
        UniqueActResp response(resp_raw);

        const char* title = nullptr;
        const char* desc = nullptr;
        idevice_activation_response_get_title(response.get(), &title);
        idevice_activation_response_get_description(response.get(), &desc);
        const std::string title_str = title ? title : "";
        const std::string desc_str  = desc ? desc : "";

        if (!title_str.empty() || !desc_str.empty()) {
            emitNativeLog(4, "albert.apple.com",
                          "[" + udid + "] Resposta Apple: " + title_str +
                          (desc_str.empty() ? "" : " — " + desc_str));
        }

        if (idevice_activation_response_is_authentication_required(response.get())) {
            emitNativeLog(2, "albert.apple.com",
                          "[" + udid + "] BLOQUEADO: Autenticação Apple ID (iCloud Activation Lock) ou MDM exigida.");
            return ACT_ERR_ACTIVATION_LOCKED;
        }

        if (idevice_activation_response_has_errors(response.get())) {
            const std::string combined = title_str + " " + desc_str;
            if (containsCaseInsensitive(combined, "sim") || containsCaseInsensitive(combined, "carrier")) {
                emitNativeLog(2, "albert.apple.com", "[" + udid + "] Erro SIM/Operadora: " + combined);
                return ACT_ERR_SIM_REQUIRED;
            }
            if (containsCaseInsensitive(combined, "activation lock") ||
                containsCaseInsensitive(combined, "apple id") ||
                containsCaseInsensitive(combined, "icloud")) {
                return ACT_ERR_ACTIVATION_LOCKED;
            }
            emitNativeLog(1, "albert.apple.com", "[" + udid + "] Servidor rejeitou ativação: " + combined);
            return ACT_ERR_SERVER_REJECTED;
        }

        plist_t record_raw = nullptr;
        idevice_activation_response_get_activation_record(response.get(), &record_raw);
        if (record_raw) {
            UniquePlist record(record_raw);
            emitNativeLog(3, "albert.apple.com",
                          "[" + udid + "] ActivationRecord oficial recebido! Aplicando no iPhone...");

            if (connectLockdown(device.get(), lockdown, paired, udid) != LOCKDOWN_E_SUCCESS || !lockdown) {
                return ACT_ERR_LOCKDOWN_FAILED;
            }

            if (use_mobileactivation) {
                lockdownd_service_descriptor_t svc_raw = nullptr;
                if (lockdownd_start_service(lockdown.get(), MOBILEACTIVATION_SERVICE_NAME, &svc_raw) != LOCKDOWN_E_SUCCESS || !svc_raw) {
                    return ACT_ERR_MOBILEACTIVATION;
                }
                UniqueServiceDesc svc(svc_raw);
                mobileactivation_client_t ma_raw = nullptr;
                if (mobileactivation_client_new(device.get(), svc.get(), &ma_raw) != MOBILEACTIVATION_E_SUCCESS || !ma_raw) {
                    return ACT_ERR_MOBILEACTIVATION;
                }
                ma.reset(ma_raw);

                mobileactivation_error_t ma_res;
                if (session_mode) {
                    plist_t headers_raw = nullptr;
                    idevice_activation_response_get_headers(response.get(), &headers_raw);
                    UniquePlist headers(headers_raw);
                    ma_res = mobileactivation_activate_with_session(ma.get(), record.get(), headers.get());
                } else {
                    ma_res = mobileactivation_activate(ma.get(), record.get());
                }
                if (ma_res != MOBILEACTIVATION_E_SUCCESS) {
                    emitNativeLog(1, "activation",
                                  "[" + udid + "] mobileactivation_activate falhou (err=" + std::to_string(ma_res) + ").");
                    return ACT_ERR_APPLY_RECORD_FAILED;
                }
            } else {
                if (lockdownd_activate(lockdown.get(), record.get()) != LOCKDOWN_E_SUCCESS) {
                    const std::string check_state = getLockdownString(lockdown.get(), nullptr, "ActivationState");
                    if (check_state.empty() || check_state == "Unactivated") {
                        return ACT_ERR_APPLY_RECORD_FAILED;
                    }
                }
            }

            lockdownd_set_value(lockdown.get(), nullptr, "ActivationStateAcknowledged", plist_new_bool(1));
            emitNativeLog(3, "activation", "[" + udid + "] ATIVAÇÃO CONCLUÍDA COM SUCESSO (ActivationStateAcknowledged=true).");
            return ACT_OK;
        }

        if (idevice_activation_response_is_activation_acknowledged(response.get())) {
            emitNativeLog(3, "albert.apple.com", "[" + udid + "] Servidor confirmou dispositivo já ativado.");
            return ACT_ALREADY_ACTIVATED;
        }

        plist_t fields_raw = nullptr;
        idevice_activation_response_get_fields(response.get(), &fields_raw);
        UniquePlist fields(fields_raw);
        if (!fields || plist_dict_get_size(fields.get()) == 0) {
            return ACT_ERR_SERVER_REJECTED;
        }

        plist_dict_iter iter = nullptr;
        plist_dict_new_iter(fields.get(), &iter);
        bool requires_user_input = false;
        if (iter) {
            char* key = nullptr;
            do {
                key = nullptr;
                plist_dict_next_item(fields.get(), iter, &key, nullptr);
                if (key) {
                    if (idevice_activation_response_field_requires_input(response.get(), key)) {
                        requires_user_input = true;
                    }
                    free(key);
                }
            } while (key && !requires_user_input);
            free(iter);
        }

        if (requires_user_input) {
            emitNativeLog(2, "albert.apple.com",
                          "[" + udid + "] Fluxo exige credenciais interativas (Activation Lock iCloud ou MDM).");
            return ACT_ERR_ACTIVATION_LOCKED;
        }

        idevice_activation_request_t next_req_raw = nullptr;
        if (idevice_activation_request_new(
                IDEVICE_ACTIVATION_CLIENT_MOBILE_ACTIVATION, &next_req_raw) != IDEVICE_ACTIVATION_E_SUCCESS || !next_req_raw) {
            return ACT_ERR_SERVER_REJECTED;
        }
        request.reset(next_req_raw);
        idevice_activation_request_set_fields_from_response(request.get(), response.get());
    }

    return ACT_ERR_SERVER_REJECTED;
}

template <typename Fn>
std::string runStringWithTimeout(Fn&& fn, int timeout_sec, const std::string& timeout_json) {
    std::promise<std::string> promise;
    auto future = promise.get_future();
    std::thread worker([f = std::forward<Fn>(fn), p = std::move(promise)]() mutable {
        p.set_value(f());
    });
    if (future.wait_for(std::chrono::seconds(timeout_sec)) == std::future_status::ready) {
        worker.join();
        return future.get();
    }
    worker.detach();
    return timeout_json;
}

template <typename Fn>
jint runIntWithTimeout(Fn&& fn, int timeout_sec, jint timeout_code) {
    std::promise<jint> promise;
    auto future = promise.get_future();
    std::thread worker([f = std::forward<Fn>(fn), p = std::move(promise)]() mutable {
        p.set_value(f());
    });
    if (future.wait_for(std::chrono::seconds(timeout_sec)) == std::future_status::ready) {
        worker.join();
        return future.get();
    }
    worker.detach();
    return timeout_code;
}

} // namespace

// =========================== Ciclo de Vida JNI ===============================

extern "C" JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void* /*reserved*/) {
    g_jvm = vm;
    JNIEnv* env = nullptr;
    if (vm->GetEnv(reinterpret_cast<void**>(&env), JNI_VERSION_1_6) != JNI_OK || !env) {
        return JNI_ERR;
    }

    jclass local_cls = env->FindClass("com/applebatch/activator/nativebridge/AppleNativeBridge");
    if (local_cls && !env->ExceptionCheck()) {
        g_bridge_class = reinterpret_cast<jclass>(env->NewGlobalRef(local_cls));
        g_on_native_log_mid = env->GetStaticMethodID(
            g_bridge_class, "onNativeLog", "(ILjava/lang/String;Ljava/lang/String;)V");
        if (env->ExceptionCheck()) {
            env->ExceptionClear();
            g_on_native_log_mid = nullptr;
        }
        env->DeleteLocalRef(local_cls);
    } else if (env->ExceptionCheck()) {
        env->ExceptionClear();
    }

    return JNI_VERSION_1_6;
}

extern "C" JNIEXPORT void JNICALL JNI_OnUnload(JavaVM* vm, void* /*reserved*/) {
    stopSyslogInternal();
    usbmuxd_android_stop();
    g_sessions.clearAll();
    g_initialized.store(false);

    JNIEnv* env = nullptr;
    if (vm && vm->GetEnv(reinterpret_cast<void**>(&env), JNI_VERSION_1_6) == JNI_OK && env) {
        std::lock_guard<std::mutex> lock(g_jni_log_mutex);
        if (g_bridge_class) {
            env->DeleteGlobalRef(g_bridge_class);
            g_bridge_class = nullptr;
            g_on_native_log_mid = nullptr;
        }
    }
    g_jvm = nullptr;
}

// ======================= Funções Exportadas para Kotlin ======================

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeInitialize(
    JNIEnv* env, jclass /*clazz*/,
    jstring jSocketPath, jstring jLockdownDir, jstring jCaBundlePath)
{
    std::call_once(g_curl_init_once, []() {
        curl_global_init(CURL_GLOBAL_DEFAULT);
    });

    if (g_initialized.load(std::memory_order_acquire)) {
        return 0;
    }

    const std::string socket_path  = jstringToStd(env, jSocketPath);
    const std::string lockdown_dir = jstringToStd(env, jLockdownDir);
    const std::string ca_bundle    = jstringToStd(env, jCaBundlePath);

    if (!ca_bundle.empty()) {
        setenv("CURL_CA_BUNDLE", ca_bundle.c_str(), 1);
        setenv("SSL_CERT_FILE", ca_bundle.c_str(), 1);
    }
    setenv("SSL_CERT_DIR", "/system/etc/security/cacerts", 1);

    libusbmuxd_set_use_inotify(0);

    int rc = usbmuxd_android_start(socket_path.c_str(), lockdown_dir.c_str(), usbmuxdLogBridge);
    if (rc != 0) {
        emitNativeLog(1, kLogTag, "Falha ao iniciar usbmuxd embarcado (rc=" + std::to_string(rc) + ").");
        return static_cast<jint>(rc);
    }

    g_initialized.store(true, std::memory_order_release);
    emitNativeLog(3, kLogTag, "3uTools ARM64 Engine pronto | usbmuxd embarcado online.");
    return 0;
}

extern "C" JNIEXPORT void JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeShutdown(
    JNIEnv* /*env*/, jclass /*clazz*/)
{
    if (!g_initialized.exchange(false)) return;
    stopSyslogInternal();
    g_sessions.clearAll();
    usbmuxd_android_stop();
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeRegisterUsbDevice(
    JNIEnv* env, jclass /*clazz*/, jint fd, jint busNum, jint devAddr)
{
    if (!g_initialized.load(std::memory_order_acquire)) {
        return env->NewStringUTF("");
    }

    char udid_buf[128] = {0};
    int rc = usbmuxd_android_register_fd(
        static_cast<int>(fd), static_cast<int>(busNum), static_cast<int>(devAddr),
        udid_buf, sizeof(udid_buf));

    if (rc != 0 || udid_buf[0] == '\0') {
        emitNativeLog(1, kLogTag, "Falha ao injetar FD=" + std::to_string(fd) + " no usbmuxd (rc=" + std::to_string(rc) + ")");
        return env->NewStringUTF("");
    }

    std::string udid(udid_buf);
    // Garantia adicional: normaliza UDID Apple moderno (24 hex chars -> XXXXXXXX-XXXXXXXXXXXXXXXX)
    if (udid.size() == 24 && udid.find('-') == std::string::npos) {
        udid = udid.substr(0, 8) + "-" + udid.substr(8);
    }

    auto stripHyphens = [](const std::string& s) {
        std::string out;
        out.reserve(s.size());
        for (char c : s) {
            if (c != '-') out.push_back(static_cast<char>(std::toupper(static_cast<unsigned char>(c))));
        }
        return out;
    };
    const std::string target_plain = stripHyphens(udid);

    bool mux_ready = false;
    int last_list_rc = 0;
    for (int attempt = 0; attempt < 30; ++attempt) {
        idevice_t probe = nullptr;
        if (idevice_new_with_options(&probe, udid.c_str(), IDEVICE_LOOKUP_USBMUX) == IDEVICE_E_SUCCESS && probe) {
            idevice_free(probe);
            mux_ready = true;
            emitNativeLog(3, kLogTag, "Sessão usbmux pronta para UDID=" + udid + " (" + std::to_string(attempt * 100) + "ms)");
            break;
        }

        // Verifica lista real do libusbmuxd (resolve qualquer variação de formato/case do UDID)
        usbmuxd_device_info_t* dev_list = nullptr;
        last_list_rc = usbmuxd_get_device_list(&dev_list);
        if (last_list_rc > 0 && dev_list) {
            for (int i = 0; dev_list[i].handle > 0; ++i) {
                if (dev_list[i].conn_type == CONNECTION_TYPE_USB &&
                    stripHyphens(dev_list[i].udid) == target_plain) {
                    udid = dev_list[i].udid;
                    mux_ready = true;
                    emitNativeLog(3, kLogTag, "Sessão usbmux resolvida via ListDevices | UDID=" + udid);
                    break;
                }
            }
            usbmuxd_device_list_free(&dev_list);
            if (mux_ready) break;
        } else if (dev_list) {
            usbmuxd_device_list_free(&dev_list);
        }

        std::this_thread::sleep_for(std::chrono::milliseconds(100));
    }

    if (!mux_ready) {
        emitNativeLog(2, kLogTag,
                      "Aviso: probe usbmux expirou para UDID=" + udid +
                      " (usbmuxd_get_device_list rc=" + std::to_string(last_list_rc) + ")");
    }

    g_sessions.registerSession(udid, static_cast<int>(fd), static_cast<int>(busNum), static_cast<int>(devAddr));
    emitNativeLog(3, kLogTag, "iPhone registrado | UDID=" + udid + " | FD=" + std::to_string(fd));
    return env->NewStringUTF(udid.c_str());
}

extern "C" JNIEXPORT void JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeUnregisterUsbDevice(
    JNIEnv* /*env*/, jclass /*clazz*/, jint fd)
{
    auto removed = g_sessions.removeByFd(static_cast<int>(fd));
    if (removed) {
        std::lock_guard<std::mutex> lk(g_syslog_mutex);
        if (g_syslog_udid == removed->udid) {
            if (g_syslog_client) {
                syslog_relay_stop_capture(g_syslog_client);
                syslog_relay_client_free(g_syslog_client);
                g_syslog_client = nullptr;
            }
            if (g_syslog_dev) {
                idevice_free(g_syslog_dev);
                g_syslog_dev = nullptr;
            }
            g_syslog_udid.clear();
        }
    }
    usbmuxd_android_unregister_fd(static_cast<int>(fd));
    emitNativeLog(4, kLogTag, "Dispositivo removido | FD=" + std::to_string(fd));
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeGetDeviceInfo(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return env->NewStringUTF("{\"error\":\"UDID vazio\"}");
    std::string out = runStringWithTimeout(
        [udid]() { return queryDeviceInfoImpl(udid); },
        15, "{\"error\":\"Timeout de leitura lockdownd (15s)\"}");
    return env->NewStringUTF(out.c_str());
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeGetFullDeviceDetails(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return env->NewStringUTF("{\"error\":\"UDID vazio\"}");
    std::string out = runStringWithTimeout(
        [udid]() { return queryFullDeviceDetailsImpl(udid); },
        15, "{\"error\":\"Timeout lendo detalhes lockdownd\"}");
    return env->NewStringUTF(out.c_str());
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeGetBatteryDetails(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return env->NewStringUTF("{\"error\":\"UDID vazio\"}");
    std::string out = runStringWithTimeout(
        [udid]() { return queryBatteryDetailsImpl(udid); },
        20, "{\"error\":\"Timeout consultando AppleSmartBattery (20s)\"}");
    return env->NewStringUTF(out.c_str());
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeActivateDevice(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return ACT_ERR_NOT_REGISTERED;
    return runIntWithTimeout([udid]() { return activateDeviceImpl(udid); }, 90, ACT_ERR_TIMEOUT);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeDeactivateDevice(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return -1;
    return runIntWithTimeout([udid]() { return deactivateDeviceImpl(udid); }, 20, -11);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativePairDevice(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return -1;
    return runIntWithTimeout([udid]() { return pairDeviceImpl(udid); }, 30, -11);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeRestartDevice(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return -1;
    return runIntWithTimeout([udid]() { return powerActionImpl(udid, false); }, 15, -11);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeShutdownDevice(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return -1;
    return runIntWithTimeout([udid]() { return powerActionImpl(udid, true); }, 15, -11);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeEnterRecovery(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return -1;
    return runIntWithTimeout([udid]() { return enterRecoveryImpl(udid); }, 15, -11);
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeListInstalledApps(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return env->NewStringUTF("{\"error\":\"UDID vazio\"}");
    std::string out = runStringWithTimeout(
        [udid]() { return listInstalledAppsImpl(udid); },
        30, "{\"error\":\"Timeout listando aplicativos (30s)\"}");
    return env->NewStringUTF(out.c_str());
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeUninstallApp(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid, jstring jBundleId)
{
    const std::string udid = jstringToStd(env, jUdid);
    const std::string bundle = jstringToStd(env, jBundleId);
    if (udid.empty() || bundle.empty()) return -1;
    return runIntWithTimeout([udid, bundle]() { return uninstallAppImpl(udid, bundle); }, 30, -11);
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeListAfcDirectory(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid, jstring jPath)
{
    const std::string udid = jstringToStd(env, jUdid);
    const std::string path = jstringToStd(env, jPath);
    if (udid.empty()) return env->NewStringUTF("{\"error\":\"UDID vazio\"}");
    std::string out = runStringWithTimeout(
        [udid, path]() { return listAfcDirectoryImpl(udid, path); },
        20, "{\"error\":\"Timeout lendo diretório AFC (20s)\"}");
    return env->NewStringUTF(out.c_str());
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeStartSyslog(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return -1;

    stopSyslogInternal();

    idevice_t raw_dev = nullptr;
    if (idevice_new_with_options(&raw_dev, udid.c_str(), IDEVICE_LOOKUP_USBMUX) != IDEVICE_E_SUCCESS || !raw_dev) {
        return -2;
    }

    syslog_relay_client_t raw_syslog = nullptr;
    if (syslog_relay_client_start_service(raw_dev, &raw_syslog, kLockdownLabel) != SYSLOG_RELAY_E_SUCCESS || !raw_syslog) {
        idevice_free(raw_dev);
        emitNativeLog(2, "iOS-Syslog", "[" + udid + "] Falha ao iniciar syslog_relay (verifique pareamento).");
        return -3;
    }

    {
        std::lock_guard<std::mutex> lk(g_syslog_mutex);
        g_syslog_dev = raw_dev;
        g_syslog_client = raw_syslog;
        g_syslog_udid = udid;
        g_syslog_line_buf.clear();
    }

    if (syslog_relay_start_capture(raw_syslog, syslogCharCallback, nullptr) != SYSLOG_RELAY_E_SUCCESS) {
        stopSyslogInternal();
        return -4;
    }

    emitNativeLog(3, "iOS-Syslog", "[" + udid + "] Captura ao vivo de syslog iOS iniciada.");
    return 0;
}

extern "C" JNIEXPORT void JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeStopSyslog(
    JNIEnv* /*env*/, jclass /*clazz*/)
{
    stopSyslogInternal();
    emitNativeLog(4, "iOS-Syslog", "Captura de syslog iOS encerrada.");
}

// -------- 9. Skip Setup Assistant (PurpleBuddy + MCInstall CloudConfig) ------

namespace {

jint skipSetupAssistantImpl(const std::string& udid, const std::string& language_code, bool restart_after) {
    auto session = g_sessions.findByUdid(udid);
    if (!session) return -1;
    std::lock_guard<std::mutex> device_lock(*session->op_mutex);

    UniqueIdevice device;
    if (!openIdeviceWithDiag(udid, device, "setup")) {
        return -2;
    }

    UniqueLockdown lockdown;
    bool paired = false;
    if (connectLockdown(device.get(), lockdown, paired, udid) != LOCKDOWN_E_SUCCESS || !lockdown) {
        emitNativeLog(1, "setup", "[" + udid + "] Falha no handshake lockdownd para pular Setup.");
        return -3;
    }

    emitNativeLog(4, "setup", "[" + udid + "] Aplicando flags de Skip Setup Assistant (PurpleBuddy / Lockdown)...");

    int lockdown_ok = 0;
    if (lockdownd_set_value(lockdown.get(), nullptr, "ActivationStateAcknowledged", plist_new_bool(1)) == LOCKDOWN_E_SUCCESS) {
        lockdown_ok++;
    }
    if (lockdownd_set_value(lockdown.get(), "com.apple.purplebuddy", "SetupDone", plist_new_bool(1)) == LOCKDOWN_E_SUCCESS) {
        lockdown_ok++;
    }
    if (lockdownd_set_value(lockdown.get(), "com.apple.purplebuddy", "SetupFinishedAllSteps", plist_new_bool(1)) == LOCKDOWN_E_SUCCESS) {
        lockdown_ok++;
    }
    lockdownd_set_value(lockdown.get(), "com.apple.purplebuddy", "ForceNoBuddy", plist_new_bool(1));
    lockdownd_set_value(lockdown.get(), "com.apple.purplebuddy", "SetupState", plist_new_string("SetupFinished"));
    lockdownd_set_value(lockdown.get(), "com.apple.PurpleBuddy", "SetupDone", plist_new_bool(1));
    lockdownd_set_value(lockdown.get(), "com.apple.PurpleBuddy", "SetupFinishedAllSteps", plist_new_bool(1));
    lockdownd_set_value(lockdown.get(), "com.apple.mobile.iTunes", "InitialSyncComplete", plist_new_bool(1));

    if (!language_code.empty()) {
        std::string locale = language_code;
        for (char& ch : locale) {
            if (ch == '-') ch = '_';
        }
        lockdownd_set_value(lockdown.get(), "com.apple.international", "Language", plist_new_string(language_code.c_str()));
        lockdownd_set_value(lockdown.get(), "com.apple.international", "Locale", plist_new_string(locale.c_str()));
    }

    // Tentativa oficial via com.apple.mobile.MCInstall (SetCloudConfiguration -> SkipSetup)
    bool mc_ok = false;
    lockdownd_service_descriptor_t mc_svc_raw = nullptr;
    if (lockdownd_start_service(lockdown.get(), "com.apple.mobile.MCInstall", &mc_svc_raw) == LOCKDOWN_E_SUCCESS && mc_svc_raw) {
        UniqueServiceDesc mc_svc(mc_svc_raw);
        property_list_service_client_t pls_raw = nullptr;
        if (property_list_service_client_new(device.get(), mc_svc.get(), &pls_raw) == PROPERTY_LIST_SERVICE_E_SUCCESS && pls_raw) {
            plist_t req = plist_new_dict();
            plist_dict_set_item(req, "RequestType", plist_new_string("SetCloudConfiguration"));

            plist_t cfg = plist_new_dict();
            plist_dict_set_item(cfg, "IsSupervised", plist_new_bool(0));
            plist_dict_set_item(cfg, "AllowPairing", plist_new_bool(1));
            plist_dict_set_item(cfg, "CloudConfigurationUIComplete", plist_new_bool(1));
            plist_dict_set_item(cfg, "ConfigurationWasApplied", plist_new_bool(1));

            static const char* kSkipPanes[] = {
                "WiFi", "Location", "Restore", "SIMSetup", "Android", "AppleID",
                "IntendedUser", "TOS", "Siri", "ScreenTime", "Diagnostics",
                "SoftwareUpdate", "Passcode", "Biometric", "Payment", "Zoom",
                "DisplayTone", "MessagingActivationUsingPhoneNumber",
                "HomeButtonSensitivity", "CloudStorage", "ScreenSaver",
                "TapToSetup", "Keyboard", "PreferredLanguage", "SpokenLanguage",
                "WatchMigration", "OnBoarding", "TVProviderSignIn", "TVHomeScreenSync",
                "Privacy", "TVRoom", "iMessageAndFaceTime", "AppStore", "Safety",
                "ActionButton", "TermsOfAddress", "AccessibilityAppearance",
                "Welcome", "Appearance", "RestoreCompleted", "UpdateCompleted"
            };
            plist_t skip_arr = plist_new_array();
            for (const char* pane : kSkipPanes) {
                plist_array_append_item(skip_arr, plist_new_string(pane));
            }
            plist_dict_set_item(cfg, "SkipSetup", skip_arr);
            plist_dict_set_item(req, "CloudConfiguration", cfg);

            if (property_list_service_send_xml_plist(pls_raw, req) == PROPERTY_LIST_SERVICE_E_SUCCESS) {
                plist_t resp_raw = nullptr;
                if (property_list_service_receive_plist_with_timeout(pls_raw, &resp_raw, 5000) == PROPERTY_LIST_SERVICE_E_SUCCESS && resp_raw) {
                    UniquePlist resp(resp_raw);
                    std::string status = getDictString(resp.get(), "Status");
                    if (status == "Acknowledged") {
                        mc_ok = true;
                        emitNativeLog(3, "setup", "[" + udid + "] MCInstall SetCloudConfiguration (SkipSetup) aceito pelo iOS!");
                    } else {
                        emitNativeLog(4, "setup", "[" + udid + "] MCInstall retornou Status=" + (status.empty() ? "N/A" : status) +
                                      " (flags PurpleBuddy/Lockdown já aplicadas).");
                    }
                }
            }
            plist_free(req);
            property_list_service_client_free(pls_raw);
        }
    }

    if (restart_after) {
        diagnostics_relay_client_t diag_raw = nullptr;
        if (diagnostics_relay_client_start_service(device.get(), &diag_raw, kLockdownLabel) == DIAGNOSTICS_RELAY_E_SUCCESS && diag_raw) {
            UniqueDiagRelay diag(diag_raw);
            diagnostics_relay_restart(diag.get(), DIAGNOSTICS_RELAY_ACTION_FLAG_WAIT_FOR_DISCONNECT);
            emitNativeLog(4, "setup", "[" + udid + "] Reinício solicitado para aplicar Skip Setup Assistant.");
        }
    }

    emitNativeLog(3, "setup",
                  "[" + udid + "] Skip Setup Assistant concluído (lockdown_keys=" + std::to_string(lockdown_ok) +
                  ", mcinstall=" + std::string(mc_ok ? "ok" : "skipped") + ").");
    return mc_ok ? 0 : (lockdown_ok > 0 ? 1 : -4);
}

// -------- 10. Smart Flash: Recovery/DFU USB Non-Root + libtatsu TSS ----------

std::string parseTokenValue(const std::string& serial, const std::string& key) {
    const std::string needle = key + ":";
    size_t pos = serial.find(needle);
    if (pos == std::string::npos) return "";
    pos += needle.size();
    size_t end = serial.find(' ', pos);
    std::string val = (end == std::string::npos) ? serial.substr(pos) : serial.substr(pos, end - pos);
    if (!val.empty() && val.front() == '[' && val.back() == ']') {
        val = val.substr(1, val.size() - 2);
    }
    return val;
}

std::string inspectRecoveryFdImpl(int android_fd) {
    if (android_fd < 0) return "{\"error\":\"FD USB inválido\"}";

    int owned_fd = dup(android_fd);
    if (owned_fd < 0) return "{\"error\":\"dup(fd) falhou\"}";

    libusb_context* ctx = nullptr;
    struct libusb_init_option opts[1];
    opts[0].option = LIBUSB_OPTION_NO_DEVICE_DISCOVERY;
    opts[0].value.ival = 0;

    if (libusb_init_context(&ctx, opts, 1) != LIBUSB_SUCCESS || !ctx) {
        close(owned_fd);
        return "{\"error\":\"Falha ao inicializar contexto libusb Recovery\"}";
    }

    libusb_device_handle* handle = nullptr;
    int rc = libusb_wrap_sys_device(ctx, static_cast<intptr_t>(owned_fd), &handle);
    if (rc != 0 || !handle) {
        libusb_exit(ctx);
        close(owned_fd);
        return "{\"error\":\"libusb_wrap_sys_device falhou: " + std::string(libusb_error_name(rc)) + "\"}";
    }

    libusb_device* dev = libusb_get_device(handle);
    struct libusb_device_descriptor desc{};
    rc = libusb_get_device_descriptor(dev, &desc);
    if (rc != 0) {
        libusb_close(handle);
        libusb_exit(ctx);
        close(owned_fd);
        return "{\"error\":\"Falha ao ler descritor USB Recovery/DFU\"}";
    }

    unsigned char serial_buf[256] = {0};
    int slen = libusb_get_string_descriptor_ascii(handle, desc.iSerialNumber, serial_buf, sizeof(serial_buf) - 1);
    std::string serial_str = (slen > 0) ? std::string(reinterpret_cast<char*>(serial_buf)) : "";

    libusb_close(handle);
    libusb_exit(ctx);
    close(owned_fd);

    std::string mode = "Unknown";
    if (desc.idProduct == 0x1281) mode = "Recovery";
    else if (desc.idProduct == 0x1227) mode = "DFU";
    else if (desc.idProduct == 0x1280) mode = "WTF";

    const std::string cpid = parseTokenValue(serial_str, "CPID");
    const std::string bdid = parseTokenValue(serial_str, "BDID");
    const std::string ecid_hex = parseTokenValue(serial_str, "ECID");
    const std::string srtg = parseTokenValue(serial_str, "SRTG");
    const std::string pwnd = parseTokenValue(serial_str, "PWND");

    uint64_t ecid_dec = 0;
    if (!ecid_hex.empty()) {
        ecid_dec = std::strtoull(ecid_hex.c_str(), nullptr, 16);
    }

    emitNativeLog(3, "flash",
                  "Dispositivo " + mode + " (PID=0x" + toHexUpper(desc.idProduct, 4) +
                  ") inspecionado | CPID=0x" + cpid + " BDID=0x" + bdid + " ECID=" + ecid_hex);

    std::ostringstream json;
    json << "{"
         << "\"mode\":\"" << escapeJson(mode) << "\","
         << "\"productId\":" << desc.idProduct << ","
         << "\"cpid\":\"" << (cpid.empty() ? "" : "0x" + cpid) << "\","
         << "\"bdid\":\"" << (bdid.empty() ? "" : "0x" + bdid) << "\","
         << "\"ecidHex\":\"" << escapeJson(ecid_hex) << "\","
         << "\"ecidDec\":\"" << (ecid_dec ? std::to_string(ecid_dec) : "") << "\","
         << "\"srtg\":\"" << escapeJson(srtg) << "\","
         << "\"pwnd\":\"" << escapeJson(pwnd) << "\","
         << "\"rawSerial\":\"" << escapeJson(serial_str) << "\""
         << "}";
    return json.str();
}

jint exitRecoveryFdImpl(int android_fd) {
    if (android_fd < 0) return -1;

    int owned_fd = dup(android_fd);
    if (owned_fd < 0) return -2;

    libusb_context* ctx = nullptr;
    struct libusb_init_option opts[1];
    opts[0].option = LIBUSB_OPTION_NO_DEVICE_DISCOVERY;
    opts[0].value.ival = 0;

    if (libusb_init_context(&ctx, opts, 1) != LIBUSB_SUCCESS || !ctx) {
        close(owned_fd);
        return -3;
    }

    libusb_device_handle* handle = nullptr;
    int rc = libusb_wrap_sys_device(ctx, static_cast<intptr_t>(owned_fd), &handle);
    if (rc != 0 || !handle) {
        libusb_exit(ctx);
        close(owned_fd);
        return -4;
    }

    struct libusb_device_descriptor desc{};
    if (libusb_get_device_descriptor(libusb_get_device(handle), &desc) != 0 ||
        desc.idVendor != 0x05AC || desc.idProduct != 0x1281) {
        libusb_close(handle);
        libusb_exit(ctx);
        close(owned_fd);
        emitNativeLog(2, "flash", "Exit Recovery requer aparelho em Modo Recovery (PID 0x1281).");
        return -5;
    }

    auto sendIbootCmd = [&](const char* cmd) -> int {
        const size_t len = std::strlen(cmd) + 1;
        return libusb_control_transfer(
            handle,
            0x40, /* LIBUSB_ENDPOINT_OUT | LIBUSB_REQUEST_TYPE_VENDOR | LIBUSB_RECIPIENT_DEVICE */
            0x00,
            0,
            0,
            reinterpret_cast<unsigned char*>(const_cast<char*>(cmd)),
            static_cast<uint16_t>(len),
            5000);
    };

    emitNativeLog(4, "flash", "Enviando comandos iBoot (setenv auto-boot true -> saveenv -> reboot)...");
    int r1 = sendIbootCmd("setenv auto-boot true");
    int r2 = sendIbootCmd("saveenv");
    int r3 = sendIbootCmd("reboot");

    libusb_close(handle);
    libusb_exit(ctx);
    close(owned_fd);

    if (r1 < 0 || r2 < 0 || r3 < 0) {
        emitNativeLog(1, "flash", "Falha ao enviar comando iBoot Exit Recovery (r=" +
                      std::to_string(r1) + "/" + std::to_string(r2) + "/" + std::to_string(r3) + ").");
        return -6;
    }

    emitNativeLog(3, "flash", "Sair do Modo Recovery enviado com sucesso! O iPhone está reiniciando em modo normal.");
    return 0;
}

uint64_t parseHexOrDecU64(const std::string& raw) {
    if (raw.empty()) return 0;
    int base = (raw.rfind("0x", 0) == 0 || raw.rfind("0X", 0) == 0) ? 16 : 10;
    if (base == 10) {
        for (char c : raw) {
            if ((c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
                base = 16;
                break;
            }
        }
    }
    return std::strtoull(raw.c_str(), nullptr, base);
}

std::string verifyIpswAndFetchTssImpl(
    const std::vector<char>& manifest_bytes,
    const std::string& ecid_dec_str,
    const std::string& chip_id_hex,
    const std::string& board_id_hex,
    const std::string& restore_behavior,
    const std::string& shsh_save_path)
{
    if (manifest_bytes.empty()) {
        return "{\"compatible\":false,\"signedByApple\":false,\"error\":\"BuildManifest.plist vazio\"}";
    }

    plist_t manifest_raw = nullptr;
    plist_format_t fmt = PLIST_FORMAT_NONE;
    if (plist_from_memory(manifest_bytes.data(), static_cast<uint32_t>(manifest_bytes.size()), &manifest_raw, &fmt) != PLIST_ERR_SUCCESS || !manifest_raw) {
        return "{\"compatible\":false,\"signedByApple\":false,\"error\":\"Falha ao interpretar BuildManifest.plist\"}";
    }
    UniquePlist manifest(manifest_raw);

    const std::string ios_ver = getDictString(manifest.get(), "ProductVersion");
    const std::string build_ver = getDictString(manifest.get(), "ProductBuildVersion");

    const uint64_t target_chip = parseHexOrDecU64(chip_id_hex);
    const uint64_t target_board = parseHexOrDecU64(board_id_hex);
    const uint64_t target_ecid = std::strtoull(ecid_dec_str.c_str(), nullptr, 10);

    plist_t identities = plist_dict_get_item(manifest.get(), "BuildIdentities");
    if (!identities || plist_get_node_type(identities) != PLIST_ARRAY) {
        return "{\"compatible\":false,\"signedByApple\":false,\"error\":\"BuildIdentities ausente no IPSW\"}";
    }

    plist_t matched_identity = nullptr;
    plist_t fallback_identity = nullptr;
    std::string matched_device_class;
    std::string matched_behavior;

    uint32_t id_count = plist_array_get_size(identities);
    for (uint32_t i = 0; i < id_count; ++i) {
        plist_t ident = plist_array_get_item(identities, i);
        if (!ident || plist_get_node_type(ident) != PLIST_DICT) continue;

        uint64_t chip = parseHexOrDecU64(getDictString(ident, "ApChipID"));
        uint64_t board = parseHexOrDecU64(getDictString(ident, "ApBoardID"));
        if (target_chip != 0 && chip != target_chip) continue;
        if (target_board != 0 && board != target_board) continue;

        plist_t info = plist_dict_get_item(ident, "Info");
        std::string behavior = info ? getDictString(info, "RestoreBehavior") : "";
        std::string dev_class = info ? getDictString(info, "DeviceClass") : "";

        if (!fallback_identity) {
            fallback_identity = ident;
            matched_device_class = dev_class;
            matched_behavior = behavior;
        }
        if (behavior == restore_behavior || (restore_behavior.empty() && behavior == "Erase")) {
            matched_identity = ident;
            matched_device_class = dev_class;
            matched_behavior = behavior;
            break;
        }
    }

    if (!matched_identity) matched_identity = fallback_identity;
    if (!matched_identity) {
        emitNativeLog(1, "flash", "IPSW incompatível: ChipID=" + chip_id_hex + " BoardId=" + board_id_hex +
                      " não encontrado no BuildManifest (" + ios_ver + " / " + build_ver + ").");
        return "{\"compatible\":false,\"signedByApple\":false,\"iosVersion\":\"" + escapeJson(ios_ver) +
               "\",\"buildVersion\":\"" + escapeJson(build_ver) +
               "\",\"error\":\"IPSW incompatível com o hardware conectado (ChipID/BoardId divergente)\"}";
    }

    emitNativeLog(4, "flash", "BuildManifest compatível: iOS " + ios_ver + " (" + build_ver +
                  ") | DeviceClass=" + matched_device_class + " | Behavior=" + matched_behavior +
                  ". Consultando Apple TSS (gs.apple.com)...");

    if (target_ecid == 0) {
        return "{\"compatible\":true,\"signedByApple\":false,\"iosVersion\":\"" + escapeJson(ios_ver) +
               "\",\"buildVersion\":\"" + escapeJson(build_ver) +
               "\",\"deviceClass\":\"" + escapeJson(matched_device_class) +
               "\",\"restoreBehavior\":\"" + escapeJson(matched_behavior) +
               "\",\"error\":\"ECID ausente — conecte o iPhone para validar assinatura TSS na Apple\"}";
    }

    UniquePlist params(plist_new_dict());
    if (tss_parameters_add_from_manifest(params.get(), matched_identity, true) != 0) {
        return "{\"compatible\":true,\"signedByApple\":false,\"iosVersion\":\"" + escapeJson(ios_ver) +
               "\",\"buildVersion\":\"" + escapeJson(build_ver) +
               "\",\"error\":\"Falha ao montar parâmetros TSS a partir do BuildManifest\"}";
    }

    plist_dict_set_item(params.get(), "ApECID", plist_new_uint(target_ecid));
    plist_dict_set_item(params.get(), "ApProductionMode", plist_new_bool(1));
    plist_dict_set_item(params.get(), "ApSecurityMode", plist_new_bool(1));
    plist_dict_set_item(params.get(), "ApSecurityDomain", plist_new_uint(1));

    unsigned char ap_nonce[32];
    unsigned char sep_nonce[20];
    std::random_device rd;
    for (auto& b : ap_nonce) b = static_cast<unsigned char>(rd() & 0xFF);
    for (auto& b : sep_nonce) b = static_cast<unsigned char>(rd() & 0xFF);
    plist_dict_set_item(params.get(), "ApNonce", plist_new_data(reinterpret_cast<const char*>(ap_nonce), sizeof(ap_nonce)));
    plist_dict_set_item(params.get(), "SepNonce", plist_new_data(reinterpret_cast<const char*>(sep_nonce), sizeof(sep_nonce)));

    UniquePlist req(tss_request_new(nullptr));
    if (!req) {
        return "{\"compatible\":true,\"signedByApple\":false,\"error\":\"tss_request_new falhou\"}";
    }
    tss_request_add_common_tags(req.get(), params.get(), nullptr);
    tss_request_add_ap_img4_tags(req.get(), params.get());
    tss_request_add_ap_tags(req.get(), params.get(), nullptr);

    plist_t resp_raw = tss_request_send(req.get(), nullptr);
    if (!resp_raw) {
        emitNativeLog(2, "flash", "Apple TSS (gs.apple.com) rejeitou ou não está assinando iOS " + ios_ver + " (" + build_ver + ").");
        return "{\"compatible\":true,\"signedByApple\":false,\"iosVersion\":\"" + escapeJson(ios_ver) +
               "\",\"buildVersion\":\"" + escapeJson(build_ver) +
               "\",\"deviceClass\":\"" + escapeJson(matched_device_class) +
               "\",\"restoreBehavior\":\"" + escapeJson(matched_behavior) +
               "\",\"error\":\"Apple TSS recusou assinatura (firmware não assinada ou sem internet)\"}";
    }
    UniquePlist resp(resp_raw);

    unsigned char* ticket = nullptr;
    unsigned int ticket_len = 0;
    bool signed_ok = (tss_response_get_ap_img4_ticket(resp.get(), &ticket, &ticket_len) == 0 && ticket && ticket_len > 0);
    if (ticket) free(ticket);

    std::string saved_file;
    if (signed_ok && !shsh_save_path.empty()) {
        char* xml = nullptr;
        uint32_t xml_len = 0;
        if (plist_to_xml(resp.get(), &xml, &xml_len) == PLIST_ERR_SUCCESS && xml && xml_len > 0) {
            std::ofstream ofs(shsh_save_path, std::ios::binary | std::ios::trunc);
            if (ofs) {
                ofs.write(xml, xml_len);
                saved_file = shsh_save_path;
            }
            free(xml);
        }
    }

    if (signed_ok) {
        emitNativeLog(3, "flash",
                      "TICKET SHSH2 ASSINADO PELA APPLE (gs.apple.com) | iOS " + ios_ver +
                      " (" + build_ver + ") | ApImg4Ticket=" + std::to_string(ticket_len) + " bytes!");
    } else {
        emitNativeLog(2, "flash", "Resposta TSS sem ApImg4Ticket válido para iOS " + ios_ver + ".");
    }

    std::ostringstream json;
    json << "{"
         << "\"compatible\":true,"
         << "\"signedByApple\":" << (signed_ok ? "true" : "false") << ","
         << "\"iosVersion\":\"" << escapeJson(ios_ver) << "\","
         << "\"buildVersion\":\"" << escapeJson(build_ver) << "\","
         << "\"deviceClass\":\"" << escapeJson(matched_device_class) << "\","
         << "\"restoreBehavior\":\"" << escapeJson(matched_behavior) << "\","
         << "\"ticketBytes\":" << ticket_len << ","
         << "\"savedShshPath\":\"" << escapeJson(saved_file) << "\""
         << "}";
    return json.str();
}

} // namespace

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeSkipSetupAssistant(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid, jstring jLang, jboolean jRestart)
{
    const std::string udid = jstringToStd(env, jUdid);
    const std::string lang = jstringToStd(env, jLang);
    if (udid.empty()) return -1;
    return runIntWithTimeout(
        [udid, lang, restart = (jRestart == JNI_TRUE)]() {
            return skipSetupAssistantImpl(udid, lang, restart);
        },
        20, -11);
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeInspectRecoveryDevice(
    JNIEnv* env, jclass /*clazz*/, jint fd)
{
    std::string out = runStringWithTimeout(
        [fd = static_cast<int>(fd)]() { return inspectRecoveryFdImpl(fd); },
        10, "{\"error\":\"Timeout inspecionando dispositivo Recovery/DFU\"}");
    return env->NewStringUTF(out.c_str());
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeExitRecoveryMode(
    JNIEnv* /*env*/, jclass /*clazz*/, jint fd)
{
    return runIntWithTimeout(
        [fd = static_cast<int>(fd)]() { return exitRecoveryFdImpl(fd); },
        10, -11);
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeVerifyIpswAndFetchTss(
    JNIEnv* env, jclass /*clazz*/,
    jbyteArray jManifest,
    jstring jEcidDec,
    jstring jChipIdHex,
    jstring jBoardIdHex,
    jstring jRestoreBehavior,
    jstring jShshSavePath)
{
    if (!jManifest) {
        return env->NewStringUTF("{\"compatible\":false,\"signedByApple\":false,\"error\":\"Manifest nulo\"}");
    }
    jsize len = env->GetArrayLength(jManifest);
    std::vector<char> bytes(static_cast<size_t>(len));
    if (len > 0) {
        env->GetByteArrayRegion(jManifest, 0, len, reinterpret_cast<jbyte*>(bytes.data()));
    }
    const std::string ecid = jstringToStd(env, jEcidDec);
    const std::string chip = jstringToStd(env, jChipIdHex);
    const std::string board = jstringToStd(env, jBoardIdHex);
    const std::string behavior = jstringToStd(env, jRestoreBehavior);
    const std::string save_path = jstringToStd(env, jShshSavePath);

    std::string out = runStringWithTimeout(
        [bytes = std::move(bytes), ecid, chip, board, behavior, save_path]() {
            return verifyIpswAndFetchTssImpl(bytes, ecid, chip, board, behavior, save_path);
        },
        30, "{\"compatible\":false,\"signedByApple\":false,\"error\":\"Timeout validando IPSW/TSS (30s)\"}");
    return env->NewStringUTF(out.c_str());
}

// ============================================================================
// Smart Flash Fase 2: libirecovery (Android FD) + libzip + Hardware ApNonce TSS
// ============================================================================

namespace {

std::string bytesToHexLower(const unsigned char* data, unsigned int len) {
    if (!data || len == 0) return "";
    static const char* kHex = "0123456789abcdef";
    std::string out;
    out.reserve(len * 2);
    for (unsigned int i = 0; i < len; ++i) {
        out.push_back(kHex[(data[i] >> 4) & 0x0F]);
        out.push_back(kHex[data[i] & 0x0F]);
    }
    return out;
}

std::string irecoveryInspectAndEnvImpl(int fd) {
    irecv_client_t client = nullptr;
    irecv_error_t err = irecv_open_with_android_fd(&client, fd);
    if (err != IRECV_E_SUCCESS || !client) {
        return std::string("{\"error\":\"irecv_open_with_android_fd falhou (err=") +
            std::to_string(static_cast<int>(err)) + ")\"}";
    }

    const struct irecv_device_info* devinfo = irecv_get_device_info(client);
    irecv_device_t device_meta = nullptr;
    irecv_devices_get_device_by_client(client, &device_meta);

    int mode = 0;
    irecv_get_mode(client, &mode);
    const char* mode_str = (mode == IRECV_K_DFU_MODE) ? "DFU"
        : (mode == IRECV_K_WTF_MODE) ? "WTF"
        : "Recovery";

    std::string product_type = (device_meta && device_meta->product_type) ? device_meta->product_type : "";
    std::string display_name = (device_meta && device_meta->display_name) ? device_meta->display_name : "";
    std::string hw_model = (device_meta && device_meta->hardware_model) ? device_meta->hardware_model : "";

    std::ostringstream ecid_hex, cpid_hex, bdid_hex;
    std::string ap_nonce_hex, sep_nonce_hex, srtg;
    if (devinfo) {
        ecid_hex << "0x" << std::uppercase << std::hex << devinfo->ecid;
        cpid_hex << "0x" << std::uppercase << std::hex << devinfo->cpid;
        bdid_hex << "0x" << std::uppercase << std::hex << devinfo->bdid;
        ap_nonce_hex = bytesToHexLower(devinfo->ap_nonce, devinfo->ap_nonce_size);
        sep_nonce_hex = bytesToHexLower(devinfo->sep_nonce, devinfo->sep_nonce_size);
        if (devinfo->srtg) srtg = devinfo->srtg;
    }

    char* auto_boot = nullptr;
    std::string auto_boot_val;
    if (mode != IRECV_K_DFU_MODE && irecv_getenv(client, "auto-boot", &auto_boot) == IRECV_E_SUCCESS && auto_boot) {
        auto_boot_val = auto_boot;
        free(auto_boot);
    }

    irecv_close(client);

    emitNativeLog(3, "iRecovery", "Dispositivo " + std::string(mode_str) + " identificado via libirecovery: " +
        display_name + " (" + product_type + ") ECID=" + ecid_hex.str() + " ApNonce=" +
        (ap_nonce_hex.empty() ? "N/D" : ap_nonce_hex.substr(0, std::min<size_t>(16, ap_nonce_hex.size())) + "..."));

    std::ostringstream js;
    js << "{"
       << "\"mode\":\"" << escapeJson(mode_str) << "\","
       << "\"productType\":\"" << escapeJson(product_type) << "\","
       << "\"displayName\":\"" << escapeJson(display_name) << "\","
       << "\"hardwareModel\":\"" << escapeJson(hw_model) << "\","
       << "\"ecidHex\":\"" << escapeJson(ecid_hex.str()) << "\","
       << "\"ecidDec\":\"" << (devinfo ? std::to_string(devinfo->ecid) : "") << "\","
       << "\"cpid\":\"" << escapeJson(cpid_hex.str()) << "\","
       << "\"bdid\":\"" << escapeJson(bdid_hex.str()) << "\","
       << "\"apNonceHex\":\"" << escapeJson(ap_nonce_hex) << "\","
       << "\"sepNonceHex\":\"" << escapeJson(sep_nonce_hex) << "\","
       << "\"srtg\":\"" << escapeJson(srtg) << "\","
       << "\"autoBoot\":\"" << escapeJson(auto_boot_val) << "\""
       << "}";
    return js.str();
}

std::string prepareFlashBundleImpl(
    int fd,
    const std::string& ipsw_path,
    const std::string& restore_behavior,
    const std::string& shsh_save_path)
{
    // 1. Abre dispositivo Recovery/DFU via libirecovery (Android FD) para obter ECID + ApNonce reais de hardware
    irecv_client_t client = nullptr;
    irecv_error_t ierr = irecv_open_with_android_fd(&client, fd);
    if (ierr != IRECV_E_SUCCESS || !client) {
        return "{\"readyToFlash\":false,\"error\":\"Conecte o iPhone em Modo Recovery ou DFU antes de preparar o bundle de flash.\"}";
    }

    const struct irecv_device_info* devinfo = irecv_get_device_info(client);
    irecv_device_t device_meta = nullptr;
    irecv_devices_get_device_by_client(client, &device_meta);
    if (!devinfo) {
        irecv_close(client);
        return "{\"readyToFlash\":false,\"error\":\"irecv_get_device_info retornou nulo.\"}";
    }

    uint64_t ecid_val = devinfo->ecid;
    uint32_t cpid_val = devinfo->cpid;
    uint32_t bdid_val = devinfo->bdid;
    std::vector<unsigned char> ap_nonce(devinfo->ap_nonce, devinfo->ap_nonce + devinfo->ap_nonce_size);
    std::vector<unsigned char> sep_nonce(devinfo->sep_nonce, devinfo->sep_nonce + devinfo->sep_nonce_size);
    std::string product_type = (device_meta && device_meta->product_type) ? device_meta->product_type : "";
    irecv_close(client);

    // 2. Abre o .ipsw diretamente em streaming via libzip (sem descompactar 7 GB no tablet)
    int zerr = 0;
    zip_t* za = zip_open(ipsw_path.c_str(), ZIP_RDONLY, &zerr);
    if (!za) {
        return "{\"readyToFlash\":false,\"error\":\"libzip falhou ao abrir o arquivo .ipsw selecionado (zip_err=" +
            std::to_string(zerr) + ").\"}";
    }

    struct zip_stat st;
    zip_stat_init(&st);
    if (zip_stat(za, "BuildManifest.plist", 0, &st) != 0 || st.size == 0) {
        zip_close(za);
        return "{\"readyToFlash\":false,\"error\":\"BuildManifest.plist ausente dentro do arquivo .ipsw.\"}";
    }

    std::vector<char> manifest_bytes(static_cast<size_t>(st.size));
    zip_file_t* zf = zip_fopen(za, "BuildManifest.plist", 0);
    if (!zf) {
        zip_close(za);
        return "{\"readyToFlash\":false,\"error\":\"Falha ao ler BuildManifest.plist via libzip.\"}";
    }
    zip_int64_t nread = zip_fread(zf, manifest_bytes.data(), st.size);
    zip_fclose(zf);
    if (nread <= 0) {
        zip_close(za);
        return "{\"readyToFlash\":false,\"error\":\"BuildManifest.plist vazio.\"}";
    }

    plist_t manifest = nullptr;
    if (plist_from_memory(manifest_bytes.data(), static_cast<uint32_t>(nread), &manifest, nullptr) != PLIST_ERR_SUCCESS || !manifest) {
        zip_close(za);
        return "{\"readyToFlash\":false,\"error\":\"Falha ao interpretar BuildManifest.plist.\"}";
    }

    std::string ios_ver = plistScalarToString(plist_dict_get_item(manifest, "ProductVersion"));
    std::string build_ver = plistScalarToString(plist_dict_get_item(manifest, "ProductBuildVersion"));
    plist_t identities = plist_dict_get_item(manifest, "BuildIdentities");
    plist_t matched_id = nullptr;
    if (identities && plist_get_node_type(identities) == PLIST_ARRAY) {
        uint32_t n = plist_array_get_size(identities);
        for (uint32_t i = 0; i < n; ++i) {
            plist_t id_node = plist_array_get_item(identities, i);
            auto parseHexU32 = [](const std::string& s) -> uint32_t {
                return static_cast<uint32_t>(std::strtoul(s.c_str(), nullptr, 0));
            };
            uint32_t id_chip = parseHexU32(plistScalarToString(plist_dict_get_item(id_node, "ApChipID")));
            uint32_t id_board = parseHexU32(plistScalarToString(plist_dict_get_item(id_node, "ApBoardID")));
            if (id_chip == cpid_val && id_board == bdid_val) {
                plist_t info = plist_dict_get_item(id_node, "Info");
                std::string beh = plistScalarToString(plist_dict_get_item(info, "RestoreBehavior"));
                if (!matched_id || beh == restore_behavior) {
                    matched_id = id_node;
                    if (beh == restore_behavior) break;
                }
            }
        }
    }

    if (!matched_id) {
        plist_free(manifest);
        zip_close(za);
        return "{\"readyToFlash\":false,\"error\":\"Este .ipsw NÃO é compatível com o hardware conectado (CPID/BDID divergentes).\"}";
    }

    // 3. Verifica via libzip se todos os componentes críticos existem no .ipsw (iBSS, iBEC, DeviceTree, KernelCache, RestoreRamDisk)
    plist_t mdict = plist_dict_get_item(matched_id, "Manifest");
    const std::vector<std::string> required_keys = {"iBSS", "iBEC", "DeviceTree", "KernelCache", "RestoreRamDisk", "OS"};
    int verified_count = 0;
    std::string missing_list;
    for (const auto& k : required_keys) {
        plist_t comp = plist_dict_get_item(mdict, k.c_str());
        plist_t cinfo = comp ? plist_dict_get_item(comp, "Info") : nullptr;
        std::string rel_path = plistScalarToString(cinfo ? plist_dict_get_item(cinfo, "Path") : nullptr);
        if (!rel_path.empty()) {
            struct zip_stat cst;
            zip_stat_init(&cst);
            if (zip_stat(za, rel_path.c_str(), 0, &cst) == 0 && cst.size > 0) {
                verified_count++;
            } else {
                if (!missing_list.empty()) missing_list += ", ";
                missing_list += k + "(" + rel_path + ")";
            }
        }
    }
    zip_close(za);

    if (!missing_list.empty()) {
        plist_free(manifest);
        return "{\"readyToFlash\":false,\"error\":\"IPSW incompleto/corrompido! Faltando: " + escapeJson(missing_list) + "\"}";
    }

    // 4. Requisita ticket SHSH2 real (ApImg4Ticket) vinculado ao ApNonce REAL do hardware conectado
    plist_t params = plist_new_dict();
    tss_parameters_add_from_manifest(params, matched_id, true);
    plist_dict_set_item(params, "ApECID", plist_new_uint(ecid_val));
    plist_dict_set_item(params, "ApProductionMode", plist_new_bool(1));
    plist_dict_set_item(params, "ApSecurityMode", plist_new_bool(1));
    plist_dict_set_item(params, "ApSecurityDomain", plist_new_uint(1));
    if (!ap_nonce.empty()) {
        plist_dict_set_item(params, "ApNonce", plist_new_data(reinterpret_cast<const char*>(ap_nonce.data()), ap_nonce.size()));
    }
    if (!sep_nonce.empty()) {
        plist_dict_set_item(params, "SepNonce", plist_new_data(reinterpret_cast<const char*>(sep_nonce.data()), sep_nonce.size()));
    }

    plist_t req = tss_request_new(nullptr);
    tss_request_add_common_tags(req, params, nullptr);
    tss_request_add_ap_img4_tags(req, params);
    tss_request_add_ap_tags(req, params, nullptr);

    emitNativeLog(4, "FlashPreFlight", "Enviando TSS com ApNonce REAL do hardware para gs.apple.com...");
    plist_t resp = tss_request_send(req, nullptr);
    plist_free(req);
    plist_free(params);
    plist_free(manifest);

    if (!resp) {
        return "{\"readyToFlash\":false,\"error\":\"gs.apple.com recusou a assinatura para este iOS/build (janela de assinatura fechada).\"}";
    }

    unsigned char* ticket = nullptr;
    unsigned int ticket_len = 0;
    bool has_ticket = (tss_response_get_ap_img4_ticket(resp, &ticket, &ticket_len) == 0 && ticket && ticket_len > 0);
    if (ticket) free(ticket);

    std::string saved_path;
    if (has_ticket && !shsh_save_path.empty()) {
        char* xml = nullptr;
        uint32_t xml_len = 0;
        if (plist_to_xml(resp, &xml, &xml_len) == PLIST_ERR_SUCCESS && xml) {
            std::ofstream ofs(shsh_save_path, std::ios::binary);
            if (ofs.is_open()) {
                ofs.write(xml, xml_len);
                saved_path = shsh_save_path;
            }
            free(xml);
        }
    }
    plist_free(resp);

    std::string ap_hex = bytesToHexLower(ap_nonce.data(), static_cast<unsigned int>(ap_nonce.size()));
    emitNativeLog(has_ticket ? 3 : 1, "FlashPreFlight",
        has_ticket
            ? "Pre-Flight OK! " + std::to_string(verified_count) + " componentes IPSW íntegros + Ticket SHSH2 vinculado ao ApNonce (" + std::to_string(ticket_len) + " bytes)."
            : "Pre-Flight falhou: Apple não emitiu ApImg4Ticket.");

    std::ostringstream js;
    js << "{"
       << "\"readyToFlash\":" << (has_ticket ? "true" : "false") << ","
       << "\"productType\":\"" << escapeJson(product_type) << "\","
       << "\"iosVersion\":\"" << escapeJson(ios_ver) << "\","
       << "\"buildVersion\":\"" << escapeJson(build_ver) << "\","
       << "\"apNonceHex\":\"" << escapeJson(ap_hex) << "\","
       << "\"componentsVerified\":" << verified_count << ","
       << "\"ticketBytes\":" << ticket_len << ","
       << "\"savedShshPath\":\"" << escapeJson(saved_path) << "\""
       << "}";
    return js.str();
}

} // namespace

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeIrecoveryInspectAndEnv(
    JNIEnv* env, jclass /*clazz*/, jint fd)
{
    std::string out = runStringWithTimeout(
        [fd = static_cast<int>(fd)]() { return irecoveryInspectAndEnvImpl(fd); },
        12, "{\"error\":\"Timeout em libirecovery\"}");
    return env->NewStringUTF(out.c_str());
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativePrepareFlashBundle(
    JNIEnv* env, jclass /*clazz*/,
    jint fd,
    jstring jIpswPath,
    jstring jRestoreBehavior,
    jstring jShshSavePath)
{
    const std::string ipsw = jstringToStd(env, jIpswPath);
    const std::string behavior = jstringToStd(env, jRestoreBehavior);
    const std::string shsh = jstringToStd(env, jShshSavePath);
    std::string out = runStringWithTimeout(
        [fd = static_cast<int>(fd), ipsw, behavior, shsh]() {
            return prepareFlashBundleImpl(fd, ipsw, behavior, shsh);
        },
        45, "{\"readyToFlash\":false,\"error\":\"Timeout no Pre-Flight Flash (45s)\"}");
    return env->NewStringUTF(out.c_str());
}

// ============================================================================
// Smart Flash Completo: Motor nativo idevicerestore ARM64 + callbacks ao vivo
// ============================================================================

#include <cstdarg>

namespace {

struct FlashEngineState {
    std::mutex mu;
    bool isRunning = false;
    bool finished = false;
    bool success = false;
    int step = 0;
    double stepProgress = 0.0;
    double overallProgress = 0.0;
    std::string stepLabel = "Aguardando";
    std::string lastLogLine;
    std::string errorMessage;
};

FlashEngineState g_flashState;

const char* restoreStepLabelPt(int step) {
    switch (step) {
        case RESTORE_STEP_DETECT:     return "1/8 Detectando dispositivo & modo";
        case RESTORE_STEP_PREPARE:    return "2/8 Preparando IPSW, SHSH2 TSS & iBEC/Ramdisk";
        case RESTORE_STEP_UPLOAD_FS:  return "3/8 Gravando Sistema iOS (RootFS / ASR)";
        case RESTORE_STEP_VERIFY_FS:  return "4/8 Verificando integridade do Sistema";
        case RESTORE_STEP_FLASH_FW:   return "5/8 Gravando Firmware (NOR / SEP / LLB)";
        case RESTORE_STEP_FLASH_BB:   return "6/8 Atualizando Baseband (Modem)";
        case RESTORE_STEP_FUD:        return "7/8 Atualizando Firmware Auxiliar (FUD)";
        case RESTORE_STEP_UPLOAD_IMG: return "8/8 Finalizando imagens & reiniciando";
        default:                      return "Restaurando iOS...";
    }
}

void idevicerestoreLogCallback(enum loglevel level, const char* fmt, va_list ap) {
    if (!fmt) return;
    char buf[1024];
    vsnprintf(buf, sizeof(buf), fmt, ap);
    std::string msg(buf);
    while (!msg.empty() && (msg.back() == '\n' || msg.back() == '\r')) {
        msg.pop_back();
    }
    if (msg.empty()) return;

    int appLevel = 4; // INFO
    if (level == LL_ERROR) appLevel = 1;
    else if (level == LL_WARNING) appLevel = 2;
    else if (level == LL_NOTICE) appLevel = 3;
    else if (level >= LL_VERBOSE) appLevel = 5;

    if (level <= LL_INFO) {
        emitNativeLog(appLevel, "SmartFlash", msg);
        std::lock_guard<std::mutex> lk(g_flashState.mu);
        g_flashState.lastLogLine = msg;
    }
}

void idevicerestoreProgressCallback(int step, double step_progress, void* /*userdata*/) {
    double clamped = step_progress;
    if (clamped < 0.0) clamped = 0.0;
    if (clamped > 1.0) clamped = 1.0;

    // Ponderação realista de tempo por etapa (Upload FS é a fase mais longa)
    static const double kWeights[8] = {0.03, 0.12, 0.48, 0.12, 0.10, 0.08, 0.04, 0.03};
    double base = 0.0;
    int s = (step < 0) ? 0 : (step > 7 ? 7 : step);
    for (int i = 0; i < s; ++i) base += kWeights[i];
    double overall = base + (kWeights[s] * clamped);
    if (overall > 0.99) overall = 0.99;

    std::lock_guard<std::mutex> lk(g_flashState.mu);
    g_flashState.step = s;
    g_flashState.stepProgress = clamped;
    g_flashState.overallProgress = overall;
    g_flashState.stepLabel = restoreStepLabelPt(s);
}

} // namespace

extern "C" JNIEXPORT void JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeSetRecoveryUsbFd(
    JNIEnv* /*env*/, jclass /*clazz*/, jint fd)
{
    irecv_android_set_recovery_fd(static_cast<int>(fd));
    emitNativeLog(4, "iRecoveryFD", fd >= 0
        ? "FD Recovery/DFU ativo atualizado para fd=" + std::to_string(fd)
        : "FD Recovery/DFU liberado (-1)");
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeStartIpswFlash(
    JNIEnv* env, jclass /*clazz*/,
    jstring jUdid,
    jstring jEcidDec,
    jstring jIpswPath,
    jstring jCacheDir,
    jboolean jEraseMode)
{
    const std::string udid = jstringToStd(env, jUdid);
    const std::string ecidStr = jstringToStd(env, jEcidDec);
    const std::string ipswPath = jstringToStd(env, jIpswPath);
    const std::string cacheDir = jstringToStd(env, jCacheDir);
    const bool eraseMode = (jEraseMode == JNI_TRUE);

    if (ipswPath.empty()) return -2;

    {
        std::lock_guard<std::mutex> lk(g_flashState.mu);
        if (g_flashState.isRunning) return -1;
        g_flashState.isRunning = true;
        g_flashState.finished = false;
        g_flashState.success = false;
        g_flashState.step = 0;
        g_flashState.stepProgress = 0.0;
        g_flashState.overallProgress = 0.01;
        g_flashState.stepLabel = "Iniciando motor idevicerestore...";
        g_flashState.lastLogLine = "Preparando ambiente de restauração...";
        g_flashState.errorMessage.clear();
    }

    std::thread([udid, ecidStr, ipswPath, cacheDir, eraseMode]() {
        global_quit_flag = 0;
        log_level = LL_INFO;
        logger_set_print_func(idevicerestoreLogCallback);

        struct idevicerestore_client_t* client = idevicerestore_client_new();
        if (!client) {
            std::lock_guard<std::mutex> lk(g_flashState.mu);
            g_flashState.isRunning = false;
            g_flashState.finished = true;
            g_flashState.success = false;
            g_flashState.errorMessage = "Falha ao alocar idevicerestore_client_t.";
            return;
        }

        int flags = FLAG_ALLOW_RESTORE_MODE;
        if (eraseMode) flags |= FLAG_ERASE;
        idevicerestore_set_flags(client, flags);
        idevicerestore_set_ipsw(client, ipswPath.c_str());
        if (!cacheDir.empty()) {
            idevicerestore_set_cache_path(client, cacheDir.c_str());
        }
        if (!udid.empty()) {
            idevicerestore_set_udid(client, udid.c_str());
        }
        if (!ecidStr.empty()) {
            uint64_t ecidVal = std::strtoull(ecidStr.c_str(), nullptr, 10);
            if (ecidVal > 0) idevicerestore_set_ecid(client, ecidVal);
        }
        idevicerestore_set_post_restore_action(client, "Reboot");
        idevicerestore_set_progress_callback(client, idevicerestoreProgressCallback, nullptr);

        emitNativeLog(3, "SmartFlash",
            std::string("Iniciando Smart Flash (") + (eraseMode ? "Quick Flash / Erase" : "Manter Dados / Update") +
            ") com IPSW: " + ipswPath);

        int rc = idevicerestore_start(client);
        uint64_t finalStatus = 0;
        bool hasFinalStatus = (idevicerestore_get_final_status(client, &finalStatus) == 0);

        idevicerestore_client_free(client);

        bool ok = (rc == 0) && (!hasFinalStatus || finalStatus == 0);
        std::string errStr;
        if (!ok) {
            std::lock_guard<std::mutex> lk(g_flashState.mu);
            errStr = global_quit_flag
                ? "Flash cancelado pelo operador."
                : (!g_flashState.lastLogLine.empty()
                    ? g_flashState.lastLogLine
                    : ("idevicerestore retornou código " + std::to_string(rc)));
        }

        emitNativeLog(ok ? 3 : 1, "SmartFlash",
            ok ? "RESTAURAÇÃO CONCLUÍDA COM SUCESSO! O iPhone está reiniciando no iOS."
               : ("Smart Flash interrompido: " + errStr));

        std::lock_guard<std::mutex> lk(g_flashState.mu);
        g_flashState.isRunning = false;
        g_flashState.finished = true;
        g_flashState.success = ok;
        if (ok) {
            g_flashState.overallProgress = 1.0;
            g_flashState.stepProgress = 1.0;
            g_flashState.stepLabel = "Concluído! iPhone reiniciando...";
        } else {
            g_flashState.errorMessage = errStr;
        }
    }).detach();

    return 0;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeGetFlashStatusJson(
    JNIEnv* env, jclass /*clazz*/)
{
    std::lock_guard<std::mutex> lk(g_flashState.mu);
    std::ostringstream js;
    js << "{"
       << "\"isRunning\":" << (g_flashState.isRunning ? "true" : "false") << ","
       << "\"finished\":" << (g_flashState.finished ? "true" : "false") << ","
       << "\"success\":" << (g_flashState.success ? "true" : "false") << ","
       << "\"step\":" << g_flashState.step << ","
       << "\"stepProgress\":" << g_flashState.stepProgress << ","
       << "\"overallProgress\":" << g_flashState.overallProgress << ","
       << "\"stepLabel\":\"" << escapeJson(g_flashState.stepLabel) << "\","
       << "\"lastLogLine\":\"" << escapeJson(g_flashState.lastLogLine) << "\","
       << "\"errorMessage\":\"" << escapeJson(g_flashState.errorMessage) << "\""
       << "}";
    return env->NewStringUTF(js.str().c_str());
}

extern "C" JNIEXPORT void JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeCancelIpswFlash(
    JNIEnv* /*env*/, jclass /*clazz*/)
{
    global_quit_flag++;
    emitNativeLog(2, "SmartFlash", "Solicitação de cancelamento enviada ao idevicerestore...");
}

// ============================================================================
// Samsung Odin Nativo (Protocolo LOKE v3/v4 + PIT + Streaming LZ4 sem Root)
// ============================================================================

#include "odin_loke_engine.hpp"

namespace {

odin_loke::OdinProgressState g_odinState;
std::atomic<bool> g_odinCancel{false};

std::string odinHandshakeAndPitImpl(int fd) {
    odin_loke::OdinUsbSession sess;
    std::string err;
    if (!sess.openAndroidFd(fd, err)) {
        return "{\"ok\":false,\"error\":\"" + escapeJson(err) + "\"}";
    }
    if (!sess.handshakeLoke(err)) {
        return "{\"ok\":false,\"error\":\"" + escapeJson(err) + "\"}";
    }
    uint32_t protoVer = 0;
    if (!sess.beginSession(protoVer, err)) {
        return "{\"ok\":false,\"error\":\"" + escapeJson(err) + "\"}";
    }
    std::vector<odin_loke::PitEntry> pit;
    if (!sess.downloadPit(pit, err)) {
        return "{\"ok\":false,\"error\":\"" + escapeJson(err) + "\"}";
    }

    emitNativeLog(3, "SamsungOdin",
        "Handshake LOKE OK (proto=0x" + std::to_string(protoVer) + ") • PIT lido com " +
        std::to_string(pit.size()) + " partições!");

    std::ostringstream js;
    js << "{\"ok\":true,\"protocolVersion\":" << protoVer
       << ",\"productId\":" << sess.productId()
       << ",\"partitions\":[";
    for (size_t i = 0; i < pit.size(); ++i) {
        if (i > 0) js << ",";
        js << "{\"id\":" << pit[i].id
           << ",\"partitionName\":\"" << escapeJson(pit[i].partitionName) << "\""
           << ",\"flashFilename\":\"" << escapeJson(pit[i].flashFilename) << "\""
           << ",\"blockSize\":" << pit[i].blockSize
           << ",\"blockCount\":" << pit[i].blockCount
           << "}";
    }
    js << "]}";
    return js.str();
}

int odinRebootImpl(int fd) {
    odin_loke::OdinUsbSession sess;
    std::string err;
    if (!sess.openAndroidFd(fd, err)) return -2;
    sess.handshakeLoke(err);
    uint32_t protoVer = 0;
    sess.beginSession(protoVer, err);
    if (!sess.rebootDevice(err)) {
        emitNativeLog(1, "SamsungOdin", "Falha no reboot Odin: " + err);
        return -3;
    }
    emitNativeLog(3, "SamsungOdin", "Comando Reboot (0x67/0x01) enviado ao Samsung Download Mode!");
    return 0;
}

std::vector<odin_loke::OdinFlashItem> parseOdinManifestLines(const std::string& lines) {
    std::vector<odin_loke::OdinFlashItem> items;
    std::istringstream iss(lines);
    std::string line;
    while (std::getline(iss, line)) {
        if (line.empty()) continue;
        std::vector<std::string> parts;
        std::stringstream ss(line);
        std::string tok;
        while (std::getline(ss, tok, '|')) parts.push_back(tok);
        if (parts.size() < 6) continue;
        odin_loke::OdinFlashItem it;
        it.pitId = static_cast<uint32_t>(std::strtoul(parts[0].c_str(), nullptr, 10));
        it.partitionName = parts[1];
        it.filePath = parts[2];
        it.tarOffset = std::strtoull(parts[3].c_str(), nullptr, 10);
        it.tarSize = std::strtoull(parts[4].c_str(), nullptr, 10);
        it.isLz4 = (parts[5] == "1" || parts[5] == "true");
        items.push_back(std::move(it));
    }
    return items;
}

} // namespace

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeOdinHandshakeAndReadPit(
    JNIEnv* env, jclass /*clazz*/, jint fd)
{
    std::string out = runStringWithTimeout(
        [fd = static_cast<int>(fd)]() { return odinHandshakeAndPitImpl(fd); },
        15, "{\"ok\":false,\"error\":\"Timeout no handshake LOKE / leitura PIT (15s)\"}");
    return env->NewStringUTF(out.c_str());
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeOdinReboot(
    JNIEnv* /*env*/, jclass /*clazz*/, jint fd)
{
    return runIntWithTimeout(
        [fd = static_cast<int>(fd)]() { return odinRebootImpl(fd); },
        10, -11);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeOdinStartFlash(
    JNIEnv* env, jclass /*clazz*/, jint fd, jstring jManifestLines)
{
    const std::string manifestStr = jstringToStd(env, jManifestLines);
    auto items = parseOdinManifestLines(manifestStr);
    if (items.empty()) return -2;

    {
        std::lock_guard<std::mutex> lk(g_odinState.mu);
        if (g_odinState.isRunning) return -1;
        g_odinState.isRunning = true;
        g_odinState.finished = false;
        g_odinState.success = false;
        g_odinState.currentIndex = 0;
        g_odinState.totalPartitions = static_cast<int>(items.size());
        g_odinState.currentPartition = items.front().partitionName;
        g_odinState.overallProgress = 0.01;
        g_odinState.lastLog = "Iniciando sessão Odin/LOKE...";
        g_odinState.errorMessage.clear();
    }
    g_odinCancel.store(false);

    std::thread([fd = static_cast<int>(fd), items = std::move(items)]() {
        odin_loke::OdinUsbSession sess;
        std::string err;
        auto fail = [&](const std::string& msg) {
            emitNativeLog(1, "SamsungOdin", "Flash Odin falhou: " + msg);
            std::lock_guard<std::mutex> lk(g_odinState.mu);
            g_odinState.isRunning = false;
            g_odinState.finished = true;
            g_odinState.success = false;
            g_odinState.errorMessage = msg;
        };

        if (!sess.openAndroidFd(fd, err) || !sess.handshakeLoke(err)) {
            fail(err);
            return;
        }
        uint32_t protoVer = 0;
        if (!sess.beginSession(protoVer, err)) {
            fail(err);
            return;
        }
        const uint32_t chunkSize = 131072; // 128 KB (Odin v3/v4)
        sess.setPacketSize(chunkSize);

        uint64_t totalTarBytes = 0;
        for (const auto& it : items) totalTarBytes += it.tarSize;
        sess.setTotalBytes(totalTarBytes);

        uint64_t sentSoFar = 0;
        for (size_t i = 0; i < items.size(); ++i) {
            if (g_odinCancel.load()) {
                fail("Cancelado pelo operador");
                return;
            }
            const auto& it = items[i];
            {
                std::lock_guard<std::mutex> lk(g_odinState.mu);
                g_odinState.currentIndex = static_cast<int>(i) + 1;
                g_odinState.currentPartition = it.partitionName;
                g_odinState.lastLog = "Gravando " + it.partitionName + (it.isLz4 ? " (LZ4 stream)..." : "...");
            }
            emitNativeLog(4, "SamsungOdin",
                "[" + std::to_string(i + 1) + "/" + std::to_string(items.size()) + "] Gravando " +
                it.partitionName + " (PIT ID=" + std::to_string(it.pitId) + ")");

            bool ok = sess.flashSinglePartitionStream(
                it, chunkSize, g_odinCancel,
                [&](uint64_t delta) {
                    sentSoFar += delta;
                    double frac = (totalTarBytes > 0)
                        ? std::min(0.98, static_cast<double>(sentSoFar) / static_cast<double>(totalTarBytes * 2))
                        : (static_cast<double>(i + 1) / static_cast<double>(items.size()));
                    std::lock_guard<std::mutex> lk(g_odinState.mu);
                    g_odinState.overallProgress = std::max(g_odinState.overallProgress, frac);
                },
                err);
            if (!ok) {
                fail(err);
                return;
            }
        }

        sess.rebootDevice(err);
        emitNativeLog(3, "SamsungOdin", "PASS! Todas as partições gravadas e aparelho reiniciando.");
        std::lock_guard<std::mutex> lk(g_odinState.mu);
        g_odinState.isRunning = false;
        g_odinState.finished = true;
        g_odinState.success = true;
        g_odinState.overallProgress = 1.0;
        g_odinState.lastLog = "PASS! Flash concluído e aparelho reiniciando.";
    }).detach();

    return 0;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeOdinGetStatusJson(
    JNIEnv* env, jclass /*clazz*/)
{
    std::lock_guard<std::mutex> lk(g_odinState.mu);
    std::ostringstream js;
    js << "{"
       << "\"isRunning\":" << (g_odinState.isRunning ? "true" : "false") << ","
       << "\"finished\":" << (g_odinState.finished ? "true" : "false") << ","
       << "\"success\":" << (g_odinState.success ? "true" : "false") << ","
       << "\"currentIndex\":" << g_odinState.currentIndex << ","
       << "\"totalPartitions\":" << g_odinState.totalPartitions << ","
       << "\"currentPartition\":\"" << escapeJson(g_odinState.currentPartition) << "\","
       << "\"overallProgress\":" << g_odinState.overallProgress << ","
       << "\"lastLog\":\"" << escapeJson(g_odinState.lastLog) << "\","
       << "\"errorMessage\":\"" << escapeJson(g_odinState.errorMessage) << "\""
       << "}";
    return env->NewStringUTF(js.str().c_str());
}

extern "C" JNIEXPORT void JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeOdinCancelFlash(
    JNIEnv* /*env*/, jclass /*clazz*/)
{
    g_odinCancel.store(true);
    emitNativeLog(2, "SamsungOdin", "Cancelamento Odin solicitado...");
}

// ============================================================================
// Leitura do Wallpaper Real do iPhone (com.apple.springboardservices)
// ============================================================================

namespace {

std::vector<uint8_t> getDeviceWallpaperImpl(const std::string& udid) {
    std::vector<uint8_t> out;
    idevice_t device = nullptr;
    if (idevice_new_with_options(&device, udid.c_str(), IDEVICE_LOOKUP_USBMUX) != IDEVICE_E_SUCCESS || !device) {
        return out;
    }

    sbservices_client_t sbs = nullptr;
    if (sbservices_client_start_service(device, &sbs, "PhoneCenterTools") == SBSERVICES_E_SUCCESS && sbs) {
        char* pngdata = nullptr;
        uint64_t pngsize = 0;
        if (sbservices_get_home_screen_wallpaper_pngdata(sbs, &pngdata, &pngsize) == SBSERVICES_E_SUCCESS &&
            pngdata && pngsize > 16 && pngsize < 16 * 1024 * 1024) {
            out.assign(reinterpret_cast<const uint8_t*>(pngdata),
                       reinterpret_cast<const uint8_t*>(pngdata) + static_cast<size_t>(pngsize));
            emitNativeLog(3, "Wallpaper",
                "Wallpaper real lido via SpringBoardServices (" + std::to_string(pngsize / 1024) + " KB).");
        }
        if (pngdata) free(pngdata);
        sbservices_client_free(sbs);
    }
    idevice_free(device);
    return out;
}

} // namespace

extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_applebatch_activator_nativebridge_AppleNativeBridge_nativeGetDeviceWallpaper(
    JNIEnv* env, jclass /*clazz*/, jstring jUdid)
{
    const std::string udid = jstringToStd(env, jUdid);
    if (udid.empty()) return nullptr;

    auto fut = std::async(std::launch::async, [udid]() {
        return getDeviceWallpaperImpl(udid);
    });
    if (fut.wait_for(std::chrono::seconds(8)) != std::future_status::ready) {
        return nullptr;
    }
    std::vector<uint8_t> bytes = fut.get();
    if (bytes.empty()) return nullptr;

    jbyteArray arr = env->NewByteArray(static_cast<jsize>(bytes.size()));
    if (!arr) return nullptr;
    env->SetByteArrayRegion(arr, 0, static_cast<jsize>(bytes.size()),
                            reinterpret_cast<const jbyte*>(bytes.data()));
    return arr;
}

