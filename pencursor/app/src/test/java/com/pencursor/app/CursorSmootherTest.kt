package com.pencursor.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.exp

class CursorSmootherTest {

    private fun smoother(extrapolate: Boolean = false) =
        CursorSmoother(tauMs = 40f, extrapolate = extrapolate).apply {
            setBounds(2000f, 1000f)
            jumpTo(100f, 100f)
        }

    @Test
    fun umPassoDeTauCobre63PorCentoDaDistancia() {
        val s = smoother()
        s.onMove(100f, 0f, 0.066f)
        s.step(0.040f)
        assertEquals(100f + 100f * (1f - exp(-1f)), s.x, 0.01f)
        assertEquals(100f, s.y, 0.01f)
    }

    @Test
    fun resultadoNaoDependeDaTaxaDeQuadros() {
        val a = smoother()
        val b = smoother()
        a.onMove(300f, -50f, 0.066f)
        b.onMove(300f, -50f, 0.066f)
        repeat(6) { a.step(1f / 60f) }
        repeat(12) { b.step(1f / 120f) }
        assertEquals(a.x, b.x, 0.05f)
        assertEquals(a.y, b.y, 0.05f)
    }

    @Test
    fun convergeParaOAlvoSemUltrapassar() {
        val s = smoother()
        s.onMove(200f, 0f, 0.066f)
        var prev = s.x
        repeat(120) {
            s.step(1f / 120f)
            assertTrue(s.x >= prev && s.x <= 300f)
            prev = s.x
        }
        assertEquals(300f, s.x, 0.25f)
        assertTrue(s.isSettled)
    }

    @Test
    fun extrapolacaoLimitadaAMetadeDoUltimoPasso() {
        val s = smoother(extrapolate = true)
        s.onMove(80f, 0f, 0.066f)
        var maxX = s.x
        repeat(60) {
            s.step(1f / 120f)
            assertTrue(s.leadDistance() <= 80f * CursorSmoother.MAX_LEAD_FRACTION + 0.001f)
            maxX = maxOf(maxX, s.x)
        }
        // Nunca passa do alvo (180) mais o limite do adiantamento (40) e termina no alvo.
        assertTrue(maxX <= 180f + 40f)
        assertEquals(180f, s.x, 0.5f)
    }

    @Test
    fun extrapolacaoAdiantaOCursorEnquantoACanetaSeMove() {
        val com = smoother(extrapolate = true)
        val sem = smoother(extrapolate = false)
        repeat(5) {
            com.onMove(60f, 0f, 0.066f)
            sem.onMove(60f, 0f, 0.066f)
            repeat(8) { com.step(1f / 120f); sem.step(1f / 120f) }
        }
        assertTrue(com.x > sem.x)
        assertTrue(com.x <= com.targetX + 30f)
    }

    @Test
    fun alvoFicaDentroDaTela() {
        val s = smoother()
        s.onMove(99999f, -99999f, 0.066f)
        repeat(200) { s.step(1f / 60f) }
        assertEquals(1999f, s.x, 0.5f)
        assertEquals(0f, s.y, 0.5f)
    }

    @Test
    fun aceleracaoAumentaOGanhoEmMovimentosRapidos() {
        val m = MotionMapper(sensitivity = 1f, acceleration = 1f, invertY = true)
        assertTrue(m.gain(0.05f, 0f) > m.gain(0.005f, 0f))
        assertEquals(MotionMapper.BASE_GAIN, MotionMapper(1f, 0f).gain(0.05f, 0f), 0.001f)
        assertTrue(m.mapY(0f, 0.01f) < 0f)
    }
}
