package com.applebatch.activator.erp

import java.util.Locale

internal object AppleDeviceColors {
    fun identify(
        enclosureColor: String,
        deviceColor: String,
        productType: String = ""
    ): String {
        val raw = enclosureColor.trim().ifBlank { deviceColor.trim() }
        if (raw.isBlank()) return "Não informada"

        val low = raw.lowercase(Locale.ROOT)
        val pt = productType.trim()

        val numericCode = Regex("""(?:[iI][pP]hone\d+,\d+-)?(\d+)""")
            .matchEntire(raw)?.groupValues?.get(1)?.toIntOrNull()?.toString()
        if (pt in setOf("iPhone18,1", "iPhone18,2", "iPhone18,3", "iPhone18,4", "iPhone18,5")) {
            // Códigos numéricos só podem ser interpretados para as gerações verificadas.
            val cores = when (pt) {
                "iPhone18,1", "iPhone18,2" -> mapOf(
                    "cosmic orange" to "Laranja", "orange" to "Laranja",
                    "deep blue" to "Azul", "blue" to "Azul", "silver" to "Prata"
                )
                "iPhone18,3" -> mapOf(
                    "black" to "Preto", "white" to "Branco", "mist blue" to "Azul",
                    "blue" to "Azul", "sage" to "Verde", "lavender" to "Roxo"
                )
                "iPhone18,4" -> mapOf(
                    "space black" to "Preto", "black" to "Preto", "cloud white" to "Branco",
                    "white" to "Branco", "light gold" to "Dourado", "sky blue" to "Azul", "blue" to "Azul"
                )
                else -> mapOf("black" to "Preto", "white" to "Branco", "soft pink" to "Rosa", "pink" to "Rosa")
            }
            val nome = cores[enclosureColor.trim().lowercase(Locale.ROOT)]
                ?: cores[deviceColor.trim().lowercase(Locale.ROOT)]
            if (nome != null) return nome
            if (pt == "iPhone18,1" || pt == "iPhone18,2") {
                val codigoLaranja = Regex("""(?:iphone18,[12]-)?0*8""", RegexOption.IGNORE_CASE)
                if (listOf(enclosureColor, deviceColor).any {
                        codigoLaranja.matches(it.trim()) || it.trim().equals("Coral", ignoreCase = true)
                    }) return "Laranja"
            }
            return "Não informada"
        }
        val is15Pro = pt == "iPhone16,1" || pt == "iPhone16,2"
        val is16Pro = pt == "iPhone17,1" || pt == "iPhone17,2"
        if (numericCode != null && (is15Pro || is16Pro)) {
            val titanium = when (numericCode) {
                "1" -> "Titânio Preto"
                "2" -> "Titânio Branco"
                "4" -> "Titânio Natural"
                "5" -> if (is16Pro) "Titânio Deserto" else "Titânio Natural"
                "9" -> if (is15Pro) "Titânio Azul" else null
                else -> null
            }
            if (titanium != null) return titanium
            if (enclosureColor.isNotBlank() && deviceColor.isNotBlank() && raw != deviceColor.trim()) {
                return identify("", deviceColor, pt)
            }
            return "Não informada"
        }

        when (numericCode) {
            "1" -> return when (pt) {
                "iPhone14,4", "iPhone14,5", "iPhone14,7", "iPhone14,8", "iPhone14,6" -> "Meia-Noite"
                "iPhone13,3", "iPhone13,4", "iPhone14,2", "iPhone14,3" -> "Grafite"
                "iPhone15,2", "iPhone15,3" -> "Preto Espacial"
                else -> "Preto"
            }
            "2" -> return when (pt) {
                "iPhone14,4", "iPhone14,5", "iPhone14,7", "iPhone14,8", "iPhone14,6" -> "Estelar"
                "iPhone13,3", "iPhone13,4", "iPhone14,2", "iPhone14,3", "iPhone15,2", "iPhone15,3" -> "Prateado"
                else -> "Branco"
            }
            "3" -> return "Dourado"
            "4" -> return when (pt) {
                "iPhone14,4", "iPhone14,5", "iPhone15,4", "iPhone15,5", "iPhone17,3", "iPhone17,4" -> "Rosa"
                else -> "Ouro Rosa"
            }
            "5" -> return "Vermelho"
            "6" -> return "Vermelho"
            "7" -> return "Amarelo"
            "8" -> return "Coral"
            "9" -> return when (pt) {
                "iPhone14,2", "iPhone14,3" -> "Azul Sierra"
                "iPhone13,3", "iPhone13,4" -> "Azul Pacífico"
                "iPhone17,3", "iPhone17,4" -> "Ultramarino"
                else -> "Azul"
            }
            "17" -> return when (pt) {
                "iPhone15,2", "iPhone15,3" -> "Roxo Profundo"
                else -> "Roxo"
            }
            "18" -> return when (pt) {
                "iPhone14,2", "iPhone14,3" -> "Verde Alpino"
                "iPhone12,3", "iPhone12,5" -> "Verde Meia-Noite"
                "iPhone17,3", "iPhone17,4" -> "Verde-Acinzentado"
                else -> "Verde"
            }
        }

        return when {
            low.contains("desert") -> "Titânio Deserto"
            low.contains("natural") -> "Titânio Natural"
            low.contains("black titanium") || low == "titanium black" -> "Titânio Preto"
            low.contains("white titanium") || low == "titanium white" -> "Titânio Branco"
            low.contains("blue titanium") || low == "titanium blue" -> "Titânio Azul"
            low.contains("midnight green") -> "Verde Meia-Noite"
            low in setOf("midnight", "meia-noite", "meia noite") -> "Meia-Noite"
            low in setOf("starlight", "estelar") -> "Estelar"
            low.contains("space black") -> "Preto Espacial"
            low.contains("space gray") || low.contains("space grey") -> "Cinza Espacial"
            low.contains("graphite") -> "Grafite"
            low.contains("silver") -> "Prateado"
            low.contains("rose gold") -> "Ouro Rosa"
            low.contains("gold") -> "Dourado"
            low.contains("sierra blue") -> "Azul Sierra"
            low.contains("pacific blue") -> "Azul Pacífico"
            low.contains("ultramarine") -> "Ultramarino"
            low.contains("teal") -> "Verde-Acinzentado"
            low.contains("blue") || low == "#47ade5" || low == "#2b394a" || low == "#3b4c5e" -> "Azul"
            low.contains("alpine green") -> "Verde Alpino"
            low.contains("green") || low == "#a2d7c2" -> "Verde"
            low.contains("deep purple") -> "Roxo Profundo"
            low.contains("purple") || low == "#ccc7d7" -> "Roxo"
            low.contains("pink") || low == "#e5bdb5" -> "Rosa"
            low.contains("yellow") -> "Amarelo"
            low.contains("red") && !(is15Pro || is16Pro) -> "Vermelho"
            low in setOf("red", "vermelho", "vermelha", "(product)red") -> "Não informada"
            low.contains("black") || low == "#1f2020" || low == "#202020" || low == "#1c1c1e" || low == "#302f34" -> "Preto"
            low.contains("white") || low == "#f5f4f0" || low == "#faf7f2" || low == "#f9f6ef" || low == "#dcdede" -> "Branco"
            low in setOf("#d4c5b3", "#b4aea4", "#beb8ae") && (is15Pro || is16Pro) -> "Titânio Natural"
            low == "#535150" || low == "#4c4a48" -> "Grafite"
            raw.startsWith("#") -> "Cor Apple ($raw)"
            else -> raw
        }
    }

    fun forInventory(enclosureColor: String, deviceColor: String, productType: String): String =
        when (val color = identify(enclosureColor, deviceColor, productType)) {
            "Meia-Noite", "Preto Espacial", "Grafite" -> "Preto"
            "Estelar", "Prateado" -> "Branco"
            "Azul Sierra", "Azul Pacífico", "Ultramarino" -> "Azul"
            "Verde Meia-Noite", "Verde Alpino", "Verde-Acinzentado" -> "Verde"
            "Roxo Profundo" -> "Roxo"
            "Ouro Rosa" -> "Rosa"
            "Cinza Espacial" -> "Cinza"
            else -> color
        }
}
