package com.harley.companion.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class PairingRequest(
    val code: String,
    val deviceName: String,
    val deviceId: String,
    val platform: String = "android",
    val qrPayload: String? = null
)

@Serializable
data class PairingResponse(
    val ok: Boolean = true,
    val token: String = "",
    val deviceToken: String = "",
    val deviceId: String = "",
    val hmacSecret: String = "",
    val secret: String = "",
    val fingerprint: String = "",
    val securityFingerprint: String = "",
    val gatewayVersion: String = "1.0.0",
    val message: String? = null
) {
    fun resolvedToken(): String = token.ifBlank { deviceToken }
    fun resolvedSecret(): String = hmacSecret.ifBlank { secret }.ifBlank { resolvedToken() }
    fun resolvedFingerprint(): String = fingerprint.ifBlank { securityFingerprint }
}

@Serializable
data class VoiceNotePayload(
    val audioBase64: String? = null,
    val mimeType: String = "audio/mp4",
    val durationMs: Long = 0L,
    val transcript: String? = null,
    val deviceId: String = "",
    val timestamp: Long = System.currentTimeMillis()
)

@Serializable
data class VoiceNoteResponse(
    val ok: Boolean = true,
    val taskId: String = "",
    val transcript: String = "",
    val status: String = "accepted",
    val message: String? = null,
    val error: String? = null
)

@Serializable
data class PushMessage(
    val id: String = "",
    val type: String = "info", // task_started, task_progress, approval_required, task_completed, firewall_alert, info
    val title: String = "Harley",
    val body: String = "",
    val message: String = "",
    val summary: String = "",
    val taskId: String? = null,
    val approvalId: String? = null,
    val threatScore: Int? = null,
    val action: String? = null,
    val reason: String? = null,
    val timestamp: Long = System.currentTimeMillis(),
    val fromUser: Boolean = false
) {
    fun displayBody(): String = when {
        body.isNotBlank() -> body
        message.isNotBlank() -> message
        summary.isNotBlank() -> summary
        else -> reason.orEmpty()
    }
}

@Serializable
data class FirewallApproval(
    val id: String = "",
    val action: String = "",
    val tool: String = "",
    val target: String = "",
    val reason: String = "",
    val threatScore: Int = 50,
    val severity: String = "HIGH",
    val status: String = "pending", // pending, approved, denied
    val requestedAt: Long = System.currentTimeMillis(),
    val source: String = "agent"
) {
    fun displayAction(): String = action.ifBlank { tool.ifBlank { "Sensitive Agent Action" } }
}

@Serializable
data class FirewallDecisionRequest(
    val decision: String, // "approve" or "deny"
    val approved: Boolean,
    val reason: String = "",
    val decidedBy: String = "android-companion"
)

@Serializable
data class FirewallDecisionResponse(
    val ok: Boolean = true,
    val id: String = "",
    val status: String = "",
    val message: String? = null
)

@Serializable
data class GatewayHealth(
    val ok: Boolean = false,
    val status: String = "offline",
    val version: String = "",
    val latencyMs: Long = 0L,
    val firewallActive: Boolean = true,
    val bridgeConnected: Boolean = false,
    val error: String? = null
)

@Serializable
data class PairingConfig(
    val host: String = "192.168.1.100",
    val port: Int = 4789,
    val useTls: Boolean = false,
    val token: String = "",
    val hmacSecret: String = "",
    val deviceId: String = "",
    val deviceName: String = "Harley Android",
    val fingerprint: String = "",
    @SerialName("pairedAt") val pairedAt: Long = 0L
) {
    val isPaired: Boolean get() = token.isNotBlank() && host.isNotBlank()

    fun baseHttpUrl(): String {
        val cleanHost = host.trim()
            .removePrefix("http://")
            .removePrefix("https://")
            .trimEnd('/')
        val scheme = if (useTls) "https" else "http"
        return if (cleanHost.contains(":")) "$scheme://$cleanHost" else "$scheme://$cleanHost:$port"
    }

    fun mobileWebSocketUrl(): String {
        val cleanHost = host.trim()
            .removePrefix("http://")
            .removePrefix("https://")
            .trimEnd('/')
        val scheme = if (useTls) "wss" else "ws"
        val authority = if (cleanHost.contains(":")) cleanHost else "$cleanHost:$port"
        return "$scheme://$authority/ws/mobile?token=$token&deviceId=$deviceId"
    }
}

enum class SocketConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    RECONNECTING,
    AUTH_ERROR
}
