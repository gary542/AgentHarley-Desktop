package com.harley.companion.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.harley.companion.data.FirewallApproval
import com.harley.companion.ui.theme.BrightAmber
import com.harley.companion.ui.theme.CharcoalBorder
import com.harley.companion.ui.theme.CharcoalCard
import com.harley.companion.ui.theme.CharcoalElevated
import com.harley.companion.ui.theme.CharcoalSurface
import com.harley.companion.ui.theme.CharcoalVoid
import com.harley.companion.ui.theme.EmberContainer
import com.harley.companion.ui.theme.MoltenAmber
import com.harley.companion.ui.theme.StatusAllow
import com.harley.companion.ui.theme.StatusDanger
import com.harley.companion.ui.theme.StatusWarn
import com.harley.companion.ui.theme.TextMuted
import com.harley.companion.ui.theme.TextPrimary
import com.harley.companion.ui.theme.TextSecondary
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun ApprovalsScreen(
    approvals: List<FirewallApproval>,
    onRefresh: () -> Unit,
    onDecision: (approvalId: String, approved: Boolean) -> Unit
) {
    var showResolved by remember { mutableStateOf(false) }

    val pendingCount = approvals.count { it.status.equals("pending", ignoreCase = true) }
    val filtered = remember(approvals, showResolved) {
        if (showResolved) approvals else approvals.filter { it.status.equals("pending", ignoreCase = true) }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(listOf(CharcoalVoid, CharcoalSurface, CharcoalVoid))
            )
            .padding(horizontal = 16.dp)
    ) {
        Spacer(modifier = Modifier.height(10.dp))

        // Header & Filter Bar
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text(
                    text = "FIREWALL HITL QUEUE",
                    style = MaterialTheme.typography.labelMedium,
                    color = BrightAmber
                )
                Text(
                    text = "$pendingCount pending security decision${if (pendingCount == 1) "" else "s"}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = TextSecondary
                )
            }
            IconButton(onClick = onRefresh) {
                Icon(
                    imageVector = Icons.Rounded.Refresh,
                    contentDescription = "Refresh approvals",
                    tint = MoltenAmber
                )
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = !showResolved,
                onClick = { showResolved = false },
                label = { Text("Pending ($pendingCount)") },
                colors = FilterChipDefaults.filterChipColors(
                    selectedContainerColor = EmberContainer,
                    selectedLabelColor = BrightAmber,
                    containerColor = CharcoalCard,
                    labelColor = TextSecondary
                ),
                border = FilterChipDefaults.filterChipBorder(
                    enabled = true,
                    selected = !showResolved,
                    borderColor = CharcoalBorder,
                    selectedBorderColor = MoltenAmber
                )
            )
            FilterChip(
                selected = showResolved,
                onClick = { showResolved = true },
                label = { Text("All (${approvals.size})") },
                colors = FilterChipDefaults.filterChipColors(
                    selectedContainerColor = EmberContainer,
                    selectedLabelColor = BrightAmber,
                    containerColor = CharcoalCard,
                    labelColor = TextSecondary
                ),
                border = FilterChipDefaults.filterChipBorder(
                    enabled = true,
                    selected = showResolved,
                    borderColor = CharcoalBorder,
                    selectedBorderColor = MoltenAmber
                )
            )
        }

        Spacer(modifier = Modifier.height(10.dp))

        if (filtered.isEmpty()) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(
                        imageVector = Icons.Rounded.VerifiedUser,
                        contentDescription = null,
                        tint = StatusAllow.copy(alpha = 0.75f),
                        modifier = Modifier.size(48.dp)
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                    Text(
                        text = "All Clear — Firewall Guard Active",
                        style = MaterialTheme.typography.titleMedium,
                        color = TextPrimary
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Sensitive browser or shell actions will appear here and trigger an Android notification with Approve / Deny buttons.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = TextMuted
                    )
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(bottom = 18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                items(filtered, key = { it.id }) { approval ->
                    FirewallApprovalCard(
                        approval = approval,
                        onApprove = { onDecision(approval.id, true) },
                        onDeny = { onDecision(approval.id, false) }
                    )
                }
            }
        }
    }
}

@Composable
private fun FirewallApprovalCard(
    approval: FirewallApproval,
    onApprove: () -> Unit,
    onDeny: () -> Unit
) {
    val riskColor = when {
        approval.threatScore >= 80 -> StatusDanger
        approval.threatScore >= 50 -> StatusWarn
        else -> StatusAllow
    }
    val isPending = approval.status.equals("pending", ignoreCase = true)

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        color = CharcoalCard,
        border = BorderStroke(
            width = 1.dp,
            color = if (isPending) riskColor.copy(alpha = 0.55f) else CharcoalBorder
        )
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Rounded.Security,
                        contentDescription = null,
                        tint = riskColor,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = approval.severity.uppercase(),
                        style = MaterialTheme.typography.labelMedium,
                        color = riskColor,
                        fontWeight = FontWeight.Bold
                    )
                }

                // Threat Score Pill Badge
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = riskColor.copy(alpha = 0.16f),
                    border = BorderStroke(1.dp, riskColor.copy(alpha = 0.45f))
                ) {
                    Text(
                        text = "RISK ${approval.threatScore}/100",
                        style = MaterialTheme.typography.labelSmall,
                        color = riskColor,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(10.dp))

            Text(
                text = approval.displayAction(),
                style = MaterialTheme.typography.titleMedium,
                color = TextPrimary
            )

            if (approval.target.isNotBlank()) {
                Spacer(modifier = Modifier.height(4.dp))
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = CharcoalElevated
                ) {
                    Text(
                        text = approval.target,
                        style = MaterialTheme.typography.labelMedium,
                        color = BrightAmber,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }
            }

            if (approval.reason.isNotBlank()) {
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = approval.reason,
                    style = MaterialTheme.typography.bodyMedium,
                    color = TextSecondary
                )
            }

            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = "ID: ${approval.id.take(12)}  •  ${formatTime(approval.requestedAt)}",
                style = MaterialTheme.typography.labelSmall,
                color = TextMuted
            )

            Spacer(modifier = Modifier.height(12.dp))

            if (isPending) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        onClick = onApprove,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = StatusAllow,
                            contentColor = CharcoalVoid
                        )
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Check,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Approve", style = MaterialTheme.typography.labelLarge)
                    }
                    OutlinedButton(
                        onClick = onDeny,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, StatusDanger),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = StatusDanger)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Deny", style = MaterialTheme.typography.labelLarge)
                    }
                }
            } else {
                val approved = approval.status.equals("approved", ignoreCase = true)
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = (if (approved) StatusAllow else StatusDanger).copy(alpha = 0.14f)
                ) {
                    Text(
                        text = if (approved) "APPROVED" else "DENIED",
                        style = MaterialTheme.typography.labelMedium,
                        color = if (approved) StatusAllow else StatusDanger,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                    )
                }
            }
        }
    }
}

private fun formatTime(ts: Long): String =
    SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date(ts))
