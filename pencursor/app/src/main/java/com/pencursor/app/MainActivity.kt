package com.pencursor.app

import android.app.Activity
import android.content.Intent
import android.content.SharedPreferences
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.SeekBar
import android.widget.Spinner
import android.widget.Switch
import android.widget.TextView
import kotlin.math.roundToInt

class MainActivity : Activity(), SharedPreferences.OnSharedPreferenceChangeListener {

    private lateinit var prefs: SharedPreferences
    private lateinit var status: TextView
    private lateinit var mode: TextView
    private lateinit var preset: Spinner
    private lateinit var seekReadX: SeekBar
    private lateinit var seekReadY: SeekBar
    private var applyingPreset = false

    private val statusListener: (PenStatus.State) -> Unit = { showStatus() }

    // Presets do toque no modo leitura: (x%, y%); o último item é "Personalizado".
    private val presets = listOf(92 to 50, 8 to 50, 50 to 50)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        prefs = Prefs.of(this)
        status = findViewById(R.id.status)
        mode = findViewById(R.id.mode)

        findViewById<Button>(R.id.btnAccessibility).setOnClickListener {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }

        // Sensibilidade 0.2..5.0 (passo 0.1), aceleração 0..2 (passo 0.1), tau 5..150 ms.
        bindFloat(R.id.seekSens, R.id.lblSens, R.string.lbl_sens, Prefs.SENSITIVITY,
            Prefs.sensitivity(prefs), min = 0.2f, step = 0.1f, steps = 48, fmt = "%.1fx")
        bindFloat(R.id.seekAccel, R.id.lblAccel, R.string.lbl_accel, Prefs.ACCELERATION,
            Prefs.acceleration(prefs), min = 0f, step = 0.1f, steps = 20, fmt = "%.1f")
        bindFloat(R.id.seekTau, R.id.lblTau, R.string.lbl_tau, Prefs.TAU_MS,
            Prefs.tauMs(prefs), min = 5f, step = 5f, steps = 29, fmt = "%.0f ms")

        bindSwitch(R.id.swExtrapolate, Prefs.EXTRAPOLATE, Prefs.extrapolate(prefs))
        bindSwitch(R.id.swInvertY, Prefs.INVERT_Y, Prefs.invertY(prefs))

        seekReadX = bindPercent(R.id.seekReadX, R.id.lblReadX, R.string.lbl_read_x, Prefs.READ_X, Prefs.readX(prefs))
        seekReadY = bindPercent(R.id.seekReadY, R.id.lblReadY, R.string.lbl_read_y, Prefs.READ_Y, Prefs.readY(prefs))

        preset = findViewById(R.id.preset)
        preset.adapter = ArrayAdapter.createFromResource(
            this, R.array.read_presets, android.R.layout.simple_spinner_dropdown_item)
        preset.setSelection(presetIndex(), false)
        preset.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(p: AdapterView<*>?, v: View?, pos: Int, id: Long) {
                val (x, y) = presets.getOrNull(pos) ?: return
                applyingPreset = true
                seekReadX.progress = x
                seekReadY.progress = y
                applyingPreset = false
            }

            override fun onNothingSelected(p: AdapterView<*>?) = Unit
        }
    }

    override fun onResume() {
        super.onResume()
        PenStatus.listeners += statusListener
        prefs.registerOnSharedPreferenceChangeListener(this)
        showStatus()
    }

    override fun onPause() {
        PenStatus.listeners -= statusListener
        prefs.unregisterOnSharedPreferenceChangeListener(this)
        super.onPause()
    }

    override fun onSharedPreferenceChanged(sp: SharedPreferences?, key: String?) {
        if (key == Prefs.READING_MODE) showStatus()
    }

    private fun showStatus() {
        status.text = getString(R.string.status_fmt, getString(PenStatus.state.label))
        mode.text = getString(
            R.string.mode_fmt,
            getString(if (Prefs.readingMode(prefs)) R.string.mode_reading else R.string.mode_cursor),
        )
    }

    private fun presetIndex(): Int {
        val i = presets.indexOf(Prefs.readX(prefs) to Prefs.readY(prefs))
        return if (i >= 0) i else presets.size
    }

    private fun bindFloat(
        seekId: Int, labelId: Int, labelRes: Int, key: String,
        value: Float, min: Float, step: Float, steps: Int, fmt: String,
    ) {
        val seek = findViewById<SeekBar>(seekId)
        val label = findViewById<TextView>(labelId)
        fun show(v: Float) { label.text = getString(labelRes, String.format(fmt, v)) }
        seek.max = steps
        seek.progress = ((value - min) / step).roundToInt().coerceIn(0, steps)
        show(min + seek.progress * step)
        seek.setOnSeekBarChangeListener(object : SimpleSeekListener() {
            override fun onProgressChanged(s: SeekBar?, progress: Int, fromUser: Boolean) {
                val v = min + progress * step
                show(v)
                prefs.edit().putFloat(key, v).apply()
            }
        })
    }

    private fun bindPercent(seekId: Int, labelId: Int, labelRes: Int, key: String, value: Int): SeekBar {
        val seek = findViewById<SeekBar>(seekId)
        val label = findViewById<TextView>(labelId)
        seek.max = 100
        seek.progress = value
        label.text = getString(labelRes, value)
        seek.setOnSeekBarChangeListener(object : SimpleSeekListener() {
            override fun onProgressChanged(s: SeekBar?, progress: Int, fromUser: Boolean) {
                label.text = getString(labelRes, progress)
                prefs.edit().putInt(key, progress).apply()
                if (!applyingPreset) preset.setSelection(presetIndex(), false)
            }
        })
        return seek
    }

    private fun bindSwitch(id: Int, key: String, value: Boolean) {
        val sw = findViewById<Switch>(id)
        sw.isChecked = value
        sw.setOnCheckedChangeListener { _, checked -> prefs.edit().putBoolean(key, checked).apply() }
    }

    private abstract class SimpleSeekListener : SeekBar.OnSeekBarChangeListener {
        override fun onStartTrackingTouch(s: SeekBar?) = Unit
        override fun onStopTrackingTouch(s: SeekBar?) = Unit
    }
}
