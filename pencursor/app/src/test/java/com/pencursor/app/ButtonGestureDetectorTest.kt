package com.pencursor.app

import org.junit.Assert.assertEquals
import org.junit.Test

class ButtonGestureDetectorTest {
    private val events = mutableListOf<String>()
    private val d = ButtonGestureDetector(object : ButtonGestureDetector.Listener {
        override fun onClick() { events += "click" }
        override fun onDoubleClick() { events += "double" }
        override fun onDragStart() { events += "dragStart" }
        override fun onDragEnd() { events += "dragEnd" }
    }, doubleClickMs = 250, dragSlopPx = 24f)

    @Test
    fun cliqueCurtoSaiDepoisDaJanelaDeDuploClique() {
        d.onDown(0); d.onUp(80)
        d.tick(200)
        assertEquals(emptyList<String>(), events)
        d.tick(340)
        assertEquals(listOf("click"), events)
    }

    @Test
    fun duploCliqueNaoGeraCliqueSimples() {
        d.onDown(0); d.onUp(60)
        d.onDown(180); d.onUp(240)
        d.tick(1000)
        assertEquals(listOf("double"), events)
    }

    @Test
    fun segurarEMoverArrasta() {
        d.onDown(0)
        d.onMove(10f, 0f)
        assertEquals(emptyList<String>(), events)
        d.onMove(20f, 0f)
        d.onMove(50f, 0f)
        d.onUp(500)
        d.tick(1000)
        assertEquals(listOf("dragStart", "dragEnd"), events)
    }

    @Test
    fun modoLeituraNaoArrasta() {
        d.dragEnabled = false
        d.onDown(0); d.onMove(100f, 0f); d.onUp(100)
        d.tick(400)
        assertEquals(listOf("click"), events)
    }
}
