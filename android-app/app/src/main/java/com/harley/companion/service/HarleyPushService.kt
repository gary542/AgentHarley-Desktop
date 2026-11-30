package com.harley.companion.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.harley.companion.MainActivity
import com.harley.companion.R
import com.harley.companion.data.FirewallApproval
import com.harley.companion.data.HarleyApiClient
import com.harley.companion.data.HarleySessionStore
import com.harley.companion.data.PushMessage
import com.harley.companion.data.SocketConnectionState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import kotlin.math.min

/**
 * Persistent Foreground Service holding an auto-reconnecting OkHttp WebSocket to
 * Harley Gateway `/ws/mobile`. Delivers real-time Android Push Notifications over
 * LAN or Tailscale with zero paid cloud dependencies, including inline Approve/Deny
 * buttons for Firewall Security Alerts.
 */
class HarleyPushService : Service() {

    companion object {
        private const val TAG = "HarleyPushService"
        const val CHANNEL_SERVICE = "harley_gateway_link"
        const val CHANNEL_TASKS = "harley_task_updates"
        const val CHANNEL_FIREWALL = "harley_firewall_alerts"

        private const val FOREGROUND_ID = 4789
        const val ACTION_START = "com.harley.companion.ACTION_START_PUSH_SERVICE"
        const val ACTION_RECONNECT = "com.harley.companion.ACTION_RECONNECT_PUSH_SERVICE"
        const val ACTION_STOP = "com.harley.companion.ACTION_STOP_PUSH_SERVICE"

        fun start(context: Context) {
            val intent = Intent(context, HarleyPushService::class.java).apply {
                action = ACTION_START
            }
            ContextCompat.startForegroundService(context, intent)
        }

        fun reconnect(context: Context) {
            val intent = Intent(context, HarleyPushService::class.java).apply {
                action = ACTION_RECONNECT
            }
            ContextCompat.startForegroundService(context, intent)
        }

        fun stop(context: Context) {
            val intent = Intent(context, HarleyPushService::class.java).apply {
                action = ACTION_STOP
            }
            context.startService(intent)
        }
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var apiClient: HarleyApiClient
    private lateinit var notificationManager: NotificationManager

    private var activeSocket: WebSocket? = null
    private var reconnectJob: Job? = null
    private var reconnectAttempt = 0

    override fun onCreate() {
        super.onCreate()
        apiClient = HarleyApiClient(applicationContext)
        notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        ensureNotificationChannels()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                disconnectSocket()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_RECONNECT -> {
                promoteToForeground("Reconnecting to Harley Gateway...")
                reconnectAttempt = 0
                connectWebSocket()
            }
            else -> {
                promoteToForeground("Listening for Harley updates...")
                connectWebSocket()
            }
        }
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        disconnectSocket()
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun promoteToForeground(statusText: String) {
        val notification = buildForegroundNotification(statusText)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                FOREGROUND_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(FOREGROUND_ID, notification)
        }
    }

    private fun updateForegroundStatus(statusText: String) {
        notificationManager.notify(FOREGROUND_ID, buildForegroundNotification(statusText))
    }

    private fun buildForegroundNotification(statusText: String): Notification {
        val openAppIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_SERVICE)
            .setSmallIcon(R.drawable.ic_notification_harley)
            .setColor(Color.parseColor("#F59E0B"))
            .setContentTitle("Harley Companion Active")
            .setContentText(statusText)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(openAppIntent)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    private fun connectWebSocket() {
        reconnectJob?.cancel()
        val config = apiClient.loadConfig()
        if (!config.isPaired) {
            HarleySessionStore.updateConnectionState(SocketConnectionState.DISCONNECTED)
            updateForegroundStatus("Not paired — open app to pair with desktop")
            return
        }

        disconnectSocket()
        HarleySessionStore.updateConnectionState(
            if (reconnectAttempt == 0) SocketConnectionState.CONNECTING else SocketConnectionState.RECONNECTING
        )
        updateForegroundStatus("Connecting to ${config.host}:${config.port}...")

        val wsUrl = config.mobileWebSocketUrl()
        val request = Request.Builder()
            .url(wsUrl)
            .header("Authorization", "Bearer ${config.token}")
            .header("X-Harley-Device-Id", config.deviceId)
            .header("X-Harley-Client", "harley-android-apk/1.0.0")
            .build()

        activeSocket = apiClient.httpClient.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                reconnectAttempt = 0
                HarleySessionStore.updateConnectionState(SocketConnectionState.CONNECTED)
                updateForegroundStatus("Connected to ${config.host}:${config.port} (Live Push)")
                // Sync any missed messages or pending approvals while offline
                serviceScope.launch {
                    apiClient.fetchMessages()
                    apiClient.fetchApprovals()
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                handleIncomingFrame(text)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (code == 4001 || code == 4003) {
                    HarleySessionStore.updateConnectionState(SocketConnectionState.AUTH_ERROR)
                    updateForegroundStatus("Pairing token rejected — re-pair device")
                } else {
                    scheduleReconnect()
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                Log.w(TAG, "WebSocket failure: ${t.message}")
                if (response?.code == 401 || response?.code == 403) {
                    HarleySessionStore.updateConnectionState(SocketConnectionState.AUTH_ERROR)
                    updateForegroundStatus("Auth error (HTTP ${response.code}) — re-pair device")
                } else {
                    scheduleReconnect()
                }
            }
        })
    }

    private fun disconnectSocket() {
        reconnectJob?.cancel()
        reconnectJob = null
        activeSocket?.close(1000, "client_reconnect")
        activeSocket = null
    }

    private fun scheduleReconnect() {
        HarleySessionStore.updateConnectionState(SocketConnectionState.RECONNECTING)
        val delaySec = min(30L, (2L shl min(reconnectAttempt, 4)))
        reconnectAttempt++
        updateForegroundStatus("Reconnecting in ${delaySec}s...")
        reconnectJob?.cancel()
        reconnectJob = serviceScope.launch {
            delay(delaySec * 1000L)
            if (isActive) {
                connectWebSocket()
            }
        }
    }

    private fun handleIncomingFrame(rawText: String) {
        val push = apiClient.parsePushEvent(rawText) ?: return
        if (push.type == "pong" || push.type == "ping" || push.type == "connected") {
            return
        }

        HarleySessionStore.appendMessage(push)

        val isApproval = push.type == "approval_required" ||
            (push.type == "firewall_alert" && !push.approvalId.isNullOrBlank())

        if (isApproval) {
            val approvalId = push.approvalId ?: push.id
            HarleySessionStore.upsertApproval(
                FirewallApproval(
                    id = approvalId,
                    action = push.action ?: push.title,
                    reason = push.displayBody(),
                    threatScore = push.threatScore ?: 75,
                    severity = if ((push.threatScore ?: 75) >= 80) "CRITICAL" else "HIGH",
                    status = "pending",
                    requestedAt = push.timestamp
                )
            )
            postFirewallNotification(push, approvalId)
        } else {
            postTaskNotification(push)
        }
    }

    private fun postTaskNotification(push: PushMessage) {
        val notificationId = (push.id.hashCode() and 0x7FFFFFFF).coerceAtLeast(5000)
        val openIntent = PendingIntent.getActivity(
            this,
            notificationId,
            Intent(this, MainActivity::class.java).apply {
                putExtra("route", "voice")
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val bodyText = push.displayBody().ifBlank { "Harley sent an update." }
        val notification = NotificationCompat.Builder(this, CHANNEL_TASKS)
            .setSmallIcon(R.drawable.ic_notification_harley)
            .setColor(Color.parseColor("#F59E0B"))
            .setContentTitle(push.title)
            .setContentText(bodyText)
            .setStyle(NotificationCompat.BigTextStyle().bigText(bodyText))
            .setAutoCancel(true)
            .setContentIntent(openIntent)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()

        notificationManager.notify(notificationId, notification)
    }

    private fun postFirewallNotification(push: PushMessage, approvalId: String) {
        val notificationId = (approvalId.hashCode() and 0x7FFFFFFF).coerceAtLeast(9000)

        val openApprovalsIntent = PendingIntent.getActivity(
            this,
            notificationId,
            Intent(this, MainActivity::class.java).apply {
                putExtra("route", "approvals")
                putExtra("approvalId", approvalId)
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val approvePending = PendingIntent.getBroadcast(
            this,
            notificationId + 1,
            Intent(this, FirewallActionReceiver::class.java).apply {
                action = FirewallActionReceiver.ACTION_APPROVE
                putExtra(FirewallActionReceiver.EXTRA_APPROVAL_ID, approvalId)
                putExtra(FirewallActionReceiver.EXTRA_NOTIFICATION_ID, notificationId)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val denyPending = PendingIntent.getBroadcast(
            this,
            notificationId + 2,
            Intent(this, FirewallActionReceiver::class.java).apply {
                action = FirewallActionReceiver.ACTION_DENY
                putExtra(FirewallActionReceiver.EXTRA_APPROVAL_ID, approvalId)
                putExtra(FirewallActionReceiver.EXTRA_NOTIFICATION_ID, notificationId)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val scoreTag = push.threatScore?.let { " [Risk $it/100]" }.orEmpty()
        val bodyText = push.displayBody().ifBlank { "Harley Firewall requires your decision." }

        val notification = NotificationCompat.Builder(this, CHANNEL_FIREWALL)
            .setSmallIcon(R.drawable.ic_notification_harley)
            .setColor(Color.parseColor("#EF4444"))
            .setContentTitle("${push.title}$scoreTag")
            .setContentText(bodyText)
            .setStyle(NotificationCompat.BigTextStyle().bigText(bodyText))
            .setAutoCancel(true)
            .setContentIntent(openApprovalsIntent)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .addAction(0, getString(R.string.action_approve), approvePending)
            .addAction(0, getString(R.string.action_deny), denyPending)
            .build()

        notificationManager.notify(notificationId, notification)
    }

    private fun ensureNotificationChannels() {
        val serviceChannel = NotificationChannel(
            CHANNEL_SERVICE,
            getString(R.string.channel_service_name),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = getString(R.string.channel_service_desc)
            setShowBadge(false)
        }

        val tasksChannel = NotificationChannel(
            CHANNEL_TASKS,
            getString(R.string.channel_tasks_name),
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = getString(R.string.channel_tasks_desc)
            enableLights(true)
            lightColor = Color.parseColor("#F59E0B")
            enableVibration(true)
        }

        val firewallChannel = NotificationChannel(
            CHANNEL_FIREWALL,
            getString(R.string.channel_firewall_name),
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = getString(R.string.channel_firewall_desc)
            enableLights(true)
            lightColor = Color.parseColor("#EF4444")
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 180, 100, 240)
        }

        notificationManager.createNotificationChannel(serviceChannel)
        notificationManager.createNotificationChannel(tasksChannel)
        notificationManager.createNotificationChannel(firewallChannel)
    }
}
