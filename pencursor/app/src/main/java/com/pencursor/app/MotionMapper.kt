package com.pencursor.app

import kotlin.math.hypot
import kotlin.math.min

/** Converte os deltas brutos do AIR_MOTION em pixels, com sensibilidade e aceleração. */
class MotionMapper(
    var sensitivity: Float = 1f,
    var acceleration: Float = 0.5f,
    var invertY: Boolean = true,
) {
    fun gain(dx: Float, dy: Float): Float {
        val boost = 1f + acceleration * min(hypot(dx, dy) / ACCEL_REF, ACCEL_MAX)
        return sensitivity * BASE_GAIN * boost
    }

    fun mapX(dx: Float, dy: Float) = dx * gain(dx, dy)
    fun mapY(dx: Float, dy: Float) = (if (invertY) -dy else dy) * gain(dx, dy)

    companion object {
        /** Pixels por unidade de delta com sensibilidade 1 (calibrar no aparelho). */
        const val BASE_GAIN = 600f
        /** Módulo do delta em que a aceleração soma 1x "acceleration". */
        const val ACCEL_REF = 0.02f
        const val ACCEL_MAX = 3f
    }
}
