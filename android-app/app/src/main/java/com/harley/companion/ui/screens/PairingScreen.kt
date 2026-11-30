package com.harley.companion.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.LinkOff
import androidx.compose.material.icons.rounded.NetworkCheck
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.harley.companion.data.GatewayHealth
import com.harley.companion.data.PairingConfig
import com.harley.companion.data.SocketConnectionState
import com.harley.companion.ui.theme.BrightAmber
import com.harley.companion.ui.theme.CharcoalBorder
import com.harley.companion.ui.theme.CharcoalCard
import com.harley.companion.ui.theme.CharcoalElevated
import com.harley.companion.ui.theme.CharcoalSurface
import com.harley.companion.ui.theme.CharcoalVoid
import com.harley.companion.ui.theme.EmberContainer
import com.harley.companion.ui.theme.LocalHarleyMotion
import com.harley.companion.ui.theme.MoltenAmber
import com.harley.companion.ui.theme.StatusAllow
import com.harley.companion.ui.theme.StatusDanger
import com.harley.companion.ui.theme.TextMuted
import com.harley.companion.ui.theme.TextPrimary
import com.harley.companion.ui.theme.TextSecondary

@Composable
fun PairingScreen(
    config: PairingConfig,
    connectionState: SocketConnectionState,
    health: GatewayHealth?,
    isBusy: Boolean,
    feedbackMessage: String?,
    onPair: (host: String, port: Int, code: String, useTls: Boolean, qrPayload: String?) -> Unit,
    onRunDiagnostics: (host: String, port: Int, useTls: Boolean) -> Unit,
    onSendPushTest: () -> Unit,
    onUnpair: () -> Unit
) {
    val motion = LocalHarleyMotion.current
    var hostInput by remember(config.host) { mutableStateOf(config.host) }
    var portInput by remember(config.port) { mutableStateOf(config.port.toString()) }
    var codeInput by remember { mutableStateOf("") }
    var qrInput by remember { mutableStateOf("") }
    var useTls by remember(config.useTls) { mutableStateOf(config.useTls) }
    var showQrField by remember { mutableStateOf(false) }

    val textFieldColors = OutlinedTextFieldDefaults.colors(
        focusedContainerColor = CharcoalElevated,
        unfocusedContainerColor = CharcoalElevated,
        focusedBorderColor = MoltenAmber,
        unfocusedBorderColor = CharcoalBorder,
        focusedTextColor = TextPrimary,
        unfocusedTextColor = TextPrimary,
        focusedLabelColor = BrightAmber,
        unfocusedLabelColor = TextSecondary,
        cursorColor = BrightAmber
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(CharcoalVoid, CharcoalSurface, CharcoalVoid)))
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Gateway Pairing Card
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(20.dp),
            color = CharcoalCard,
            border = BorderStroke(1.dp, MoltenAmber.copy(alpha = motion.borderFadeAlpha))
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "DESKTOP GATEWAY PAIRING",
                        style = MaterialTheme.typography.labelMedium,
                        color = BrightAmber
                    )
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = if (config.isPaired) StatusAllow.copy(alpha = 0.16f) else EmberContainer
                    ) {
                        Text(
                            text = if (config.isPaired) "PAIRED" else "UNPAIRED",
                            style = MaterialTheme.typography.labelSmall,
                            color = if (config.isPaired) StatusAllow else BrightAmber,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = hostInput,
                        onValueChange = { hostInput = it },
                        modifier = Modifier.weight(2.2f),
                        label = { Text("Host / LAN IP / Tailscale") },
                        placeholder = { Text("192.168.1.100", color = TextMuted) },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        colors = textFieldColors
                    )
                    OutlinedTextField(
                        value = portInput,
                        onValueChange = { portInput = it.filter { ch -> ch.isDigit() }.take(5) },
                        modifier = Modifier.weight(1f),
                        label = { Text("Port") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        shape = RoundedCornerShape(14.dp),
                        colors = textFieldColors
                    )
                }

                OutlinedTextField(
                    value = codeInput,
                    onValueChange = { codeInput = it.filter { ch -> ch.isDigit() }.take(6) },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("6-Digit Pairing Code") },
                    placeholder = { Text("Enter code from Harley Desktop", color = TextMuted) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    shape = RoundedCornerShape(14.dp),
                    colors = textFieldColors
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Use HTTPS / WSS (TLS)",
                        style = MaterialTheme.typography.bodyMedium,
                        color = TextSecondary
                    )
                    Switch(
                        checked = useTls,
                        onCheckedChange = { useTls = it },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = CharcoalVoid,
                            checkedTrackColor = MoltenAmber,
                            uncheckedThumbColor = TextSecondary,
                            uncheckedTrackColor = CharcoalElevated
                        )
                    )
                }

                if (showQrField) {
                    OutlinedTextField(
                        value = qrInput,
                        onValueChange = { raw ->
                            qrInput = raw
                            parseQrPayload(raw)?.let { (parsedHost, parsedPort, parsedCode) ->
                                if (parsedHost.isNotBlank()) hostInput = parsedHost
                                if (parsedPort != null) portInput = parsedPort.toString()
                                if (parsedCode.isNotBlank()) codeInput = parsedCode
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text("QR Payload (harley://pair?... or JSON)") },
                        shape = RoundedCornerShape(14.dp),
                        colors = textFieldColors
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = {
                            val parsedPort = portInput.toIntOrNull() ?: 4789
                            onPair(hostInput.trim(), parsedPort, codeInput.trim(), useTls, qrInput.ifBlank { null })
                        },
                        enabled = !isBusy && hostInput.isNotBlank() && codeInput.length >= 6,
                        modifier = Modifier.weight(1.3f),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = MoltenAmber,
                            contentColor = CharcoalVoid
                        )
                    ) {
                        if (isBusy) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                color = CharcoalVoid,
                                strokeWidth = 2.dp
                            )
                        } else {
                            Icon(Icons.Rounded.Verified, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Pair Device", style = MaterialTheme.typography.labelLarge)
                        }
                    }

                    OutlinedButton(
                        onClick = { showQrField = !showQrField },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(14.dp),
                        border = BorderStroke(1.dp, CharcoalBorder),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = BrightAmber)
                    ) {
                        Icon(Icons.Rounded.QrCodeScanner, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("QR Payload")
                    }
                }

                if (!feedbackMessage.isNullOrBlank()) {
                    Text(
                        text = feedbackMessage,
                        style = MaterialTheme.typography.bodyMedium,
                        color = BrightAmber
                    )
                }
            }
        }

        // Security Fingerprint & Crypto Proof Card
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(20.dp),
            color = CharcoalCard,
            border = BorderStroke(1.dp, CharcoalBorder)
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Rounded.Fingerprint,
                        contentDescription = null,
                        tint = MoltenAmber,
                        modifier = Modifier.size(20.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "SECURITY FINGERPRINT",
                        style = MaterialTheme.typography.labelMedium,
                        color = TextSecondary
                    )
                }

                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    color = CharcoalElevated
                ) {
                    Text(
                        text = config.fingerprint.ifBlank { "Not paired — SHA-256 fingerprint generated on pairing" },
                        style = MaterialTheme.typography.labelMedium,
                        color = if (config.fingerprint.isNotBlank()) BrightAmber else TextMuted,
                        modifier = Modifier.padding(12.dp)
                    )
                }

                Text(
                    text = "Auth: Bearer Token + HMAC-SHA256 Signed Requests • Storage: AndroidX AES-256-GCM EncryptedPrefs",
                    style = MaterialTheme.typography.bodyMedium,
                    color = TextMuted
                )

                Text(
                    text = "Device ID: ${config.deviceId} (${config.deviceName})",
                    style = MaterialTheme.typography.labelSmall,
                    color = TextSecondary
                )
            }
        }

        // Live Connection Diagnostics Card
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(20.dp),
            color = CharcoalCard,
            border = BorderStroke(1.dp, CharcoalBorder)
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    text = "LIVE CONNECTION DIAGNOSTICS",
                    style = MaterialTheme.typography.labelMedium,
                    color = TextSecondary
                )

                DiagnosticRow("Push WebSocket", connectionState.name)
                DiagnosticRow("Gateway HTTP", health?.let { if (it.ok) "ONLINE (${it.latencyMs}ms)" else "OFFLINE (${it.error ?: it.status})" } ?: "Not tested yet")
                DiagnosticRow("Firewall Guard", health?.let { if (it.firewallActive) "ACTIVE" else "BYPASSED" } ?: "—")
                DiagnosticRow("Chrome Bridge", health?.let { if (it.bridgeConnected) "CONNECTED" else "IDLE" } ?: "—")

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(
                        onClick = {
                            onRunDiagnostics(hostInput.trim(), portInput.toIntOrNull() ?: 4789, useTls)
                        },
                        enabled = !isBusy,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, MoltenAmber.copy(alpha = 0.6f)),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = BrightAmber)
                    ) {
                        Icon(Icons.Rounded.NetworkCheck, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Ping Gateway")
                    }

                    OutlinedButton(
                        onClick = onSendPushTest,
                        enabled = config.isPaired && !isBusy,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, CharcoalBorder),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = TextPrimary)
                    ) {
                        Icon(Icons.Rounded.NotificationsActive, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Test Push")
                    }
                }

                if (config.isPaired) {
                    OutlinedButton(
                        onClick = onUnpair,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, StatusDanger.copy(alpha = 0.6f)),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = StatusDanger)
                    ) {
                        Icon(Icons.Rounded.LinkOff, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Unpair & Clear Encrypted Token")
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))
    }
}

@Composable
private fun DiagnosticRow(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(text = label, style = MaterialTheme.typography.bodyMedium, color = TextSecondary)
        Text(
            text = value,
            style = MaterialTheme.typography.labelMedium,
            color = when {
                value.startsWith("ONLINE") || value == "CONNECTED" || value == "ACTIVE" -> StatusAllow
                value.startsWith("OFFLINE") || value == "AUTH_ERROR" -> StatusDanger
                else -> BrightAmber
            }
        )
    }
}

private fun parseQrPayload(raw: String): Triple<String, Int?, String>? {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) return null
    if (trimmed.startsWith("harley://")) {
        val query = trimmed.substringAfter("?", "")
        val params = query.split("&").mapNotNull { part ->
            val kv = part.split("=", limit = 2)
            if (kv.size == 2) kv[0] to kv[1] else null
        }.toMap()
        val host = params["host"].orEmpty()
        val port = params["port"]?.toIntOrNull()
        val code = params["code"].orEmpty()
        return Triple(host, port, code)
    }
    // Simple JSON payload fallback: {"host":"...","port":4789,"code":"123456"}
    val host = Regex("\"host\"\\s*:\\s*\"([^\"]+)\"").find(trimmed)?.groupValues?.get(1).orEmpty()
    val port = Regex("\"port\"\\s*:\\s*(\\d+)").find(trimmed)?.groupValues?.get(1)?.toIntOrNull()
    val code = Regex("\"code\"\\s*:\\s*\"?(\\d{6})\"?").find(trimmed)?.groupValues?.get(1).orEmpty()
    if (host.isNotBlank() || code.isNotBlank()) {
        return Triple(host, port, code)
    }
    return null
}
