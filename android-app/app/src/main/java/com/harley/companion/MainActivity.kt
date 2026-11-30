package com.harley.companion

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.harley.companion.audio.VoiceRecorderManager
import com.harley.companion.data.GatewayHealth
import com.harley.companion.data.HarleyApiClient
import com.harley.companion.data.HarleySessionStore
import com.harley.companion.data.PushMessage
import com.harley.companion.data.SocketConnectionState
import com.harley.companion.service.HarleyPushService
import com.harley.companion.ui.screens.ApprovalsScreen
import com.harley.companion.ui.screens.PairingScreen
import com.harley.companion.ui.screens.VoiceConsoleScreen
import com.harley.companion.ui.theme.BrightAmber
import com.harley.companion.ui.theme.CharcoalCard
import com.harley.companion.ui.theme.CharcoalSurface
import com.harley.companion.ui.theme.CharcoalVoid
import com.harley.companion.ui.theme.EmberContainer
import com.harley.companion.ui.theme.HarleyTheme
import com.harley.companion.ui.theme.MoltenAmber
import com.harley.companion.ui.theme.StatusAllow
import com.harley.companion.ui.theme.StatusDanger
import com.harley.companion.ui.theme.TextMuted
import com.harley.companion.ui.theme.TextPrimary
import com.harley.companion.ui.theme.TextSecondary
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

enum class CompanionTab(val route: String, val label: String) {
    VOICE("voice", "Voice"),
    APPROVALS("approvals", "Approvals"),
    PAIRING("pairing", "Pairing")
}

class MainActivity : ComponentActivity() {

    private lateinit var apiClient: HarleyApiClient
    private val activeRouteState = mutableStateOf(CompanionTab.VOICE)

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { /* permissions handled seamlessly on next mic/notification action */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        apiClient = HarleyApiClient(applicationContext)
        handleIncomingIntent(intent)
        requestRuntimePermissionsIfNeeded()

        if (apiClient.loadConfig().isPaired) {
            HarleyPushService.start(applicationContext)
        }

        setContent {
            HarleyTheme {
                HarleyCompanionApp(
                    apiClient = apiClient,
                    activeTab = activeRouteState.value,
                    onSelectTab = { activeRouteState.value = it },
                    hasRecordAudioPermission = {
                        ContextCompat.checkSelfPermission(
                            this,
                            Manifest.permission.RECORD_AUDIO
                        ) == PackageManager.PERMISSION_GRANTED
                    },
                    onRequestAudioPermission = {
                        permissionLauncher.launch(arrayOf(Manifest.permission.RECORD_AUDIO))
                    },
                    onStartPushService = { HarleyPushService.reconnect(applicationContext) },
                    onStopPushService = { HarleyPushService.stop(applicationContext) }
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent == null) return
        when (intent.getStringExtra("route")) {
            "approvals" -> activeRouteState.value = CompanionTab.APPROVALS
            "pairing" -> activeRouteState.value = CompanionTab.PAIRING
            "voice" -> activeRouteState.value = CompanionTab.VOICE
        }
        // Handle harley://pair?host=...&port=...&code=...
        val data = intent.data
        if (data?.scheme == "harley" && data.host == "pair") {
            val host = data.getQueryParameter("host")
            val port = data.getQueryParameter("port")?.toIntOrNull() ?: 4789
            if (!host.isNullOrBlank()) {
                val cfg = apiClient.loadConfig().copy(host = host, port = port)
                apiClient.saveConfig(cfg)
            }
            activeRouteState.value = CompanionTab.PAIRING
        }
    }

    private fun requestRuntimePermissionsIfNeeded() {
        val needed = mutableListOf<String>()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            needed += Manifest.permission.RECORD_AUDIO
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            needed += Manifest.permission.POST_NOTIFICATIONS
        }
        if (needed.isNotEmpty()) {
            permissionLauncher.launch(needed.toTypedArray())
        }
    }
}

@Composable
private fun HarleyCompanionApp(
    apiClient: HarleyApiClient,
    activeTab: CompanionTab,
    onSelectTab: (CompanionTab) -> Unit,
    hasRecordAudioPermission: () -> Boolean,
    onRequestAudioPermission: () -> Unit,
    onStartPushService: () -> Unit,
    onStopPushService: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val recorder = remember { VoiceRecorderManager(context = apiClientContextStub(apiClient), scope = scope) }
    DisposableEffect(Unit) {
        onDispose { recorder.release() }
    }

    var config by remember { mutableStateOf(apiClient.loadConfig()) }
    var health by remember { mutableStateOf<GatewayHealth?>(null) }
    var isUploading by remember { mutableStateOf(false) }
    var isPairingBusy by remember { mutableStateOf(false) }
    var statusHint by remember { mutableStateOf<String?>(null) }
    var pairingFeedback by remember { mutableStateOf<String?>(null) }

    val connectionState by HarleySessionStore.connectionState.collectAsState()
    val messages by HarleySessionStore.messages.collectAsState()
    val approvals by HarleySessionStore.approvals.collectAsState()
    val lastBanner by HarleySessionStore.lastBanner.collectAsState()

    val isRecording by recorder.isRecording.collectAsState()
    val amplitude by recorder.amplitude.collectAsState()
    val waveform by recorder.waveform.collectAsState()
    val durationMs by recorder.durationMs.collectAsState()

    val pendingApprovals = approvals.count { it.status.equals("pending", ignoreCase = true) }

    // Initial sync if paired
    LaunchedEffect(config.isPaired) {
        if (config.isPaired) {
            apiClient.fetchMessages()
            apiClient.fetchApprovals()
            health = apiClient.checkHealth()
        }
    }

    // Auto-dismiss live push banner after 5.5s
    LaunchedEffect(lastBanner?.id) {
        if (lastBanner != null) {
            delay(5500L)
            HarleySessionStore.dismissBanner()
        }
    }

    fun finishAndUploadVoiceNote() {
        val recorded = recorder.stopRecording()
        recorded.onSuccess { note ->
            scope.launch {
                isUploading = true
                statusHint = "Uploading ${(note.durationMs / 1000f).formatOneDecimal()}s voice note..."
                HarleySessionStore.appendMessage(
                    PushMessage(
                        type = "info",
                        title = "Voice Note Sent",
                        body = "Audio clip (${(note.durationMs / 1000f).formatOneDecimal()}s M4A) dispatched to Harley.",
                        fromUser = true
                    )
                )
                val res = apiClient.sendVoiceNote(
                    audioBase64 = note.base64Audio,
                    mimeType = note.mimeType,
                    durationMs = note.durationMs
                )
                res.onSuccess { resp ->
                    statusHint = resp.transcript.ifBlank { "Voice note queued by Harley." }
                    apiClient.fetchMessages()
                }.onFailure { err ->
                    statusHint = "Upload error: ${err.message}"
                }
                isUploading = false
            }
        }.onFailure { err ->
            statusHint = err.message ?: "Recording too short"
        }
    }

    fun startRecordingSafe() {
        if (!hasRecordAudioPermission()) {
            onRequestAudioPermission()
            statusHint = "Microphone permission required to record voice notes."
            return
        }
        recorder.startRecording().onFailure { err ->
            statusHint = "Mic error: ${err.message}"
        }
    }

    Scaffold(
        containerColor = CharcoalVoid,
        topBar = {
            HarleyTopBar(
                connectionState = connectionState,
                isPaired = config.isPaired,
                host = config.host
            )
        },
        bottomBar = {
            NavigationBar(
                containerColor = CharcoalSurface,
                tonalElevation = 0.dp
            ) {
                NavigationBarItem(
                    selected = activeTab == CompanionTab.VOICE,
                    onClick = { onSelectTab(CompanionTab.VOICE) },
                    icon = { Icon(Icons.Rounded.Mic, contentDescription = "Voice") },
                    label = { Text("Voice") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = CharcoalVoid,
                        selectedTextColor = BrightAmber,
                        indicatorColor = MoltenAmber,
                        unselectedIconColor = TextSecondary,
                        unselectedTextColor = TextMuted
                    )
                )
                NavigationBarItem(
                    selected = activeTab == CompanionTab.APPROVALS,
                    onClick = { onSelectTab(CompanionTab.APPROVALS) },
                    icon = {
                        BadgedBox(
                            badge = {
                                if (pendingApprovals > 0) {
                                    Badge(containerColor = StatusDanger, contentColor = TextPrimary) {
                                        Text("$pendingApprovals")
                                    }
                                }
                            }
                        ) {
                            Icon(Icons.Rounded.Shield, contentDescription = "Approvals")
                        }
                    },
                    label = { Text("Approvals") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = CharcoalVoid,
                        selectedTextColor = BrightAmber,
                        indicatorColor = MoltenAmber,
                        unselectedIconColor = TextSecondary,
                        unselectedTextColor = TextMuted
                    )
                )
                NavigationBarItem(
                    selected = activeTab == CompanionTab.PAIRING,
                    onClick = { onSelectTab(CompanionTab.PAIRING) },
                    icon = { Icon(Icons.Rounded.Link, contentDescription = "Pairing") },
                    label = { Text("Pairing") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = CharcoalVoid,
                        selectedTextColor = BrightAmber,
                        indicatorColor = MoltenAmber,
                        unselectedIconColor = TextSecondary,
                        unselectedTextColor = TextMuted
                    )
                )
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            // Smooth dynamic fade transitions between Harley Companion screens
            AnimatedContent(
                targetState = activeTab,
                transitionSpec = {
                    fadeIn(animationSpec = tween(240)) togetherWith fadeOut(animationSpec = tween(200))
                },
                label = "harley_tab_fade"
            ) { tab ->
                when (tab) {
                    CompanionTab.VOICE -> VoiceConsoleScreen(
                        isPaired = config.isPaired,
                        connectionState = connectionState,
                        isRecording = isRecording,
                        isUploading = isUploading,
                        amplitude = amplitude,
                        waveform = waveform,
                        recordingDurationMs = durationMs,
                        messages = messages,
                        statusHint = statusHint,
                        onToggleRecord = {
                            if (isRecording) finishAndUploadVoiceNote() else startRecordingSafe()
                        },
                        onHoldStart = { startRecordingSafe() },
                        onHoldRelease = { if (isRecording) finishAndUploadVoiceNote() },
                        onCancelRecord = {
                            recorder.cancelRecording()
                            statusHint = "Voice note discarded."
                        },
                        onSendTextCommand = { text ->
                            scope.launch {
                                isUploading = true
                                HarleySessionStore.appendMessage(
                                    PushMessage(
                                        type = "info",
                                        title = "Command",
                                        body = text,
                                        fromUser = true
                                    )
                                )
                                val res = apiClient.sendVoiceNote(
                                    audioBase64 = null,
                                    mimeType = "text/plain",
                                    durationMs = 0L,
                                    transcript = text
                                )
                                statusHint = res.fold(
                                    onSuccess = { it.message ?: "Dispatched to Harley." },
                                    onFailure = { "Error: ${it.message}" }
                                )
                                isUploading = false
                            }
                        },
                        onOpenPairing = { onSelectTab(CompanionTab.PAIRING) },
                        onQuickApprovalDecision = { approvalId, approved ->
                            scope.launch {
                                apiClient.submitFirewallDecision(approvalId, approved)
                                apiClient.fetchApprovals()
                            }
                        }
                    )

                    CompanionTab.APPROVALS -> ApprovalsScreen(
                        approvals = approvals,
                        onRefresh = {
                            scope.launch { apiClient.fetchApprovals() }
                        },
                        onDecision = { approvalId, approved ->
                            scope.launch {
                                apiClient.submitFirewallDecision(approvalId, approved)
                                apiClient.fetchApprovals()
                            }
                        }
                    )

                    CompanionTab.PAIRING -> PairingScreen(
                        config = config,
                        connectionState = connectionState,
                        health = health,
                        isBusy = isPairingBusy,
                        feedbackMessage = pairingFeedback,
                        onPair = { host, port, code, useTls, qrPayload ->
                            scope.launch {
                                isPairingBusy = true
                                pairingFeedback = "Authenticating with $host:$port..."
                                val res = apiClient.pairDevice(host, port, code, useTls, qrPayload)
                                res.onSuccess { updated ->
                                    config = updated
                                    pairingFeedback = "Paired! Starting persistent push link..."
                                    onStartPushService()
                                    health = apiClient.checkHealth()
                                    apiClient.fetchMessages()
                                    apiClient.fetchApprovals()
                                }.onFailure { err ->
                                    pairingFeedback = err.message ?: "Pairing failed"
                                }
                                isPairingBusy = false
                            }
                        },
                        onRunDiagnostics = { host, port, useTls ->
                            scope.launch {
                                isPairingBusy = true
                                health = apiClient.checkHealth(host, port, useTls)
                                pairingFeedback = if (health?.ok == true) {
                                    "Gateway reachable (${health?.latencyMs}ms)"
                                } else {
                                    "Gateway unreachable: ${health?.error}"
                                }
                                isPairingBusy = false
                            }
                        },
                        onSendPushTest = {
                            scope.launch {
                                val res = apiClient.triggerPushTest()
                                pairingFeedback = if (res.isSuccess) {
                                    "Test push notification requested from Harley Gateway."
                                } else {
                                    "Push test failed: ${res.exceptionOrNull()?.message}"
                                }
                            }
                        },
                        onUnpair = {
                            apiClient.clearPairing()
                            config = apiClient.loadConfig()
                            onStopPushService()
                            pairingFeedback = "Unpaired and cleared encrypted credentials."
                        }
                    )
                }
            }

            // Sleek Floating In-App Push Toast Banner
            AnimatedVisibility(
                visible = lastBanner != null,
                enter = slideInVertically { -it } + fadeIn(tween(240)),
                exit = slideOutVertically { -it } + fadeOut(tween(220)),
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(12.dp)
            ) {
                lastBanner?.let { banner ->
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                if (banner.type == "approval_required" || banner.type == "firewall_alert") {
                                    onSelectTab(CompanionTab.APPROVALS)
                                }
                                HarleySessionStore.dismissBanner()
                            },
                        shape = RoundedCornerShape(16.dp),
                        color = CharcoalCard,
                        border = BorderStroke(1.dp, MoltenAmber)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = banner.title,
                                    style = MaterialTheme.typography.titleMedium,
                                    color = BrightAmber,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = banner.displayBody(),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = TextPrimary,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            IconButton(onClick = { HarleySessionStore.dismissBanner() }) {
                                Icon(Icons.Rounded.Close, contentDescription = "Dismiss", tint = TextSecondary)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HarleyTopBar(
    connectionState: SocketConnectionState,
    isPaired: Boolean,
    host: String
) {
    val dotColor = when {
        !isPaired -> TextMuted
        connectionState == SocketConnectionState.CONNECTED -> StatusAllow
        connectionState == SocketConnectionState.AUTH_ERROR -> StatusDanger
        else -> MoltenAmber
    }

    Surface(
        color = CharcoalSurface,
        border = BorderStroke(0.5.dp, EmberContainer)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    painter = painterResource(id = R.drawable.ic_harley_claw),
                    contentDescription = "Harley Robot Icon",
                    tint = androidx.compose.ui.graphics.Color.Unspecified,
                    modifier = Modifier.size(34.dp)
                )
                Spacer(modifier = Modifier.width(10.dp))
                Column {
                    Text(
                        text = "HARLEY",
                        style = MaterialTheme.typography.titleLarge,
                        color = BrightAmber,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = if (isPaired) host else "Desktop Companion",
                        style = MaterialTheme.typography.labelSmall,
                        color = TextSecondary
                    )
                }
            }

            Surface(
                shape = RoundedCornerShape(20.dp),
                color = CharcoalCard,
                border = BorderStroke(1.dp, dotColor.copy(alpha = 0.45f))
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(dotColor)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = when {
                            !isPaired -> "UNPAIRED"
                            connectionState == SocketConnectionState.CONNECTED -> "LINKED"
                            connectionState == SocketConnectionState.CONNECTING -> "LINKING"
                            connectionState == SocketConnectionState.RECONNECTING -> "RETRYING"
                            connectionState == SocketConnectionState.AUTH_ERROR -> "RE-PAIR"
                            else -> "OFFLINE"
                        },
                        style = MaterialTheme.typography.labelSmall,
                        color = TextPrimary
                    )
                }
            }
        }
    }
}

private fun Float.formatOneDecimal(): String = "%.1f".format(this)

/**
 * Helper to avoid leaking Activity context directly into VoiceRecorderManager.
 */
@Composable
private fun apiClientContextStub(@Suppress("UNUSED_PARAMETER") apiClient: HarleyApiClient) =
    androidx.compose.ui.platform.LocalContext.current.applicationContext
