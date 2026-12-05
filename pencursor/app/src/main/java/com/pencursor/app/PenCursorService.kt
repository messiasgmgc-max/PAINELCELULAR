package com.pencursor.app

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.accessibilityservice.GestureDescription.StrokeDescription
import android.content.SharedPreferences
import android.content.res.Configuration
import android.graphics.Path
import android.graphics.PixelFormat
import android.os.SystemClock
import android.view.Choreographer
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.widget.Toast

class PenCursorService :
    AccessibilityService(),
    ButtonGestureDetector.Listener,
    Choreographer.FrameCallback,
    SharedPreferences.OnSharedPreferenceChangeListener {

    private lateinit var prefs: SharedPreferences
    private lateinit var wm: WindowManager
    private var view: CursorView? = null
    private var source: SpenSource? = null

    private val smoother = CursorSmoother()
    private val mapper = MotionMapper()
    private val detector = ButtonGestureDetector(this)

    private var readingMode = false
    private var readX = 92
    private var readY = 50
    private var screenW = 1f
    private var screenH = 1f

    private var frameScheduled = false
    private var lastFrameNanos = 0L
    private var lastEventNanos = 0L

    // Posição do cursor quando o botão foi apertado / do clique pendente.
    private var downX = 0f
    private var downY = 0f
    private var clickX = 0f
    private var clickY = 0f

    // Arrasto: uma única StrokeDescription continuada segmento a segmento.
    private var dragActive = false
    private var dragEndRequested = false
    private var segmentInFlight = false
    private var stroke: StrokeDescription? = null
    private var strokeX = 0f
    private var strokeY = 0f

    override fun onServiceConnected() {
        prefs = Prefs.of(this)
        wm = getSystemService(WindowManager::class.java)
        updateBounds()
        smoother.jumpTo(screenW / 2f, screenH / 2f)

        val v = CursorView(this)
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        )
        lp.layoutInDisplayCutoutMode =
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        lp.fitInsetsTypes = 0
        wm.addView(v, lp)
        view = v

        applyPrefs()
        prefs.registerOnSharedPreferenceChangeListener(this)
        source = SpenSource(this, ::onMotion, ::onButton).also { it.connect() }
        ensureFrame()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit
    override fun onInterrupt() = Unit

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        updateBounds()
        ensureFrame()
    }

    override fun onDestroy() {
        if (::prefs.isInitialized) prefs.unregisterOnSharedPreferenceChangeListener(this)
        Choreographer.getInstance().removeFrameCallback(this)
        frameScheduled = false
        source?.disconnect()
        source = null
        view?.let { runCatching { wm.removeView(it) } }
        view = null
        PenStatus.state = PenStatus.State.SERVICE_OFF
        super.onDestroy()
    }

    private fun updateBounds() {
        val b = wm.currentWindowMetrics.bounds
        screenW = b.width().toFloat()
        screenH = b.height().toFloat()
        smoother.setBounds(screenW, screenH)
    }

    private fun applyPrefs() {
        mapper.sensitivity = Prefs.sensitivity(prefs)
        mapper.acceleration = Prefs.acceleration(prefs)
        mapper.invertY = Prefs.invertY(prefs)
        smoother.tauMs = Prefs.tauMs(prefs)
        smoother.extrapolate = Prefs.extrapolate(prefs)
        readX = Prefs.readX(prefs)
        readY = Prefs.readY(prefs)
        readingMode = Prefs.readingMode(prefs)
        detector.dragEnabled = !readingMode
        view?.cursorVisible = !readingMode
    }

    override fun onSharedPreferenceChanged(sp: SharedPreferences?, key: String?) = applyPrefs()

    // ---- Eventos da S Pen (main thread) ----

    private fun onMotion(dx: Float, dy: Float) {
        val now = System.nanoTime()
        val eventDt = if (lastEventNanos == 0L) 0f else (now - lastEventNanos) / 1e9f
        lastEventNanos = now
        if (readingMode) return
        val beforeX = smoother.targetX
        val beforeY = smoother.targetY
        smoother.onMove(mapper.mapX(dx, dy), mapper.mapY(dx, dy), eventDt)
        detector.onMove(smoother.targetX - beforeX, smoother.targetY - beforeY)
        ensureFrame()
    }

    private fun onButton(pressed: Boolean) {
        val now = SystemClock.uptimeMillis()
        if (pressed) {
            downX = smoother.x; downY = smoother.y
            detector.onDown(now)
        } else {
            if (!detector.isDragging) { clickX = downX; clickY = downY }
            detector.onUp(now)
        }
        ensureFrame()
    }

    // ---- Animação por frame ----

    private fun ensureFrame() {
        if (frameScheduled || view == null) return
        frameScheduled = true
        lastFrameNanos = 0L
        Choreographer.getInstance().postFrameCallback(this)
    }

    override fun doFrame(frameTimeNanos: Long) {
        val dt = if (lastFrameNanos == 0L) 1f / 60f
        else ((frameTimeNanos - lastFrameNanos) / 1e9f).coerceIn(0f, 0.1f)
        lastFrameNanos = frameTimeNanos

        smoother.step(dt)
        detector.tick(SystemClock.uptimeMillis())
        view?.update(smoother.x, smoother.y, detector.isPressed)

        val busy = !smoother.isSettled || detector.isPressed || detector.hasPendingClick || dragActive
        if (busy && view != null) {
            Choreographer.getInstance().postFrameCallback(this)
        } else {
            frameScheduled = false
        }
    }

    // ---- Ações do botão ----

    override fun onClick() {
        if (readingMode) tap(screenW * readX / 100f, screenH * readY / 100f)
        else tap(clickX, clickY)
    }

    override fun onDoubleClick() {
        val reading = !readingMode
        prefs.edit().putBoolean(Prefs.READING_MODE, reading).apply()
        Toast.makeText(
            this,
            if (reading) R.string.mode_reading else R.string.mode_cursor,
            Toast.LENGTH_SHORT,
        ).show()
    }

    private fun tap(x: Float, y: Float) {
        val path = Path().apply { moveTo(clampX(x), clampY(y)) }
        val gesture = GestureDescription.Builder()
            .addStroke(StrokeDescription(path, 0, TAP_MS))
            .build()
        dispatchGesture(gesture, null, null)
    }

    override fun onDragStart() {
        if (dragActive) return
        dragActive = true
        dragEndRequested = false
        strokeX = clampX(downX); strokeY = clampY(downY)
        // Primeiro segmento: encosta o "dedo" no ponto inicial e mantém o toque aberto.
        val path = Path().apply { moveTo(strokeX, strokeY); lineTo(strokeX, strokeY) }
        dispatchSegment(StrokeDescription(path, 0, DRAG_DOWN_MS, true))
    }

    override fun onDragEnd() {
        if (!dragActive) return
        dragEndRequested = true
        if (!segmentInFlight) nextSegment()
    }

    private fun nextSegment() {
        val prev = stroke ?: return resetDrag()
        val end = dragEndRequested
        val toX = clampX(smoother.x)
        val toY = clampY(smoother.y)
        val path = Path().apply { moveTo(strokeX, strokeY); lineTo(toX, toY) }
        strokeX = toX; strokeY = toY
        dispatchSegment(prev.continueStroke(path, 0, DRAG_SEGMENT_MS, !end), last = end)
    }

    private fun dispatchSegment(s: StrokeDescription, last: Boolean = false) {
        stroke = s
        segmentInFlight = true
        val ok = dispatchGesture(
            GestureDescription.Builder().addStroke(s).build(),
            object : GestureResultCallback() {
                override fun onCompleted(g: GestureDescription?) {
                    segmentInFlight = false
                    if (last || !dragActive) resetDrag() else nextSegment()
                }

                override fun onCancelled(g: GestureDescription?) {
                    segmentInFlight = false
                    resetDrag()
                }
            },
            null,
        )
        if (!ok) { segmentInFlight = false; resetDrag() }
    }

    private fun resetDrag() {
        dragActive = false
        dragEndRequested = false
        stroke = null
    }

    private fun clampX(x: Float) = x.coerceIn(0f, screenW - 1f)
    private fun clampY(y: Float) = y.coerceIn(0f, screenH - 1f)

    private companion object {
        const val TAP_MS = 50L
        const val DRAG_DOWN_MS = 40L
        const val DRAG_SEGMENT_MS = 30L
    }
}
