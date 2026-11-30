package com.harley.companion.audio

import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import android.util.Base64
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.File
import kotlin.math.min
import kotlin.math.sqrt

data class RecordedVoiceNote(
    val file: File,
    val base64Audio: String,
    val mimeType: String = "audio/mp4",
    val durationMs: Long
)

/**
 * Records compressed AAC/M4A voice notes via Android MediaRecorder and emits
 * real-time normalized amplitude & waveform samples for the molten-amber visualizer.
 */
class VoiceRecorderManager(
    private val context: Context,
    private val scope: CoroutineScope
) {
    companion object {
        private const val TAG = "VoiceRecorderManager"
        private const val WAVEFORM_BARS = 32
        private const val POLL_INTERVAL_MS = 50L
    }

    private var recorder: MediaRecorder? = null
    private var outputFile: File? = null
    private var startedAtMs: Long = 0L
    private var meterJob: Job? = null

    private val _isRecording = MutableStateFlow(false)
    val isRecording: StateFlow<Boolean> = _isRecording.asStateFlow()

    private val _amplitude = MutableStateFlow(0f)
    val amplitude: StateFlow<Float> = _amplitude.asStateFlow()

    private val _waveform = MutableStateFlow(List(WAVEFORM_BARS) { 0.08f })
    val waveform: StateFlow<List<Float>> = _waveform.asStateFlow()

    private val _durationMs = MutableStateFlow(0L)
    val durationMs: StateFlow<Long> = _durationMs.asStateFlow()

    @Suppress("DEPRECATION")
    fun startRecording(): Result<File> = runCatching {
        stopInternal(deleteFile = true)

        val dir = File(context.cacheDir, "harley_voice_notes").apply { mkdirs() }
        val file = File(dir, "voice_${System.currentTimeMillis()}.m4a")
        outputFile = file

        val mediaRecorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            MediaRecorder(context)
        } else {
            MediaRecorder()
        }

        mediaRecorder.apply {
            setAudioSource(MediaRecorder.AudioSource.MIC)
            setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            setAudioSamplingRate(44100)
            setAudioEncodingBitRate(128000)
            setOutputFile(file.absolutePath)
            prepare()
            start()
        }

        recorder = mediaRecorder
        startedAtMs = System.currentTimeMillis()
        _isRecording.value = true
        _durationMs.value = 0L
        _waveform.value = List(WAVEFORM_BARS) { 0.1f }

        startAmplitudePolling()
        file
    }.onFailure { err ->
        Log.e(TAG, "Failed to start MediaRecorder", err)
        stopInternal(deleteFile = true)
    }

    fun stopRecording(): Result<RecordedVoiceNote> = runCatching {
        val file = outputFile ?: error("No active voice recording")
        val elapsed = (System.currentTimeMillis() - startedAtMs).coerceAtLeast(250L)

        meterJob?.cancel()
        meterJob = null

        try {
            recorder?.stop()
        } catch (e: RuntimeException) {
            Log.w(TAG, "Recorder stop threw runtime exception (very short clip)", e)
        } finally {
            recorder?.reset()
            recorder?.release()
            recorder = null
            _isRecording.value = false
            _amplitude.value = 0f
            _waveform.value = List(WAVEFORM_BARS) { 0.08f }
        }

        require(file.exists() && file.length() > 0L) { "Recorded audio file is empty" }
        val bytes = file.readBytes()
        val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)

        RecordedVoiceNote(
            file = file,
            base64Audio = encoded,
            mimeType = "audio/mp4",
            durationMs = elapsed
        )
    }

    fun cancelRecording() {
        stopInternal(deleteFile = true)
    }

    fun release() {
        stopInternal(deleteFile = false)
    }

    private fun startAmplitudePolling() {
        meterJob?.cancel()
        meterJob = scope.launch(Dispatchers.Default) {
            while (isActive && _isRecording.value) {
                val rawAmp = runCatching { recorder?.maxAmplitude ?: 0 }.getOrDefault(0)
                // Perceptual sqrt scaling gives smooth, responsive molten-amber bars
                val normalized = sqrt(min(rawAmp / 32767f, 1f)).coerceIn(0.06f, 1f)
                _amplitude.value = normalized
                _durationMs.value = (System.currentTimeMillis() - startedAtMs).coerceAtLeast(0L)
                _waveform.value = _waveform.value.drop(1) + normalized
                delay(POLL_INTERVAL_MS)
            }
        }
    }

    private fun stopInternal(deleteFile: Boolean) {
        meterJob?.cancel()
        meterJob = null
        runCatching { recorder?.stop() }
        runCatching { recorder?.reset() }
        runCatching { recorder?.release() }
        recorder = null
        _isRecording.value = false
        _amplitude.value = 0f
        _durationMs.value = 0L
        _waveform.value = List(WAVEFORM_BARS) { 0.08f }
        if (deleteFile) {
            outputFile?.delete()
            outputFile = null
        }
    }
}
