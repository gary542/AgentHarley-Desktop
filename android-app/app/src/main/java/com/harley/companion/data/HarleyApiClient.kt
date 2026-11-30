package com.harley.companion.data

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.TimeUnit
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Shared reactive state holder synchronized between MainActivity UI,
 * HarleyPushService (background WebSocket), and FirewallActionReceiver.
 */
object HarleySessionStore {
    private val _connectionState = MutableStateFlow(SocketConnectionState.DISCONNECTED)
    val connectionState: StateFlow<SocketConnectionState> = _connectionState.asStateFlow()

    private val _messages = MutableStateFlow<List<PushMessage>>(emptyList())
    val messages: StateFlow<List<PushMessage>> = _messages.asStateFlow()

    private val _approvals = MutableStateFlow<List<FirewallApproval>>(emptyList())
    val approvals: StateFlow<List<FirewallApproval>> = _approvals.asStateFlow()

    private val _lastBanner = MutableStateFlow<PushMessage?>(null)
    val lastBanner: StateFlow<PushMessage?> = _lastBanner.asStateFlow()

    fun updateConnectionState(state: SocketConnectionState) {
        _connectionState.value = state
    }

    fun appendMessage(msg: PushMessage) {
        val normalized = if (msg.id.isBlank()) {
            msg.copy(id = "msg_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(6)}")
        } else msg

        _messages.update { existing ->
            val filtered = existing.filterNot { it.id == normalized.id }
            (listOf(normalized) + filtered).sortedByDescending { it.timestamp }.take(150)
        }
        if (!normalized.fromUser) {
            _lastBanner.value = normalized
        }
    }

    fun replaceMessages(items: List<PushMessage>) {
        _messages.update { existing ->
            val userLocal = existing.filter { it.fromUser }
            val merged = (items + userLocal).associateBy { it.id.ifBlank { "${it.timestamp}_${it.title}" } }
            merged.values.sortedByDescending { it.timestamp }.take(150)
        }
    }

    fun upsertApproval(approval: FirewallApproval) {
        if (approval.id.isBlank()) return
        _approvals.update { existing ->
            val filtered = existing.filterNot { it.id == approval.id }
            (listOf(approval) + filtered).sortedByDescending { it.requestedAt }
        }
    }

    fun replaceApprovals(items: List<FirewallApproval>) {
        _approvals.value = items.sortedByDescending { it.requestedAt }
    }

    fun markApprovalDecided(id: String, approved: Boolean) {
        _approvals.update { list ->
            list.map { item ->
                if (item.id == id) {
                    item.copy(status = if (approved) "approved" else "denied")
                } else item
            }
        }
    }

    fun dismissBanner() {
        _lastBanner.value = null
    }
}

/**
 * Authenticated, HMAC-SHA256-signed REST client for Harley Desktop Gateway.
 * Persists pairing token & signing secret inside AndroidX EncryptedSharedPreferences.
 */
class HarleyApiClient(private val context: Context) {

    companion object {
        private const val TAG = "HarleyApiClient"
        private const val PREFS_NAME = "harley_secure_prefs"
        private const val KEY_HOST = "gateway_host"
        private const val KEY_PORT = "gateway_port"
        private const val KEY_TLS = "gateway_tls"
        private const val KEY_TOKEN = "device_token"
        private const val KEY_SECRET = "hmac_secret"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_DEVICE_NAME = "device_name"
        private const val KEY_FINGERPRINT = "security_fingerprint"
        private const val KEY_PAIRED_AT = "paired_at"

        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
    }

    val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
        coerceInputValues = true
    }

    val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .writeTimeout(45, TimeUnit.SECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private val securePrefs: SharedPreferences by lazy {
        try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (e: Exception) {
            Log.w(TAG, "EncryptedSharedPreferences unavailable, falling back to private prefs", e)
            context.getSharedPreferences("${PREFS_NAME}_fallback", Context.MODE_PRIVATE)
        }
    }

    fun loadConfig(): PairingConfig {
        var deviceId = securePrefs.getString(KEY_DEVICE_ID, null)
        if (deviceId.isNullOrBlank()) {
            deviceId = "android_${UUID.randomUUID().toString().replace("-", "").take(12)}"
            securePrefs.edit().putString(KEY_DEVICE_ID, deviceId).apply()
        }
        val defaultName = "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}".trim()
        return PairingConfig(
            host = securePrefs.getString(KEY_HOST, "192.168.1.100") ?: "192.168.1.100",
            port = securePrefs.getInt(KEY_PORT, 4789),
            useTls = securePrefs.getBoolean(KEY_TLS, false),
            token = securePrefs.getString(KEY_TOKEN, "") ?: "",
            hmacSecret = securePrefs.getString(KEY_SECRET, "") ?: "",
            deviceId = deviceId,
            deviceName = securePrefs.getString(KEY_DEVICE_NAME, defaultName) ?: defaultName,
            fingerprint = securePrefs.getString(KEY_FINGERPRINT, "") ?: "",
            pairedAt = securePrefs.getLong(KEY_PAIRED_AT, 0L)
        )
    }

    fun saveConfig(config: PairingConfig) {
        securePrefs.edit()
            .putString(KEY_HOST, config.host.trim())
            .putInt(KEY_PORT, config.port)
            .putBoolean(KEY_TLS, config.useTls)
            .putString(KEY_TOKEN, config.token)
            .putString(KEY_SECRET, config.hmacSecret)
            .putString(KEY_DEVICE_ID, config.deviceId)
            .putString(KEY_DEVICE_NAME, config.deviceName)
            .putString(KEY_FINGERPRINT, config.fingerprint)
            .putLong(KEY_PAIRED_AT, config.pairedAt)
            .apply()
    }

    fun clearPairing() {
        val current = loadConfig()
        saveConfig(
            current.copy(
                token = "",
                hmacSecret = "",
                fingerprint = "",
                pairedAt = 0L
            )
        )
        HarleySessionStore.updateConnectionState(SocketConnectionState.DISCONNECTED)
    }

    /**
     * Computes HMAC-SHA256 signature over "<timestamp>.<method>.<path>.<bodySha256>"
     * matching Harley's security.md signed companion protocol.
     */
    fun computeHmacSignature(
        secret: String,
        timestamp: String,
        method: String,
        path: String,
        bodyBytes: ByteArray
    ): String {
        val bodyHash = sha256Hex(bodyBytes)
        val canonical = "$timestamp.${method.uppercase()}.$path.$bodyHash"
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal(canonical.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }

    fun computeFingerprint(token: String, host: String): String {
        val digest = sha256Hex("$host|$token".toByteArray(Charsets.UTF_8))
        return digest.take(24).chunked(4).joinToString(":").uppercase()
    }

    private fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun Request.Builder.withHarleyAuth(
        config: PairingConfig,
        method: String,
        path: String,
        bodyBytes: ByteArray
    ): Request.Builder {
        val ts = System.currentTimeMillis().toString()
        header("X-Harley-Timestamp", ts)
        header("X-Harley-Device-Id", config.deviceId)
        header("X-Harley-Client", "harley-android-apk/1.0.0")
        if (config.token.isNotBlank()) {
            header("Authorization", "Bearer ${config.token}")
        }
        val secret = config.hmacSecret.ifBlank { config.token }
        if (secret.isNotBlank()) {
            val sig = computeHmacSignature(secret, ts, method, path, bodyBytes)
            header("X-Harley-Signature", sig)
        }
        return this
    }

    suspend fun checkHealth(
        hostOverride: String? = null,
        portOverride: Int? = null,
        useTlsOverride: Boolean? = null
    ): GatewayHealth = withContext(Dispatchers.IO) {
        val base = loadConfig().let { cfg ->
            cfg.copy(
                host = hostOverride ?: cfg.host,
                port = portOverride ?: cfg.port,
                useTls = useTlsOverride ?: cfg.useTls
            )
        }
        val path = "/api/health"
        val start = System.currentTimeMillis()
        try {
            val request = Request.Builder()
                .url("${base.baseHttpUrl()}$path")
                .get()
                .withHarleyAuth(base, "GET", path, ByteArray(0))
                .build()

            httpClient.newCall(request).execute().use { response ->
                val latency = System.currentTimeMillis() - start
                val bodyStr = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    return@withContext GatewayHealth(
                        ok = false,
                        status = "http_${response.code}",
                        latencyMs = latency,
                        error = "HTTP ${response.code}"
                    )
                }
                val root = runCatching { json.parseToJsonElement(bodyStr).jsonObject }.getOrNull()
                GatewayHealth(
                    ok = true,
                    status = root?.get("status")?.jsonPrimitive?.contentOrNull ?: "online",
                    version = root?.get("version")?.jsonPrimitive?.contentOrNull ?: "1.0.0",
                    latencyMs = latency,
                    firewallActive = root?.get("firewall")?.jsonPrimitive?.contentOrNull != "disabled",
                    bridgeConnected = root?.get("bridgeConnected")?.jsonPrimitive?.contentOrNull == "true"
                )
            }
        } catch (e: Exception) {
            GatewayHealth(
                ok = false,
                status = "unreachable",
                latencyMs = System.currentTimeMillis() - start,
                error = e.message ?: "Connection failed"
            )
        }
    }

    suspend fun pairDevice(
        host: String,
        port: Int,
        code: String,
        useTls: Boolean = false,
        qrPayload: String? = null
    ): Result<PairingConfig> = withContext(Dispatchers.IO) {
        runCatching {
            val current = loadConfig().copy(host = host.trim(), port = port, useTls = useTls)
            val path = "/api/mobile/pair"
            val payload = PairingRequest(
                code = code.trim(),
                deviceName = current.deviceName,
                deviceId = current.deviceId,
                platform = "android",
                qrPayload = qrPayload
            )
            val bodyStr = json.encodeToString(payload)
            val bodyBytes = bodyStr.toByteArray(Charsets.UTF_8)

            val request = Request.Builder()
                .url("${current.baseHttpUrl()}$path")
                .post(bodyStr.toRequestBody(JSON_MEDIA_TYPE))
                .withHarleyAuth(current, "POST", path, bodyBytes)
                .build()

            httpClient.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    error("Pairing rejected (HTTP ${response.code}): ${raw.take(180)}")
                }
                val parsed = json.decodeFromString<PairingResponse>(raw)
                val token = parsed.resolvedToken()
                if (token.isBlank()) {
                    error(parsed.message ?: "Gateway returned empty device token")
                }
                val secret = parsed.resolvedSecret()
                val fp = parsed.resolvedFingerprint().ifBlank { computeFingerprint(token, current.host) }
                val updated = current.copy(
                    token = token,
                    hmacSecret = secret,
                    deviceId = parsed.deviceId.ifBlank { current.deviceId },
                    fingerprint = fp,
                    pairedAt = System.currentTimeMillis()
                )
                saveConfig(updated)
                updated
            }
        }
    }

    /**
     * Uploads an AAC/M4A voice note (JSON base64 payload compatible with Harley Gateway
     * zero-dep mobile-relay.mjs) OR a quick text command transcript.
     */
    suspend fun sendVoiceNote(
        audioBase64: String? = null,
        mimeType: String = "audio/mp4",
        durationMs: Long = 0L,
        transcript: String? = null
    ): Result<VoiceNoteResponse> = withContext(Dispatchers.IO) {
        runCatching {
            val config = loadConfig()
            require(config.isPaired) { "Device is not paired with Harley Desktop Gateway" }
            val path = "/api/mobile/voice-note"
            val payload = VoiceNotePayload(
                audioBase64 = audioBase64,
                mimeType = mimeType,
                durationMs = durationMs,
                transcript = transcript,
                deviceId = config.deviceId
            )
            val bodyStr = json.encodeToString(payload)
            val bodyBytes = bodyStr.toByteArray(Charsets.UTF_8)

            val request = Request.Builder()
                .url("${config.baseHttpUrl()}$path")
                .post(bodyStr.toRequestBody(JSON_MEDIA_TYPE))
                .withHarleyAuth(config, "POST", path, bodyBytes)
                .build()

            httpClient.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    error("Voice upload failed (HTTP ${response.code}): ${raw.take(180)}")
                }
                runCatching { json.decodeFromString<VoiceNoteResponse>(raw) }
                    .getOrElse { VoiceNoteResponse(ok = true, message = raw.take(160)) }
            }
        }
    }

    /**
     * Multipart upload alternative for large raw AAC/M4A voice files.
     */
    suspend fun uploadVoiceNoteMultipart(
        audioFile: File,
        durationMs: Long,
        transcript: String? = null
    ): Result<VoiceNoteResponse> = withContext(Dispatchers.IO) {
        runCatching {
            val config = loadConfig()
            require(config.isPaired) { "Device is not paired with Harley Desktop Gateway" }
            val path = "/api/mobile/voice-note"
            val multipart = MultipartBody.Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart(
                    "audio",
                    audioFile.name,
                    audioFile.asRequestBody("audio/mp4".toMediaType())
                )
                .addFormDataPart("mimeType", "audio/mp4")
                .addFormDataPart("durationMs", durationMs.toString())
                .addFormDataPart("deviceId", config.deviceId)
                .apply {
                    if (!transcript.isNullOrBlank()) {
                        addFormDataPart("transcript", transcript)
                    }
                }
                .build()

            val fileBytes = audioFile.readBytes()
            val request = Request.Builder()
                .url("${config.baseHttpUrl()}$path")
                .post(multipart)
                .withHarleyAuth(config, "POST", path, fileBytes)
                .build()

            httpClient.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    error("Multipart upload failed (HTTP ${response.code}): ${raw.take(180)}")
                }
                runCatching { json.decodeFromString<VoiceNoteResponse>(raw) }
                    .getOrElse { VoiceNoteResponse(ok = true, message = raw.take(160)) }
            }
        }
    }

    suspend fun fetchMessages(): Result<List<PushMessage>> = withContext(Dispatchers.IO) {
        runCatching {
            val config = loadConfig()
            if (!config.isPaired) return@runCatching emptyList()
            val path = "/api/mobile/messages"
            val request = Request.Builder()
                .url("${config.baseHttpUrl()}$path")
                .get()
                .withHarleyAuth(config, "GET", path, ByteArray(0))
                .build()

            httpClient.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    error("Failed to fetch messages (HTTP ${response.code})")
                }
                val parsed = parseMessagesFlexible(raw)
                HarleySessionStore.replaceMessages(parsed)
                parsed
            }
        }
    }

    suspend fun fetchApprovals(): Result<List<FirewallApproval>> = withContext(Dispatchers.IO) {
        runCatching {
            val config = loadConfig()
            if (!config.isPaired) return@runCatching emptyList()
            val path = "/api/firewall/approvals"
            val request = Request.Builder()
                .url("${config.baseHttpUrl()}$path")
                .get()
                .withHarleyAuth(config, "GET", path, ByteArray(0))
                .build()

            httpClient.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    error("Failed to fetch approvals (HTTP ${response.code})")
                }
                val parsed = parseApprovalsFlexible(raw)
                HarleySessionStore.replaceApprovals(parsed)
                parsed
            }
        }
    }

    suspend fun submitFirewallDecision(
        approvalId: String,
        approved: Boolean,
        reason: String = ""
    ): Result<FirewallDecisionResponse> = withContext(Dispatchers.IO) {
        runCatching {
            val config = loadConfig()
            require(config.isPaired) { "Device is not paired" }
            val path = "/api/firewall/approvals/$approvalId/decision"
            val payload = FirewallDecisionRequest(
                decision = if (approved) "approve" else "deny",
                approved = approved,
                reason = reason.ifBlank { if (approved) "Approved on Android Companion" else "Denied on Android Companion" }
            )
            val bodyStr = json.encodeToString(payload)
            val bodyBytes = bodyStr.toByteArray(Charsets.UTF_8)

            val request = Request.Builder()
                .url("${config.baseHttpUrl()}$path")
                .post(bodyStr.toRequestBody(JSON_MEDIA_TYPE))
                .withHarleyAuth(config, "POST", path, bodyBytes)
                .build()

            httpClient.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    error("Decision failed (HTTP ${response.code}): ${raw.take(160)}")
                }
                HarleySessionStore.markApprovalDecided(approvalId, approved)
                runCatching { json.decodeFromString<FirewallDecisionResponse>(raw) }
                    .getOrElse { FirewallDecisionResponse(ok = true, id = approvalId, status = if (approved) "approved" else "denied") }
            }
        }
    }

    suspend fun triggerPushTest(): Result<Boolean> = withContext(Dispatchers.IO) {
        runCatching {
            val config = loadConfig()
            require(config.isPaired) { "Pair device first" }
            val path = "/api/mobile/push-test"
            val bodyStr = """{"deviceId":"${config.deviceId}","source":"android"}"""
            val request = Request.Builder()
                .url("${config.baseHttpUrl()}$path")
                .post(bodyStr.toRequestBody(JSON_MEDIA_TYPE))
                .withHarleyAuth(config, "POST", path, bodyStr.toByteArray(Charsets.UTF_8))
                .build()
            httpClient.newCall(request).execute().use { it.isSuccessful }
        }
    }

    /**
     * Parses incoming WebSocket / REST push frames flexibly whether fields are top-level
     * or nested inside `payload` / `data`.
     */
    fun parsePushEvent(rawJson: String): PushMessage? {
        return runCatching {
            val root = json.parseToJsonElement(rawJson).jsonObject
            parsePushObject(root)
        }.getOrNull()
    }

    private fun parseMessagesFlexible(rawJson: String): List<PushMessage> {
        val elem = json.parseToJsonElement(rawJson)
        val array: JsonArray = when (elem) {
            is JsonArray -> elem
            is JsonObject -> elem["messages"]?.jsonArray ?: elem["items"]?.jsonArray ?: return emptyList()
            else -> return emptyList()
        }
        return array.mapNotNull { runCatching { parsePushObject(it.jsonObject) }.getOrNull() }
    }

    private fun parseEpochMillis(raw: JsonPrimitive?): Long? {
        if (raw == null) return null
        raw.longOrNull?.let { return it }
        val text = raw.contentOrNull?.trim() ?: return null
        text.toLongOrNull()?.let { return it }
        return runCatching { java.time.Instant.parse(text).toEpochMilli() }.getOrNull()
    }

    private fun parsePushObject(root: JsonObject): PushMessage {
        val nested = (root["payload"] as? JsonObject) ?: (root["data"] as? JsonObject)
        fun str(key: String): String? =
            (root[key] as? JsonPrimitive)?.contentOrNull
                ?: (nested?.get(key) as? JsonPrimitive)?.contentOrNull
        fun intVal(key: String): Int? =
            (root[key] as? JsonPrimitive)?.intOrNull
                ?: (nested?.get(key) as? JsonPrimitive)?.intOrNull
        fun timeVal(key: String): Long? =
            parseEpochMillis(root[key] as? JsonPrimitive)
                ?: parseEpochMillis(nested?.get(key) as? JsonPrimitive)

        val type = str("type") ?: str("event") ?: "info"
        val title = str("title") ?: when (type) {
            "approval_required", "firewall_alert" -> "Harley Firewall Alert"
            "task_completed" -> "Task Completed"
            "task_started" -> "Harley Started Task"
            "task_progress" -> "Task Progress"
            "voice_received" -> "Voice Note Received"
            else -> "Harley Update"
        }
        return PushMessage(
            id = str("id") ?: "evt_${System.currentTimeMillis()}",
            type = type,
            title = title,
            body = str("body") ?: str("text") ?: "",
            message = str("message") ?: "",
            summary = str("summary") ?: "",
            taskId = str("taskId"),
            approvalId = str("approvalId") ?: if (type == "approval_required") str("id") else null,
            threatScore = intVal("threatScore") ?: intVal("riskScore"),
            action = str("action") ?: str("tool"),
            reason = str("reason"),
            timestamp = timeVal("timestamp") ?: System.currentTimeMillis(),
            fromUser = str("direction") == "inbound" || str("role") == "user"
        )
    }

    private fun parseApprovalsFlexible(rawJson: String): List<FirewallApproval> {
        val elem = json.parseToJsonElement(rawJson)
        val array: JsonArray = when (elem) {
            is JsonArray -> elem
            is JsonObject -> elem["approvals"]?.jsonArray ?: elem["pending"]?.jsonArray ?: return emptyList()
            else -> return emptyList()
        }
        return array.mapNotNull { item ->
            runCatching {
                val obj = item.jsonObject
                val actionObj = obj["action"] as? JsonObject
                fun s(key: String): String = (obj[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
                fun actStr(key: String): String = (actionObj?.get(key) as? JsonPrimitive)?.contentOrNull.orEmpty()

                val reasonsJoined = (obj["reasons"] as? JsonArray)
                    ?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.takeIf { str -> str.isNotBlank() } }
                    ?.joinToString("; ")
                    .orEmpty()

                val score = (obj["threatScore"] as? JsonPrimitive)?.intOrNull
                    ?: (obj["riskScore"] as? JsonPrimitive)?.intOrNull
                    ?: 65

                val resolvedTool = s("tool")
                    .ifBlank { s("toolName") }
                    .ifBlank { actStr("toolName") }
                    .ifBlank { actStr("tool") }

                val resolvedAction = s("action")
                    .ifBlank { resolvedTool }
                    .ifBlank { actStr("type") }

                val resolvedTarget = s("target")
                    .ifBlank { s("targetUrl") }
                    .ifBlank { s("url") }
                    .ifBlank { actStr("targetUrl") }
                    .ifBlank { actStr("url") }

                val resolvedReason = s("reason")
                    .ifBlank { reasonsJoined }
                    .ifBlank { s("summary") }

                val resolvedSeverity = s("severity").ifBlank {
                    when {
                        score >= 80 -> "CRITICAL"
                        score >= 50 -> "HIGH"
                        else -> "MEDIUM"
                    }
                }

                FirewallApproval(
                    id = s("id").ifBlank { s("approvalId") },
                    action = resolvedAction,
                    tool = resolvedTool,
                    target = resolvedTarget,
                    reason = resolvedReason,
                    threatScore = score,
                    severity = resolvedSeverity,
                    status = s("status").ifBlank { "pending" },
                    requestedAt = parseEpochMillis(obj["requestedAt"] as? JsonPrimitive)
                        ?: parseEpochMillis(obj["createdAt"] as? JsonPrimitive)
                        ?: parseEpochMillis(obj["timestamp"] as? JsonPrimitive)
                        ?: System.currentTimeMillis(),
                    source = s("source").ifBlank { actStr("source") }.ifBlank { "agent" }
                )
            }.getOrNull()
        }
    }
}
