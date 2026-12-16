package com.applebatch.activator.nativebridge

import android.content.Context
import android.util.Base64
import java.io.File
import java.security.KeyStore
import java.security.cert.X509Certificate

/**
 * Exporta os certificados raiz confiáveis do AndroidCAStore (compatível com Android 8..16+,
 * incluindo APEX Conscrypt /apex/com.android.conscrypt/cacerts) para um arquivo PEM único
 * dentro do sandbox do aplicativo.
 *
 * Esse PEM é passado via CURL_CA_BUNDLE / SSL_CERT_FILE para o OpenSSL + libcurl compilados
 * estaticamente no NDK, garantindo validação TLS estrita contra https://albert.apple.com.
 */
object CertBundleExporter {

    private const val CA_BUNDLE_FILENAME = "android_system_cacerts.pem"

    fun ensureCaBundleFile(context: Context): File {
        val outFile = File(context.filesDir, CA_BUNDLE_FILENAME)
        if (outFile.exists() && outFile.length() > 10_000L) {
            return outFile
        }

        val pemBuilder = StringBuilder(256 * 1024)
        val keyStore = KeyStore.getInstance("AndroidCAStore").apply { load(null) }
        val aliases = keyStore.aliases()

        while (aliases.hasMoreElements()) {
            val alias = aliases.nextElement()
            val cert = keyStore.getCertificate(alias) as? X509Certificate ?: continue
            val encoded = Base64.encodeToString(cert.encoded, Base64.NO_WRAP)

            pemBuilder.append("-----BEGIN CERTIFICATE-----\n")
            var offset = 0
            while (offset < encoded.length) {
                val end = minOf(offset + 64, encoded.length)
                pemBuilder.append(encoded, offset, end).append('\n')
                offset = end
            }
            pemBuilder.append("-----END CERTIFICATE-----\n")
        }

        val tmpFile = File(context.filesDir, "$CA_BUNDLE_FILENAME.tmp")
        tmpFile.writeText(pemBuilder.toString(), Charsets.UTF_8)
        tmpFile.renameTo(outFile)
        return outFile
    }
}
