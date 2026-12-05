package com.pencursor.app

import kotlin.math.hypot

/**
 * Interpreta o botão da S Pen: clique, duplo clique e arrastar.
 * O clique simples só é emitido depois da janela de duplo clique (via [tick]),
 * para o primeiro clique de um duplo não tocar na tela.
 */
class ButtonGestureDetector(
    private val listener: Listener,
    private val doubleClickMs: Long = 250,
    private val dragSlopPx: Float = 24f,
) {
    interface Listener {
        fun onClick()
        fun onDoubleClick()
        fun onDragStart()
        fun onDragEnd()
    }

    var dragEnabled = true
    var isPressed = false; private set
    var isDragging = false; private set
    val hasPendingClick get() = pendingClickAt >= 0

    private var pendingClickAt = -1L
    private var secondPress = false
    private var movedX = 0f
    private var movedY = 0f

    fun onDown(nowMs: Long) {
        if (isPressed) return
        isPressed = true
        movedX = 0f; movedY = 0f
        secondPress = pendingClickAt >= 0 && nowMs - pendingClickAt <= doubleClickMs
    }

    /** Movimento do cursor (px) enquanto o botão pode estar pressionado. */
    fun onMove(dxPx: Float, dyPx: Float) {
        if (!isPressed || isDragging || !dragEnabled) return
        movedX += dxPx; movedY += dyPx
        if (hypot(movedX, movedY) > dragSlopPx) {
            if (pendingClickAt >= 0) { pendingClickAt = -1; listener.onClick() }
            secondPress = false
            isDragging = true
            listener.onDragStart()
        }
    }

    fun onUp(nowMs: Long) {
        if (!isPressed) return
        isPressed = false
        when {
            isDragging -> { isDragging = false; listener.onDragEnd() }
            secondPress -> { pendingClickAt = -1; listener.onDoubleClick() }
            else -> pendingClickAt = nowMs
        }
        secondPress = false
    }

    /** Chamar periodicamente; emite o clique simples quando a janela expira. */
    fun tick(nowMs: Long) {
        if (pendingClickAt >= 0 && !isPressed && nowMs - pendingClickAt > doubleClickMs) {
            pendingClickAt = -1
            listener.onClick()
        }
    }

    fun reset() {
        if (isDragging) listener.onDragEnd()
        isPressed = false; isDragging = false; secondPress = false; pendingClickAt = -1
    }
}
