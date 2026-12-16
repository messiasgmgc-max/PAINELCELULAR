package com.applebatch.activator.config

import android.content.Context
import kotlinx.serialization.Serializable

/**
 * Configurações persistidas de automação estilo 3uTools para operação em bancada / Hub USB-C.
 */
@Serializable
data class AutomationConfig(
    val autoPairOnAttach: Boolean = true,
    val autoActivateOnAttach: Boolean = false,
    val skipSetupOnActivate: Boolean = true,
    val restartAfterSkipSetup: Boolean = false,
    val setupLanguage: String = "pt-BR",
    val autoSyncErpOnRead: Boolean = false,
    val autoSyncErpOnActivate: Boolean = false,
    val autoCheckAppleWarranty: Boolean = false,
    val warrantyProvider: String = "SICKW",
    val warrantyApiKey: String = "",
    val warrantyServiceId: String = "30",
    val warrantyCustomUrl: String = ""
)

enum class ErpAuthType(val label: String) {
    NONE("Sem autenticação"),
    BEARER_TOKEN("Bearer Token (JWT / OAuth)"),
    API_KEY_HEADER("Header API Key"),
    BASIC("HTTP Basic (user:pass)")
}

/**
 * Configuração genérica e extensível de integração REST/Webhook para sistemas ERP externos.
 */
@Serializable
data class ErpApiConfig(
    val enabled: Boolean = false,
    val endpointUrl: String = "",
    val httpMethod: String = "POST",
    val authType: ErpAuthType = ErpAuthType.BEARER_TOKEN,
    val authHeaderName: String = "X-API-Key",
    val authSecret: String = "",
    val workstationId: String = "TAB-S9-BANCADA-01",
    val operatorName: String = "",
    val customHeadersRaw: String = ""
)

object AppPrefsStore {
    private const val PREFS_NAME = "applebatch_3utools_prefs"

    fun loadAutomation(context: Context): AutomationConfig {
        val p = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return AutomationConfig(
            autoPairOnAttach = p.getBoolean("auto_pair", true),
            autoActivateOnAttach = p.getBoolean("auto_activate", false),
            skipSetupOnActivate = p.getBoolean("skip_setup", true),
            restartAfterSkipSetup = p.getBoolean("restart_after_skip", false),
            setupLanguage = p.getString("setup_lang", "pt-BR") ?: "pt-BR",
            autoSyncErpOnRead = p.getBoolean("auto_erp_read", false),
            autoSyncErpOnActivate = p.getBoolean("auto_erp_activate", false),
            autoCheckAppleWarranty = p.getBoolean("auto_apple_warranty", false),
            warrantyProvider = p.getString("warranty_provider", "SICKW") ?: "SICKW",
            warrantyApiKey = p.getString("warranty_api_key", "") ?: "",
            warrantyServiceId = p.getString("warranty_service_id", "30") ?: "30",
            warrantyCustomUrl = p.getString("warranty_custom_url", "") ?: ""
        )
    }

    fun saveAutomation(context: Context, cfg: AutomationConfig) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putBoolean("auto_pair", cfg.autoPairOnAttach)
            .putBoolean("auto_activate", cfg.autoActivateOnAttach)
            .putBoolean("skip_setup", cfg.skipSetupOnActivate)
            .putBoolean("restart_after_skip", cfg.restartAfterSkipSetup)
            .putString("setup_lang", cfg.setupLanguage)
            .putBoolean("auto_erp_read", cfg.autoSyncErpOnRead)
            .putBoolean("auto_erp_activate", cfg.autoSyncErpOnActivate)
            .putBoolean("auto_apple_warranty", cfg.autoCheckAppleWarranty)
            .putString("warranty_provider", cfg.warrantyProvider)
            .putString("warranty_api_key", cfg.warrantyApiKey)
            .putString("warranty_service_id", cfg.warrantyServiceId)
            .putString("warranty_custom_url", cfg.warrantyCustomUrl)
            .apply()
    }

    fun loadErpConfig(context: Context): ErpApiConfig {
        val p = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val authName = p.getString("erp_auth_type", ErpAuthType.BEARER_TOKEN.name)
        val authType = runCatching { ErpAuthType.valueOf(authName ?: "") }.getOrDefault(ErpAuthType.BEARER_TOKEN)
        return ErpApiConfig(
            enabled = p.getBoolean("erp_enabled", false),
            endpointUrl = p.getString("erp_url", "") ?: "",
            httpMethod = p.getString("erp_method", "POST") ?: "POST",
            authType = authType,
            authHeaderName = p.getString("erp_header_name", "X-API-Key") ?: "X-API-Key",
            authSecret = p.getString("erp_secret", "") ?: "",
            workstationId = p.getString("erp_workstation", "TAB-S9-BANCADA-01") ?: "TAB-S9-BANCADA-01",
            operatorName = p.getString("erp_operator", "") ?: "",
            customHeadersRaw = p.getString("erp_custom_headers", "") ?: ""
        )
    }

    fun saveErpConfig(context: Context, cfg: ErpApiConfig) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putBoolean("erp_enabled", cfg.enabled)
            .putString("erp_url", cfg.endpointUrl)
            .putString("erp_method", cfg.httpMethod)
            .putString("erp_auth_type", cfg.authType.name)
            .putString("erp_header_name", cfg.authHeaderName)
            .putString("erp_secret", cfg.authSecret)
            .putString("erp_workstation", cfg.workstationId)
            .putString("erp_operator", cfg.operatorName)
            .putString("erp_custom_headers", cfg.customHeadersRaw)
            .apply()
    }
}
