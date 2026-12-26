package com.purvajservices.crm.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.purvajservices.crm.*
import java.net.URLEncoder

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LeadsScreen(
    leads: List<LeadItem>,
    stats: CrmStats,
    selectedStatus: String,
    searchQuery: String,
    refreshing: Boolean,
    onSelectStatus: (String) -> Unit,
    onChangeSearch: (String) -> Unit,
    onRefresh: () -> Unit,
    onOpenLead: (LeadItem) -> Unit
) {
    val context = LocalContext.current

    Column(modifier = Modifier.fillMaxSize().background(PurvajColors.Background)) {
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = onRefresh,
            modifier = Modifier.fillMaxSize()
        ) {
            LazyColumn(
                contentPadding = PaddingValues(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        KpiTile("New", stats.newCount, true, Modifier.weight(1f))
                        KpiTile("Today", stats.todayCount, false, Modifier.weight(1f))
                        KpiTile("Visits", stats.siteVisitCount, false, Modifier.weight(1f))
                        KpiTile("Total", stats.total, false, Modifier.weight(1f))
                    }
                }

                item {
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = onChangeSearch,
                        placeholder = { Text("Search name, phone, area, ref...") },
                        leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedContainerColor = Color.White,
                            unfocusedContainerColor = Color.White
                        )
                    )
                }

                item {
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        StatusChip("All", selectedStatus.isEmpty()) { onSelectStatus("") }
                        LEAD_STATUSES.forEach { st ->
                            StatusChip(statusLabel(st), selectedStatus == st) { onSelectStatus(st) }
                        }
                    }
                }

                if (leads.isEmpty()) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(18.dp),
                            color = Color.White,
                            modifier = Modifier.fillMaxWidth().padding(top = 8.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(32.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Text("No client requests yet", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                                Spacer(Modifier.height(6.dp))
                                Text(
                                    "Pull down to refresh. New leads from Purvaj and your connected websites will appear here.",
                                    fontSize = 13.sp,
                                    color = PurvajColors.Muted
                                )
                            }
                        }
                    }
                } else {
                    items(leads, key = { it.id }) { lead ->
                        val (bg, fg) = statusColors(lead.status)
                        val waMsg = URLEncoder.encode(
                            "Hello ${lead.fullName}, thank you for contacting ${lead.siteName} (Ref: ${lead.referenceId}).",
                            "UTF-8"
                        )
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = Color.White,
                            shadowElevation = 1.dp,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onOpenLead(lead) }
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Row(
                                    verticalAlignment = Alignment.Top,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                        Text(
                                            lead.fullName,
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = PurvajColors.Charcoal
                                        )
                                        Text(
                                            listOf(lead.serviceNeeded, lead.cityArea)
                                                .filter { it.isNotBlank() }
                                                .joinToString(" • ")
                                                .ifBlank { lead.phone },
                                            fontSize = 13.sp,
                                            color = PurvajColors.Muted,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                    Surface(color = bg, shape = RoundedCornerShape(999.dp)) {
                                        Text(
                                            statusLabel(lead.status).uppercase(),
                                            color = fg,
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.ExtraBold,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                        )
                                    }
                                }

                                Spacer(Modifier.height(10.dp))
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Surface(color = Color(0x1F9E6327), shape = RoundedCornerShape(999.dp)) {
                                        Text(
                                            lead.referenceId,
                                            color = Color(0xFF7C4B1A),
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                        )
                                    }
                                }

                                Spacer(Modifier.height(12.dp))
                                HorizontalDivider(color = Color(0x141E242B))
                                Spacer(Modifier.height(10.dp))

                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(
                                        onClick = {
                                            context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${lead.phone}")))
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.Charcoal),
                                        shape = RoundedCornerShape(10.dp),
                                        contentPadding = PaddingValues(vertical = 8.dp),
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Icon(Icons.Default.Call, contentDescription = null, modifier = Modifier.size(15.dp))
                                        Spacer(Modifier.width(5.dp))
                                        Text("Call ${lead.phone}", fontSize = 12.sp, maxLines = 1)
                                    }
                                    Button(
                                        onClick = {
                                            context.startActivity(
                                                Intent(
                                                    Intent.ACTION_VIEW,
                                                    Uri.parse("https://wa.me/${formatWaDigits(lead.phone)}?text=$waMsg")
                                                )
                                            )
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.WhatsApp),
                                        shape = RoundedCornerShape(10.dp),
                                        contentPadding = PaddingValues(vertical = 8.dp),
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Icon(Icons.AutoMirrored.Filled.Chat, contentDescription = null, modifier = Modifier.size(15.dp))
                                        Spacer(Modifier.width(5.dp))
                                        Text("WhatsApp", fontSize = 12.sp)
                                    }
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
private fun KpiTile(label: String, value: Int, accent: Boolean, modifier: Modifier) {
    Surface(
        color = if (accent) PurvajColors.Charcoal else Color.White,
        shape = RoundedCornerShape(14.dp),
        modifier = modifier
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(vertical = 12.dp)
        ) {
            Text(
                label.uppercase(),
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                color = if (accent) PurvajColors.BronzeLight else PurvajColors.Muted
            )
            Text(
                value.toString(),
                fontSize = 21.sp,
                fontWeight = FontWeight.ExtraBold,
                color = if (accent) Color.White else PurvajColors.Charcoal
            )
        }
    }
}

@Composable
private fun StatusChip(label: String, active: Boolean, onClick: () -> Unit) {
    Surface(
        color = if (active) PurvajColors.Charcoal else Color.White,
        shape = RoundedCornerShape(999.dp),
        modifier = Modifier.clickable(onClick = onClick)
    ) {
        Text(
            label,
            color = if (active) Color.White else PurvajColors.Charcoal,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
        )
    }
}
