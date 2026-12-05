package com.pencursor.app

import android.content.Context
import android.content.SharedPreferences

object Prefs {
    const val SENSITIVITY = "sensitivity"      // 0.2 .. 5.0
    const val ACCELERATION = "acceleration"    // 0 .. 2
    const val TAU_MS = "tau_ms"                // 5 .. 150
    const val EXTRAPOLATE = "extrapolate"
    const val INVERT_Y = "invert_y"
    const val READ_X = "read_x"                // 0 .. 100 (% da largura)
    const val READ_Y = "read_y"                // 0 .. 100 (% da altura)
    const val READING_MODE = "reading_mode"

    fun of(ctx: Context): SharedPreferences =
        ctx.getSharedPreferences("pencursor", Context.MODE_PRIVATE)

    fun sensitivity(p: SharedPreferences) = p.getFloat(SENSITIVITY, 1f)
    fun acceleration(p: SharedPreferences) = p.getFloat(ACCELERATION, 0.5f)
    fun tauMs(p: SharedPreferences) = p.getFloat(TAU_MS, 40f)
    fun extrapolate(p: SharedPreferences) = p.getBoolean(EXTRAPOLATE, true)
    fun invertY(p: SharedPreferences) = p.getBoolean(INVERT_Y, true)
    fun readX(p: SharedPreferences) = p.getInt(READ_X, 92)
    fun readY(p: SharedPreferences) = p.getInt(READ_Y, 50)
    fun readingMode(p: SharedPreferences) = p.getBoolean(READING_MODE, false)
}
