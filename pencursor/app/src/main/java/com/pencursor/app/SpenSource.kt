package com.pencursor.app

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.samsung.android.sdk.penremote.AirMotionEvent
import com.samsung.android.sdk.penremote.ButtonEvent
import com.samsung.android.sdk.penremote.SpenRemote
import com.samsung.android.sdk.penremote.SpenUnit
import com.samsung.android.sdk.penremote.SpenUnitManager

/** Conexão com a S Pen via S Pen Remote SDK. Callbacks sempre na main thread. */
class SpenSource(
    private val context: Context,
    private val onMotion: (dx: Float, dy: Float) -> Unit,
    private val onButton: (pressed: Boolean) -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private var manager: SpenUnitManager? = null
    private var stopped = false
    private val retry = Runnable { connect() }

    fun connect() {
        if (stopped) return
        try {
            val remote = SpenRemote.getInstance()
            if (!remote.isFeatureEnabled(SpenRemote.FEATURE_TYPE_AIR_MOTION) ||
                !remote.isFeatureEnabled(SpenRemote.FEATURE_TYPE_BUTTON)
            ) {
                PenStatus.state = PenStatus.State.UNSUPPORTED
                return
            }
            if (remote.isConnected) remote.disconnect(context)
            PenStatus.state = PenStatus.State.CONNECTING
            remote.setConnectionStateChangeListener { state ->
                main.post {
                    if (stopped) return@post
                    if (state == SpenRemote.State.CONNECTED) {
                        PenStatus.state = PenStatus.State.CONNECTED
                    } else {
                        manager = null
                        PenStatus.state = PenStatus.State.DISCONNECTED
                        scheduleRetry()
                    }
                }
            }
            remote.connect(context, object : SpenRemote.ConnectionResultCallback {
                override fun onSuccess(spenUnitManager: SpenUnitManager) {
                    main.post { if (!stopped) register(spenUnitManager) }
                }

                override fun onFailure(cause: Int) {
                    main.post {
                        if (stopped) return@post
                        Log.w(TAG, "connect failed: $cause")
                        if (cause == SpenRemote.Error.UNSUPPORTED_DEVICE) {
                            PenStatus.state = PenStatus.State.UNSUPPORTED
                        } else {
                            PenStatus.state = PenStatus.State.FAILED
                            scheduleRetry()
                        }
                    }
                }
            })
        } catch (e: LinkageError) {
            // APK montado sem o .aar da Samsung.
            PenStatus.state = PenStatus.State.SDK_MISSING
        } catch (e: Exception) {
            Log.w(TAG, "connect error", e)
            PenStatus.state = PenStatus.State.FAILED
            scheduleRetry()
        }
    }

    private fun register(mgr: SpenUnitManager) {
        manager = mgr
        mgr.registerSpenEventListener({ ev ->
            val pressed = ButtonEvent(ev).action == ButtonEvent.ACTION_DOWN
            main.post { onButton(pressed) }
        }, mgr.getUnit(SpenUnit.TYPE_BUTTON))
        mgr.registerSpenEventListener({ ev ->
            val m = AirMotionEvent(ev)
            val dx = m.deltaX
            val dy = m.deltaY
            main.post { onMotion(dx, dy) }
        }, mgr.getUnit(SpenUnit.TYPE_AIR_MOTION))
        PenStatus.state = PenStatus.State.CONNECTED
    }

    private fun scheduleRetry() {
        main.removeCallbacks(retry)
        main.postDelayed(retry, RETRY_MS)
    }

    fun disconnect() {
        stopped = true
        main.removeCallbacks(retry)
        try {
            manager?.let {
                it.unregisterSpenEventListener(it.getUnit(SpenUnit.TYPE_BUTTON))
                it.unregisterSpenEventListener(it.getUnit(SpenUnit.TYPE_AIR_MOTION))
            }
            val remote = SpenRemote.getInstance()
            remote.setConnectionStateChangeListener(null)
            remote.disconnect(context)
        } catch (e: LinkageError) {
        } catch (e: Exception) {
            Log.w(TAG, "disconnect error", e)
        }
        manager = null
    }

    private companion object {
        const val TAG = "PenCursor"
        const val RETRY_MS = 5000L
    }
}
