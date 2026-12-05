package com.pencursor.app

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.min

/**
 * Suaviza o cursor entre os eventos esparsos (~15 Hz) da S Pen.
 *
 * Os eventos só movem o alvo; a cada frame [step] aproxima a posição do alvo com
 * interpolação exponencial: pos += (alvo - pos) * (1 - exp(-dt/tau)), que é
 * independente da taxa de quadros. Opcionalmente o alvo é adiantado pela
 * velocidade estimada, limitado a uma fração do último passo.
 */
class CursorSmoother(
    var tauMs: Float = 40f,
    var extrapolate: Boolean = true,
) {
    var x = 0f; private set
    var y = 0f; private set
    var targetX = 0f; private set
    var targetY = 0f; private set

    private var width = 1f
    private var height = 1f
    private var vx = 0f
    private var vy = 0f
    private var lastStep = 0f
    private var sinceEvent = Float.MAX_VALUE

    fun setBounds(w: Float, h: Float) {
        width = w.coerceAtLeast(1f)
        height = h.coerceAtLeast(1f)
        targetX = targetX.coerceIn(0f, width - 1f)
        targetY = targetY.coerceIn(0f, height - 1f)
        x = x.coerceIn(0f, width - 1f)
        y = y.coerceIn(0f, height - 1f)
    }

    fun jumpTo(px: Float, py: Float) {
        targetX = px.coerceIn(0f, width - 1f)
        targetY = py.coerceIn(0f, height - 1f)
        x = targetX; y = targetY
        vx = 0f; vy = 0f; lastStep = 0f
    }

    /** Novo evento da caneta: desloca o alvo. [eventDtSec] = tempo desde o evento anterior. */
    fun onMove(dxPx: Float, dyPx: Float, eventDtSec: Float) {
        val nx = (targetX + dxPx).coerceIn(0f, width - 1f)
        val ny = (targetY + dyPx).coerceIn(0f, height - 1f)
        val mx = nx - targetX
        val my = ny - targetY
        targetX = nx; targetY = ny
        if (eventDtSec in MIN_EVENT_DT..MAX_EVENT_DT) {
            vx = mx / eventDtSec; vy = my / eventDtSec
        } else {
            vx = 0f; vy = 0f
        }
        lastStep = hypot(mx, my)
        sinceEvent = 0f
    }

    /** Avança um frame de [dtSec] segundos. */
    fun step(dtSec: Float) {
        if (dtSec <= 0f) return
        if (sinceEvent < Float.MAX_VALUE) sinceEvent += dtSec
        var aimX = targetX
        var aimY = targetY
        if (extrapolate && sinceEvent < STALE_SEC) {
            val t = min(sinceEvent, MAX_LEAD_SEC)
            var lx = vx * t
            var ly = vy * t
            val lead = hypot(lx, ly)
            val cap = lastStep * MAX_LEAD_FRACTION
            if (lead > cap && lead > 0f) { lx *= cap / lead; ly *= cap / lead }
            aimX = (targetX + lx).coerceIn(0f, width - 1f)
            aimY = (targetY + ly).coerceIn(0f, height - 1f)
        }
        val alpha = if (tauMs <= 0f) 1f else 1f - exp(-dtSec * 1000f / tauMs)
        x += (aimX - x) * alpha
        y += (aimY - y) * alpha
    }

    /** Verdadeiro quando não há mais nada a animar. */
    val isSettled: Boolean
        get() = sinceEvent >= STALE_SEC && abs(targetX - x) < 0.25f && abs(targetY - y) < 0.25f

    /** Alvo adiantado atual menos o alvo real (para testes). */
    internal fun leadDistance(): Float {
        if (!extrapolate || sinceEvent >= STALE_SEC) return 0f
        val t = min(sinceEvent, MAX_LEAD_SEC)
        return min(hypot(vx * t, vy * t), lastStep * MAX_LEAD_FRACTION)
    }

    companion object {
        const val MIN_EVENT_DT = 0.005f
        const val MAX_EVENT_DT = 0.25f
        /** Sem evento há mais que isso, a caneta parou: some a extrapolação. */
        const val STALE_SEC = 0.12f
        const val MAX_LEAD_SEC = 0.05f
        /** O adiantamento nunca passa desta fração do último passo. */
        const val MAX_LEAD_FRACTION = 0.5f
    }
}
