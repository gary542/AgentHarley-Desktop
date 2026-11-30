package com.harley.companion.service

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.harley.companion.data.HarleyApiClient
import com.harley.companion.data.HarleySessionStore
import com.harley.companion.data.PushMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Handles inline Approve / Deny notification actions for Harley Firewall HITL alerts,
 * and auto-starts HarleyPushService after device reboot when already paired.
 */
class FirewallActionReceiver : BroadcastReceiver() {

    companion object {
        private const val TAG = "FirewallActionReceiver"
        const val ACTION_APPROVE = "com.harley.companion.ACTION_FIREWALL_APPROVE"
        const val ACTION_DENY = "com.harley.companion.ACTION_FIREWALL_DENY"
        const val EXTRA_APPROVAL_ID = "extra_approval_id"
        const val EXTRA_NOTIFICATION_ID = "extra_notification_id"
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED -> {
                val api = HarleyApiClient(context.applicationContext)
                if (api.loadConfig().isPaired) {
                    Log.i(TAG, "Boot completed with active Harley pairing; starting push service")
                    HarleyPushService.start(context.applicationContext)
                }
            }

            ACTION_APPROVE, ACTION_DENY -> {
                val approved = intent.action == ACTION_APPROVE
                val approvalId = intent.getStringExtra(EXTRA_APPROVAL_ID) ?: return
                val notificationId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, -1)

                val pendingResult = goAsync()
                CoroutineScope(Dispatchers.IO).launch {
                    try {
                        val api = HarleyApiClient(context.applicationContext)
                        val result = api.submitFirewallDecision(
                            approvalId = approvalId,
                            approved = approved,
                            reason = if (approved) "Approved via Android Notification" else "Denied via Android Notification"
                        )
                        if (notificationId != -1) {
                            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                            nm.cancel(notificationId)
                        }
                        val verdictLabel = if (approved) "Approved" else "Denied"
                        val outcomeText = if (result.isSuccess) {
                            "Firewall request $approvalId $verdictLabel from notification."
                        } else {
                            "Failed to send $verdictLabel for $approvalId: ${result.exceptionOrNull()?.message}"
                        }
                        HarleySessionStore.appendMessage(
                            PushMessage(
                                type = "info",
                                title = "Firewall $verdictLabel",
                                body = outcomeText,
                                approvalId = approvalId
                            )
                        )
                    } catch (e: Exception) {
                        Log.e(TAG, "Error submitting inline firewall decision", e)
                    } finally {
                        pendingResult.finish()
                    }
                }
            }
        }
    }
}
