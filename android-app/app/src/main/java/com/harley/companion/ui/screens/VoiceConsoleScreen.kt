package com.harley.companion.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Send
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.harley.companion.data.PushMessage
import com.harley.companion.data.SocketConnectionState
import com.harley.companion.ui.theme.BrightAmber
import com.harley.companion.ui.theme.CharcoalBorder
import com.harley.companion.ui.theme.CharcoalCard
import com.harley.companion.ui.theme.CharcoalElevated
import com.harley.companion.ui.theme.CharcoalSurface
import com.harley.companion.ui.theme.CharcoalVoid
import com.harley.companion.ui.theme.DeepAmber
import com.harley.companion.ui.theme.EmberContainer
import com.harley.companion.ui.theme.LocalHarleyMotion
import com.harley.companion.ui.theme.MoltenAmber
import com.harley.companion.ui.theme.StatusAllow
import com.harley.companion.ui.theme.StatusDanger
import com.harley.companion.ui.theme.StatusInfo
import com.harley.companion.ui.theme.TextMuted
import com.harley.companion.ui.theme.TextPrimary
import com.harley.companion.ui.theme.TextSecondary
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun VoiceConsoleScreen(
    isPaired: Boolean,
    connectionState: SocketConnectionState,
    isRecording: Boolean,
    isUploading: Boolean,
    amplitude: Float,
    waveform: List<Float>,
    recordingDurationMs: Long,
    messages: List<PushMessage>,
    statusHint: String?,
    onToggleRecord: () -> Unit,
    onHoldStart: () -> Unit,
    onHoldRelease: () -> Unit,
    onCancelRecord: () -> Unit,
    onSendTextCommand: (String) -> Unit,
    onOpenPairing: () -> Unit,
    onQuickApprovalDecision: (approvalId: String, approved: Boolean) -> Unit
) {
    val motion = LocalHarleyMotion.current
    var commandText by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(CharcoalVoid, CharcoalSurface, CharcoalVoid)
                )
            )
            .padding(horizontal = 16.dp)
    ) {
        Spacer(modifier = Modifier.height(10.dp))

        // Unpaired CTA banner
        AnimatedVisibility(
            visible = !isPaired,
            enter = fadeIn(tween(300)),
            exit = fadeOut(tween(250))
        ) {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 12.dp)
                    .clickable { onOpenPairing() },
                shape = RoundedCornerShape(16.dp),
                color = EmberContainer.copy(alpha = 0.72f),
                border = androidx.compose.foundation.BorderStroke(
                    1.dp,
                    MoltenAmber.copy(alpha = motion.borderFadeAlpha)
                )
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Rounded.NotificationsActive,
                        contentDescription = null,
                        tint = BrightAmber,
                        modifier = Modifier.size(20.dp)
                    )
                    Spacer(modifier = Modifier.width(10.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Pair with Harley Desktop",
                            style = MaterialTheme.typography.titleMedium,
                            color = BrightAmber
                        )
                        Text(
                            text = "Tap to enter your 6-digit gateway code for live voice & push sync.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = TextSecondary
                        )
                    }
                }
            }
        }

        // Central Molten Amber Voice Orb + Live Waveform Card
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(24.dp),
            color = CharcoalCard,
            border = androidx.compose.foundation.BorderStroke(
                width = 1.dp,
                brush = Brush.linearGradient(
                    colors = listOf(
                        MoltenAmber.copy(alpha = if (isRecording) 0.85f else motion.borderFadeAlpha),
                        CharcoalBorder,
                        DeepAmber.copy(alpha = motion.ambientGlowAlpha)
                    )
                )
            )
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 18.dp, horizontal = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = if (isRecording) "CAPTURING VOICE NOTE" else "VOICE CONSOLE",
                        style = MaterialTheme.typography.labelMedium,
                        color = if (isRecording) BrightAmber else TextSecondary
                    )
                    Text(
                        text = if (isRecording) formatDuration(recordingDurationMs) else connectionLabel(connectionState),
                        style = MaterialTheme.typography.labelMedium,
                        color = when {
                            isRecording -> BrightAmber
                            connectionState == SocketConnectionState.CONNECTED -> StatusAllow
                            else -> TextMuted
                        }
                    )
                }

                Spacer(modifier = Modifier.height(14.dp))

                // Hold-or-Tap Molten Amber Mic Orb with Concentric Pulsing Fade Rings
                AmberMicOrb(
                    isRecording = isRecording,
                    isUploading = isUploading,
                    amplitude = amplitude,
                    onTap = onToggleRecord,
                    onHoldStart = onHoldStart,
                    onHoldRelease = onHoldRelease
                )

                Spacer(modifier = Modifier.height(14.dp))

                // Real-time Animated Amber Waveform Visualizer
                AmberWaveformBar(
                    samples = waveform,
                    isRecording = isRecording,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(42.dp)
                )

                Spacer(modifier = Modifier.height(8.dp))

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center
                ) {
                    Text(
                        text = when {
                            isUploading -> "Sending voice note to Harley Gateway..."
                            isRecording -> "Release or tap orb to send to Harley"
                            !statusHint.isNullOrBlank() -> statusHint
                            else -> "Tap or hold orb to speak a task"
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = if (isRecording) BrightAmber else TextSecondary
                    )
                    if (isRecording) {
                        Spacer(modifier = Modifier.width(8.dp))
                        IconButton(
                            onClick = onCancelRecord,
                            modifier = Modifier.size(28.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Close,
                                contentDescription = "Cancel recording",
                                tint = StatusDanger,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(14.dp))

        // Timeline Header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 4.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "LIVE TASK & PUSH STREAM",
                style = MaterialTheme.typography.labelMedium,
                color = TextSecondary
            )
            Text(
                text = "${messages.size} events",
                style = MaterialTheme.typography.labelSmall,
                color = TextMuted
            )
        }

        // Live Message / Push Timeline
        if (messages.isEmpty()) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(
                        imageVector = Icons.Rounded.GraphicEq,
                        contentDescription = null,
                        tint = MoltenAmber.copy(alpha = 0.45f),
                        modifier = Modifier.size(40.dp)
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = "Harley is standing by",
                        style = MaterialTheme.typography.titleMedium,
                        color = TextPrimary
                    )
                    Text(
                        text = "Send a voice note or text command to begin.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = TextMuted
                    )
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(messages, key = { it.id }) { msg ->
                    PushTimelineCard(
                        message = msg,
                        onApprove = { id -> onQuickApprovalDecision(id, true) },
                        onDeny = { id -> onQuickApprovalDecision(id, false) }
                    )
                }
            }
        }

        // Quick Text Command Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 8.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = commandText,
                onValueChange = { commandText = it },
                modifier = Modifier.weight(1f),
                placeholder = {
                    Text(
                        text = "Quick command to Harley...",
                        style = MaterialTheme.typography.bodyMedium,
                        color = TextMuted
                    )
                },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = CharcoalCard,
                    unfocusedContainerColor = CharcoalCard,
                    focusedBorderColor = MoltenAmber,
                    unfocusedBorderColor = CharcoalBorder,
                    focusedTextColor = TextPrimary,
                    unfocusedTextColor = TextPrimary,
                    cursorColor = BrightAmber
                ),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(
                    onSend = {
                        val trimmed = commandText.trim()
                        if (trimmed.isNotEmpty()) {
                            onSendTextCommand(trimmed)
                            commandText = ""
                        }
                    }
                )
            )
            Spacer(modifier = Modifier.width(8.dp))
            Box(
                modifier = Modifier
                    .size(50.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(
                        Brush.linearGradient(
                            colors = listOf(BrightAmber, MoltenAmber, DeepAmber)
                        )
                    )
                    .clickable(enabled = commandText.isNotBlank() && !isUploading) {
                        val trimmed = commandText.trim()
                        if (trimmed.isNotEmpty()) {
                            onSendTextCommand(trimmed)
                            commandText = ""
                        }
                    },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Rounded.Send,
                    contentDescription = "Send command",
                    tint = CharcoalVoid,
                    modifier = Modifier.size(22.dp)
                )
            }
        }
    }
}

@Composable
private fun AmberMicOrb(
    isRecording: Boolean,
    isUploading: Boolean,
    amplitude: Float,
    onTap: () -> Unit,
    onHoldStart: () -> Unit,
    onHoldRelease: () -> Unit
) {
    val infinite = rememberInfiniteTransition(label = "mic_orb_rings")
    val ringPhase by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (isRecording) 1100 else 2800, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "ring_phase"
    )
    val smoothAmp by animateFloatAsState(
        targetValue = if (isRecording) amplitude else 0.15f,
        animationSpec = tween(durationMillis = 80),
        label = "smooth_amp"
    )

    Box(
        modifier = Modifier
            .size(144.dp)
            .pointerInput(isRecording, isUploading) {
                detectTapGestures(
                    onTap = { if (!isUploading) onTap() },
                    onLongPress = { if (!isUploading && !isRecording) onHoldStart() },
                    onPress = {
                        val released = tryAwaitRelease()
                        if (released && isRecording) {
                            onHoldRelease()
                        }
                    }
                )
            },
        contentAlignment = Alignment.Center
    ) {
        // Pulsing concentric fade rings
        Canvas(modifier = Modifier.fillMaxSize()) {
            val center = Offset(size.width / 2f, size.height / 2f)
            val baseRadius = size.minDimension * 0.30f
            val maxExpand = size.minDimension * 0.20f

            for (i in 0..2) {
                val p = (ringPhase + i * 0.33f) % 1f
                val boost = if (isRecording) smoothAmp * 16.dp.toPx() else 0f
                val radius = baseRadius + p * maxExpand + boost
                val alpha = (1f - p) * (if (isRecording) 0.55f else 0.24f)
                drawCircle(
                    color = if (isRecording) BrightAmber.copy(alpha = alpha) else MoltenAmber.copy(alpha = alpha),
                    radius = radius,
                    center = center
                )
            }
        }

        // Core Molten Amber Orb
        Box(
            modifier = Modifier
                .size(86.dp)
                .clip(CircleShape)
                .background(
                    Brush.radialGradient(
                        colors = if (isRecording) {
                            listOf(BrightAmber, MoltenAmber, DeepAmber)
                        } else {
                            listOf(MoltenAmber, DeepAmber, EmberContainer)
                        }
                    )
                )
                .border(
                    width = 2.dp,
                    color = BrightAmber.copy(alpha = if (isRecording) 0.95f else 0.55f),
                    shape = CircleShape
                ),
            contentAlignment = Alignment.Center
        ) {
            when {
                isUploading -> CircularProgressIndicator(
                    modifier = Modifier.size(30.dp),
                    color = CharcoalVoid,
                    strokeWidth = 3.dp
                )
                isRecording -> Icon(
                    imageVector = Icons.Rounded.Stop,
                    contentDescription = "Stop recording",
                    tint = CharcoalVoid,
                    modifier = Modifier.size(36.dp)
                )
                else -> Icon(
                    imageVector = Icons.Rounded.Mic,
                    contentDescription = "Record voice note",
                    tint = CharcoalVoid,
                    modifier = Modifier.size(36.dp)
                )
            }
        }
    }
}

@Composable
private fun AmberWaveformBar(
    samples: List<Float>,
    isRecording: Boolean,
    modifier: Modifier = Modifier
) {
    val barCount = samples.size.coerceAtLeast(1)
    Canvas(modifier = modifier) {
        val gap = 4.dp.toPx()
        val barWidth = ((size.width - gap * (barCount - 1)) / barCount).coerceAtLeast(3f)
        val centerY = size.height / 2f

        samples.forEachIndexed { idx, value ->
            val h = (value.coerceIn(0.08f, 1f) * size.height * 0.88f).coerceAtLeast(5f)
            val x = idx * (barWidth + gap)
            val color = if (isRecording) {
                Brush.verticalGradient(listOf(BrightAmber, MoltenAmber, DeepAmber))
            } else {
                Brush.verticalGradient(
                    listOf(
                        MoltenAmber.copy(alpha = 0.28f),
                        DeepAmber.copy(alpha = 0.18f)
                    )
                )
            }
            drawRoundRect(
                brush = color,
                topLeft = Offset(x, centerY - h / 2f),
                size = Size(barWidth, h),
                cornerRadius = CornerRadius(barWidth / 2f, barWidth / 2f)
            )
        }
    }
}

@Composable
private fun PushTimelineCard(
    message: PushMessage,
    onApprove: (String) -> Unit,
    onDeny: (String) -> Unit
) {
    val accentColor = when (message.type) {
        "approval_required", "firewall_alert" -> StatusDanger
        "task_completed" -> StatusAllow
        "task_started", "task_progress" -> MoltenAmber
        else -> if (message.fromUser) BrightAmber else StatusInfo
    }

    val badgeLabel = when {
        message.fromUser -> "YOU"
        message.type == "approval_required" -> "FIREWALL HITL"
        message.type == "firewall_alert" -> "SECURITY ALERT"
        message.type == "task_completed" -> "COMPLETED"
        message.type == "task_started" -> "STARTED"
        message.type == "task_progress" -> "IN PROGRESS"
        else -> "HARLEY"
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = if (message.fromUser) CharcoalElevated else CharcoalCard,
        border = androidx.compose.foundation.BorderStroke(
            width = 1.dp,
            color = accentColor.copy(alpha = 0.35f)
        )
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = when (message.type) {
                            "approval_required", "firewall_alert" -> Icons.Rounded.Shield
                            "task_completed" -> Icons.Rounded.CheckCircle
                            else -> Icons.Rounded.AutoAwesome
                        },
                        contentDescription = null,
                        tint = accentColor,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = badgeLabel,
                        style = MaterialTheme.typography.labelSmall,
                        color = accentColor,
                        fontWeight = FontWeight.Bold
                    )
                }
                Text(
                    text = formatTimestamp(message.timestamp),
                    style = MaterialTheme.typography.labelSmall,
                    color = TextMuted
                )
            }

            Spacer(modifier = Modifier.height(6.dp))

            Text(
                text = message.title,
                style = MaterialTheme.typography.titleMedium,
                color = TextPrimary,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )

            val body = message.displayBody()
            if (body.isNotBlank()) {
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = body,
                    style = MaterialTheme.typography.bodyMedium,
                    color = TextSecondary
                )
            }

            // Inline Approve/Deny shortcut inside timeline for Firewall approval alerts
            if (message.type == "approval_required" && !message.approvalId.isNullOrBlank()) {
                Spacer(modifier = Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { onApprove(message.approvalId) },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = StatusAllow,
                            contentColor = CharcoalVoid
                        ),
                        shape = RoundedCornerShape(10.dp),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
                    ) {
                        Text("Approve", style = MaterialTheme.typography.labelLarge)
                    }
                    OutlinedButton(
                        onClick = { onDeny(message.approvalId) },
                        border = androidx.compose.foundation.BorderStroke(1.dp, StatusDanger),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = StatusDanger),
                        shape = RoundedCornerShape(10.dp),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
                    ) {
                        Text("Deny", style = MaterialTheme.typography.labelLarge)
                    }
                }
            }
        }
    }
}

private fun connectionLabel(state: SocketConnectionState): String = when (state) {
    SocketConnectionState.CONNECTED -> "LIVE PUSH"
    SocketConnectionState.CONNECTING -> "CONNECTING"
    SocketConnectionState.RECONNECTING -> "RECONNECTING"
    SocketConnectionState.AUTH_ERROR -> "AUTH ERROR"
    SocketConnectionState.DISCONNECTED -> "OFFLINE"
}

private fun formatDuration(ms: Long): String {
    val totalSec = (ms / 1000L).coerceAtLeast(0L)
    val mins = totalSec / 60
    val secs = totalSec % 60
    return "%02d:%02d".format(mins, secs)
}

private fun formatTimestamp(ts: Long): String =
    SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date(ts))
