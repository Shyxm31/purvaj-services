package com.purvajservices.crm.ui

import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.purvajservices.crm.*
import kotlinx.coroutines.launch
import java.net.URLEncoder

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LeadDetailDialog(
    leadId: String,
    serverUrl: String,
    token: String,
    onDismiss: () -> Unit,
    onChanged: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var loading by remember { mutableStateOf(true) }
    var lead by remember { mutableStateOf<LeadItem?>(null) }
    var notes by remember { mutableStateOf<List<LeadNote>>(emptyList()) }
    var status by remember { mutableStateOf("new") }
    var priority by remember { mutableStateOf("normal") }
    var followUp by remember { mutableStateOf("") }
    var quote by remember { mutableStateOf("") }
    var noteInput by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }

    LaunchedEffect(leadId) {
        loading = true
        try {
            val res = CrmApiClient.getLeadDetail(serverUrl, token, leadId)
            lead = res.lead
            notes = res.notes
            status = res.lead.status
            priority = res.lead.priority
            followUp = res.lead.followUpDate
            quote = res.lead.quotedAmount?.toLong()?.toString() ?: ""
        } catch (e: Exception) {
            Toast.makeText(context, e.message ?: "Could not load lead", Toast.LENGTH_SHORT).show()
            onDismiss()
        } finally {
            loading = false
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier.fillMaxSize().padding(top = 36.dp),
            shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
            color = Color.White
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        lead?.referenceId ?: "Client Details",
                        fontWeight = FontWeight.ExtraBold,
                        color = PurvajColors.Bronze,
                        fontSize = 15.sp
                    )
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.Close, contentDescription = "Close")
                    }
                }
                HorizontalDivider()

                val current = lead
                if (loading || current == null) {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = PurvajColors.Bronze)
                    }
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState())
                            .padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Column {
                            Text(current.fullName, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
                            Text(
                                listOf(current.phone, current.cityArea).filter { it.isNotBlank() }.joinToString(" • "),
                                fontSize = 13.sp,
                                color = PurvajColors.Muted
                            )
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${current.phone}")))
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.Charcoal),
                                modifier = Modifier.weight(1f)
                            ) { Text("Call") }
                            Button(
                                onClick = {
                                    val msg = URLEncoder.encode(
                                        "Hello ${current.fullName}, regarding your request (${current.referenceId}) with ${current.siteName}.",
                                        "UTF-8"
                                    )
                                    context.startActivity(
                                        Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/${formatWaDigits(current.phone)}?text=$msg"))
                                    )
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.WhatsApp),
                                modifier = Modifier.weight(1f)
                            ) { Text("WhatsApp") }
                            Button(
                                onClick = {
                                    context.startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:${current.phone}")))
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.Bronze),
                                modifier = Modifier.weight(1f)
                            ) { Text("SMS") }
                        }

                        InfoCard("City / Area", current.cityArea.ifBlank { "-" })
                        InfoCard("Service Needed", current.serviceNeeded.ifBlank { "-" })
                        if (current.estimatedRange.isNotBlank()) InfoCard("Website Estimate", current.estimatedRange)
                        if (current.preferredDate.isNotBlank()) InfoCard("Preferred Date", current.preferredDate)
                        if (current.email.isNotBlank()) InfoCard("Email", current.email)
                        current.customFields.forEach { (k, v) -> InfoCard(k, v) }

                        if (current.message.isNotBlank()) {
                            Surface(color = Color(0xFFFFF8EE), shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                                Text(current.message, modifier = Modifier.padding(12.dp), fontSize = 14.sp)
                            }
                        }

                        Text("STATUS", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = PurvajColors.Muted)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            LEAD_STATUSES.forEach { st ->
                                val active = status == st
                                Surface(
                                    color = if (active) PurvajColors.Charcoal else PurvajColors.Background,
                                    shape = RoundedCornerShape(999.dp),
                                    modifier = Modifier.clickable { status = st }
                                ) {
                                    Text(
                                        statusLabel(st),
                                        color = if (active) Color.White else PurvajColors.Charcoal,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                                    )
                                }
                            }
                        }

                        Text("PRIORITY", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = PurvajColors.Muted)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            LEAD_PRIORITIES.forEach { pr ->
                                val active = priority == pr
                                Surface(
                                    color = if (active) PurvajColors.Bronze else PurvajColors.Background,
                                    shape = RoundedCornerShape(999.dp),
                                    modifier = Modifier.clickable { priority = pr }
                                ) {
                                    Text(
                                        pr.uppercase(),
                                        color = if (active) Color.White else PurvajColors.Charcoal,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                                    )
                                }
                            }
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = followUp,
                                onValueChange = { followUp = it },
                                label = { Text("Follow-up YYYY-MM-DD") },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = quote,
                                onValueChange = { quote = it },
                                label = { Text("Quote (₹)") },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(
                                onClick = {
                                    saving = true
                                    scope.launch {
                                        try {
                                            val updated = CrmApiClient.updateLead(
                                                serverUrl, token, current.id, status, priority,
                                                followUp.trim(), quote.trim().toDoubleOrNull()
                                            )
                                            lead = updated
                                            onChanged()
                                            Toast.makeText(context, "Lead updated", Toast.LENGTH_SHORT).show()
                                        } catch (e: Exception) {
                                            Toast.makeText(context, e.message ?: "Update failed", Toast.LENGTH_SHORT).show()
                                        } finally {
                                            saving = false
                                        }
                                    }
                                },
                                enabled = !saving,
                                colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.Bronze),
                                modifier = Modifier.weight(1f)
                            ) { Text("Save Updates") }

                            FilledTonalButton(
                                onClick = { confirmDelete = true },
                                colors = ButtonDefaults.filledTonalButtonColors(
                                    containerColor = PurvajColors.DangerBg,
                                    contentColor = PurvajColors.Danger
                                )
                            ) { Text("Delete") }
                        }

                        if (confirmDelete) {
                            AlertDialog(
                                onDismissRequest = { confirmDelete = false },
                                title = { Text("Delete Lead?") },
                                text = { Text("Remove ${current.fullName} (${current.referenceId})? This cannot be undone.") },
                                confirmButton = {
                                    Button(
                                        onClick = {
                                            confirmDelete = false
                                            scope.launch {
                                                try {
                                                    CrmApiClient.deleteLead(serverUrl, token, current.id)
                                                    onChanged()
                                                    onDismiss()
                                                } catch (e: Exception) {
                                                    Toast.makeText(context, e.message ?: "Delete failed", Toast.LENGTH_SHORT).show()
                                                }
                                            }
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.Danger)
                                    ) { Text("Delete") }
                                },
                                dismissButton = {
                                    TextButton(onClick = { confirmDelete = false }) { Text("Cancel") }
                                }
                            )
                        }

                        HorizontalDivider()
                        Text("CALL & VISIT NOTES", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = PurvajColors.Muted)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(
                                value = noteInput,
                                onValueChange = { noteInput = it },
                                placeholder = { Text("Add note...") },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            Button(
                                onClick = {
                                    if (noteInput.isBlank()) return@Button
                                    saving = true
                                    scope.launch {
                                        try {
                                            CrmApiClient.addNote(serverUrl, token, current.id, noteInput.trim())
                                            noteInput = ""
                                            notes = CrmApiClient.getLeadDetail(serverUrl, token, current.id).notes
                                            onChanged()
                                        } catch (e: Exception) {
                                            Toast.makeText(context, e.message ?: "Could not add note", Toast.LENGTH_SHORT).show()
                                        } finally {
                                            saving = false
                                        }
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.Charcoal)
                            ) { Text("Add") }
                        }

                        notes.forEach { n ->
                            Surface(color = PurvajColors.Background, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(11.dp)) {
                                    Text(n.body, fontSize = 13.5.sp)
                                    Text("${n.authorName} • ${n.createdAt.take(16).replace('T', ' ')}", fontSize = 11.sp, color = PurvajColors.Muted)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun InfoCard(label: String, value: String) {
    Surface(color = PurvajColors.Background, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp)) {
            Text(label.uppercase(), fontSize = 10.sp, fontWeight = FontWeight.Bold, color = PurvajColors.Muted)
            Text(value, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}
