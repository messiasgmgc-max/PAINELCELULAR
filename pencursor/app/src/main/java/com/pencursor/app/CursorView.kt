package com.pencursor.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.view.View

/** Camada de tela cheia que desenha só o cursor: círculo semitransparente com borda. */
class CursorView(context: Context) : View(context) {
    private val density = resources.displayMetrics.density
    private val radius = 9f * density
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x66FFFFFF }
    private val fillPressed = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x993D8BFF.toInt() }
    private val border = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 1.5f * density
        color = 0xE6202020.toInt()
    }

    private var cx = 0f
    private var cy = 0f
    private var pressed = false
    var cursorVisible = true
        set(value) { if (field != value) { field = value; invalidate() } }

    fun update(x: Float, y: Float, isPressed: Boolean) {
        if (x == cx && y == cy && isPressed == pressed) return
        cx = x; cy = y; pressed = isPressed
        if (cursorVisible) invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        if (!cursorVisible) return
        canvas.drawCircle(cx, cy, radius, if (pressed) fillPressed else fill)
        canvas.drawCircle(cx, cy, radius, border)
    }
}
