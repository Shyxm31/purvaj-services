package com.purvajservices.crm.ui

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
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
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.*

private fun csvCell(v: Any?): String {
    var s = v?.toString() ?: ""
    if (s.startsWith("=") || s.startsWith("+") || s.startsWith("-") || s.startsWith("@") || s.startsWith("\t") || s.startsWith("\r")) {
        s = "'$s"
    }
    return "\"${s.replace("\"", "\"\"")}\""
}

fun buildLabourCsv(logs: List<LabourLogItem>): String {
    val header = listOf(
        "Date", "Worker Name", "Role", "Work Site", "Shift", "Attendance",
        "Daily Wage", "Overtime", "Total Payable", "Advance Paid", "Balance Due", "Payment Status", "Notes"
    ).joinToString(",") { csvCell(it) }
    val rows = logs.map {
        listOf(
            it.workDate, it.workerName, it.role, it.workSite, it.shift, it.attendance,
            it.dailyWage.toLong(), it.overtimePay.toLong(), it.wagePayable.toLong(),
            it.advancePaid.toLong(), it.balanceDue.toLong(), it.paymentStatus, it.notes
        ).joinToString(",") { c -> csvCell(c) }
    }
    return (listOf(header) + rows).joinToString("\r\n")
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LabourScreen(
    workers: List<WorkerItem>,
    logs: List<LabourLogItem>,
    summary: LabourSummary,
    shiftFilter: String,
    payFilter: String,
    searchQuery: String,
    onSelectShift: (String) -> Unit,
    onSelectPay: (String) -> Unit,
    onChangeSearch: (String) -> Unit,
    onQuickLogWorker: (WorkerItem) -> Unit,
    onRefresh: () -> Unit,
    serverUrl: String,
    token: String
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val workersById = remember(workers) { workers.associateBy { it.id } }

    var deleteTarget by remember { mutableStateOf<LabourLogItem?>(null) }
    var showProfileDialog by remember { mutableStateOf(false) }
    var editingWorker by remember { mutableStateOf<WorkerItem?>(null) }
    var deleteWorkerTarget by remember { mutableStateOf<WorkerItem?>(null) }

    val csvLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("text/csv")
    ) { uri ->
        if (uri != null) {
            try {
                context.contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(buildLabourCsv(logs).toByteArray(Charsets.UTF_8))
                }
                Toast.makeText(context, "Saved labour CSV (${logs.size} rows)", Toast.LENGTH_SHORT).show()
            } catch (e: Exception) {
                Toast.makeText(context, e.message ?: "CSV save failed", Toast.LENGTH_SHORT).show()
            }
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(PurvajColors.Background),
        contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 14.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                    Text("Labour & Profiles", fontSize = 21.sp, fontWeight = FontWeight.ExtraBold)
                    Text("Tap any profile to log today's shift fast", fontSize = 13.sp, color = PurvajColors.Muted)
                }
                FilledTonalButton(
                    onClick = {
                        if (logs.isEmpty()) {
                            Toast.makeText(context, "No labour logs to export yet.", Toast.LENGTH_SHORT).show()
                        } else {
                            csvLauncher.launch("purvaj-labour-logs.csv")
                        }
                    },
                    shape = RoundedCornerShape(999.dp),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
                ) {
                    Icon(Icons.Default.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("CSV", fontSize = 12.5.sp, fontWeight = FontWeight.Bold)
                }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                LabKpi("Balance Due", "₹${summary.balanceDue.toLong()}", true, Modifier.weight(1f))
                LabKpi("Total Wage", "₹${summary.totalPayable.toLong()}", false, Modifier.weight(1f))
                LabKpi("Day / Night", "${summary.dayCount} / ${summary.nightCount}", false, Modifier.weight(1f))
            }
        }

        // Labour Profiles Card (photo, role, default shift, daily wage)
        item {
            Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text("Worker Profiles (${workers.size})", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            Text("Set name, photo, shift & wage once", fontSize = 11.5.sp, color = PurvajColors.Muted)
                        }
                        FilledTonalButton(
                            onClick = {
                                editingWorker = null
                                showProfileDialog = true
                            },
                            shape = RoundedCornerShape(999.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Profile", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }

                    if (workers.isEmpty()) {
                        Text(
                            "No worker profiles yet. Add your regular team once, then log daily attendance in seconds!",
                            fontSize = 12.5.sp,
                            color = PurvajColors.Muted
                        )
                    } else {
                        workers.forEach { w ->
                            Surface(
                                color = PurvajColors.Background,
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onQuickLogWorker(w) }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 9.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    WorkerAvatar(name = w.fullName, photoData = w.photoData, size = 44.dp)
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(w.fullName, fontSize = 14.5.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(
                                            "${w.role} • ${shiftLabel(w.defaultShift)} • ₹${w.defaultDailyWage.toLong()}/day",
                                            fontSize = 11.5.sp,
                                            color = PurvajColors.Muted,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                    IconButton(
                                        onClick = {
                                            editingWorker = w
                                            showProfileDialog = true
                                        },
                                        modifier = Modifier.size(34.dp)
                                    ) {
                                        Icon(Icons.Default.Edit, contentDescription = "Edit profile", tint = PurvajColors.Charcoal, modifier = Modifier.size(18.dp))
                                    }
                                    IconButton(
                                        onClick = { deleteWorkerTarget = w },
                                        modifier = Modifier.size(34.dp)
                                    ) {
                                        Icon(Icons.Default.DeleteOutline, contentDescription = "Remove profile", tint = PurvajColors.Danger, modifier = Modifier.size(18.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        item {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = onChangeSearch,
                placeholder = { Text("Search worker or work site...") },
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
                FilterPill("All Shifts", shiftFilter.isEmpty()) { onSelectShift("") }
                LABOUR_SHIFTS.forEach { sh ->
                    FilterPill(shiftLabel(sh), shiftFilter == sh) { onSelectShift(sh) }
                }
            }
        }

        item {
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                FilterPill("All Pay", payFilter.isEmpty()) { onSelectPay("") }
                LABOUR_PAY_STATUSES.forEach { p ->
                    FilterPill(p.replaceFirstChar { it.uppercase() }, payFilter == p) { onSelectPay(p) }
                }
            }
        }

        if (logs.isEmpty()) {
            item {
                Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier.padding(28.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("No labour entries yet", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                        Spacer(Modifier.height(4.dp))
                        Text("Tap a worker profile above or the center + Log button.", fontSize = 13.sp, color = PurvajColors.Muted)
                    }
                }
            }
        } else {
            items(logs, key = { it.id }) { item ->
                val photo = workersById[item.workerId]?.photoData ?: ""
                val shiftBg = when (item.shift) {
                    "night" -> PurvajColors.Charcoal
                    "both" -> Color(0xFFEDE9FE)
                    else -> Color(0xFFFEF3C7)
                }
                val shiftFg = when (item.shift) {
                    "night" -> Color(0xFFFDE68A)
                    "both" -> Color(0xFF5B21B6)
                    else -> Color(0xFF92400E)
                }
                val payBg = when (item.paymentStatus) {
                    "paid" -> PurvajColors.OkBg
                    "partial" -> Color(0xFFFFEDD5)
                    else -> PurvajColors.DangerBg
                }
                val payFg = when (item.paymentStatus) {
                    "paid" -> PurvajColors.Ok
                    "partial" -> Color(0xFF9A3412)
                    else -> PurvajColors.Danger
                }

                Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                modifier = Modifier.weight(1f).padding(end = 8.dp)
                            ) {
                                WorkerAvatar(name = item.workerName, photoData = photo, size = 38.dp)
                                Column {
                                    Text(item.workerName, fontSize = 15.5.sp, fontWeight = FontWeight.Bold)
                                    Text("${item.workSite} • ${item.workDate}", fontSize = 12.sp, color = PurvajColors.Muted)
                                }
                            }
                            Surface(color = shiftBg, shape = RoundedCornerShape(999.dp)) {
                                Text(
                                    shiftLabel(item.shift).uppercase(),
                                    color = shiftFg,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                )
                            }
                        }

                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            MiniBadge(item.role, PurvajColors.Linen, PurvajColors.Charcoal)
                            MiniBadge(attendanceLabel(item.attendance), PurvajColors.Linen, PurvajColors.Charcoal)
                            MiniBadge(item.paymentStatus.uppercase(), payBg, payFg)
                        }

                        Text(
                            "Wage ₹${item.wagePayable.toLong()} • Advance ₹${item.advancePaid.toLong()} • Due ₹${item.balanceDue.toLong()}" +
                                if (item.notes.isNotBlank()) "\n${item.notes}" else "",
                            fontSize = 12.5.sp,
                            color = PurvajColors.Muted
                        )

                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    val next = if (item.paymentStatus == "paid") "unpaid" else "paid"
                                    scope.launch {
                                        try {
                                            CrmApiClient.updateLabourPayment(serverUrl, token, item.id, next)
                                            onRefresh()
                                        } catch (e: Exception) {
                                            Toast.makeText(context, e.message ?: "Error", Toast.LENGTH_SHORT).show()
                                        }
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.Bronze),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                            ) { Text(if (item.paymentStatus == "paid") "Mark Unpaid" else "Mark Paid", fontSize = 12.sp) }

                            FilledTonalButton(
                                onClick = { deleteTarget = item },
                                colors = ButtonDefaults.filledTonalButtonColors(
                                    containerColor = PurvajColors.DangerBg,
                                    contentColor = PurvajColors.Danger
                                ),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                            ) { Text("Delete", fontSize = 12.sp) }
                        }
                    }
                }
            }
        }
    }

    if (showProfileDialog) {
        WorkerProfileDialog(
            existing = editingWorker,
            serverUrl = serverUrl,
            token = token,
            onDismiss = { showProfileDialog = false },
            onSaved = {
                showProfileDialog = false
                onRefresh()
            }
        )
    }

    val wt = deleteWorkerTarget
    if (wt != null) {
        AlertDialog(
            onDismissRequest = { deleteWorkerTarget = null },
            title = { Text("Remove Profile?") },
            text = { Text("Remove ${wt.fullName}'s profile? Past wage logs stay safe.") },
            confirmButton = {
                Button(
                    onClick = {
                        deleteWorkerTarget = null
                        scope.launch {
                            try {
                                CrmApiClient.deleteWorker(serverUrl, token, wt.id)
                                onRefresh()
                            } catch (e: Exception) {
                                Toast.makeText(context, e.message ?: "Remove failed", Toast.LENGTH_SHORT).show()
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.Danger)
                ) { Text("Remove") }
            },
            dismissButton = { TextButton(onClick = { deleteWorkerTarget = null }) { Text("Cancel") } }
        )
    }

    val target = deleteTarget
    if (target != null) {
        AlertDialog(
            onDismissRequest = { deleteTarget = null },
            title = { Text("Delete Labour Log?") },
            text = { Text("Remove entry for ${target.workerName} on ${target.workDate}?") },
            confirmButton = {
                Button(
                    onClick = {
                        deleteTarget = null
                        scope.launch {
                            try {
                                CrmApiClient.deleteLabourLog(serverUrl, token, target.id)
                                onRefresh()
                            } catch (e: Exception) {
                                Toast.makeText(context, e.message ?: "Delete failed", Toast.LENGTH_SHORT).show()
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.Danger)
                ) { Text("Delete") }
            },
            dismissButton = { TextButton(onClick = { deleteTarget = null }) { Text("Cancel") } }
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun WorkerProfileDialog(
    existing: WorkerItem?,
    serverUrl: String,
    token: String,
    onDismiss: () -> Unit,
    onSaved: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var name by remember { mutableStateOf(existing?.fullName ?: "") }
    var phone by remember { mutableStateOf(existing?.phone ?: "") }
    var role by remember { mutableStateOf(existing?.role ?: "Painter") }
    var defaultShift by remember { mutableStateOf(existing?.defaultShift ?: "day") }
    var defaultWage by remember { mutableStateOf(existing?.defaultDailyWage?.toLong()?.toString() ?: "800") }
    var photoData by remember { mutableStateOf(existing?.photoData ?: "") }
    var saving by remember { mutableStateOf(false) }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            val encoded = encodePhotoToDataUri(context, uri)
            if (encoded != null) photoData = encoded
            else Toast.makeText(context, "Could not load photo.", Toast.LENGTH_SHORT).show()
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (existing == null) "New Worker Profile" else "Edit Profile") },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                // Tap avatar to upload photo
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Box(modifier = Modifier.clickable { picker.launch("image/*") }) {
                        WorkerAvatar(name = name.ifBlank { "?" }, photoData = photoData, size = 76.dp, borderColor = PurvajColors.Bronze)
                        Box(
                            modifier = Modifier
                                .size(26.dp)
                                .clip(CircleShape)
                                .background(PurvajColors.Bronze)
                                .align(Alignment.BottomEnd),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Default.CameraAlt, contentDescription = "Pick photo", tint = Color.White, modifier = Modifier.size(14.dp))
                        }
                    }
                    Spacer(Modifier.height(4.dp))
                    Text("Tap photo to choose from gallery", fontSize = 11.sp, color = PurvajColors.Muted)
                }

                OutlinedTextField(name, { name = it }, label = { Text("Full Name *") }, singleLine = true)
                OutlinedTextField(phone, { phone = it }, label = { Text("Phone (optional)") }, singleLine = true)
                OutlinedTextField(defaultWage, { defaultWage = it }, label = { Text("Default Daily Wage (₹) *") }, singleLine = true)

                Text("ROLE", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = PurvajColors.Muted)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    WORKER_ROLES.forEach { r -> FilterPill(r, role == r) { role = r } }
                }

                Text("DEFAULT SHIFT", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = PurvajColors.Muted)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    LABOUR_SHIFTS.forEach { s -> FilterPill(shiftLabel(s), defaultShift == s) { defaultShift = s } }
                }

                Text(
                    "Default payment status for new logs: Unpaid",
                    fontSize = 11.sp,
                    color = PurvajColors.Muted
                )
            }
        },
        confirmButton = {
            Button(
                enabled = !saving,
                onClick = {
                    if (name.trim().length < 2) {
                        Toast.makeText(context, "Enter worker name.", Toast.LENGTH_SHORT).show()
                        return@Button
                    }
                    saving = true
                    scope.launch {
                        try {
                            if (existing == null) {
                                CrmApiClient.createWorker(
                                    serverUrl, token, name.trim(), phone.trim(), role,
                                    defaultShift, defaultWage.toDoubleOrNull() ?: 0.0, photoData
                                )
                            } else {
                                CrmApiClient.updateWorker(
                                    serverUrl, token, existing.id, name.trim(), phone.trim(), role,
                                    defaultShift, defaultWage.toDoubleOrNull() ?: 0.0, photoData
                                )
                            }
                            onSaved()
                            Toast.makeText(context, "Profile saved", Toast.LENGTH_SHORT).show()
                        } catch (e: Exception) {
                            Toast.makeText(context, e.message ?: "Save failed", Toast.LENGTH_SHORT).show()
                        } finally {
                            saving = false
                        }
                    }
                }
            ) { Text(if (saving) "Saving..." else "Save Profile") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}

@Composable
fun LogLabourDialog(
    workers: List<WorkerItem>,
    initialWorker: WorkerItem? = null,
    serverUrl: String,
    token: String,
    onDismiss: () -> Unit,
    onSaved: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val todayStr = remember { SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date()) }
    val activeWorkers = remember(workers) { workers.filter { it.isActive } }

    // Default to initialWorker or the very first saved worker profile!
    var selectedWorker by remember {
        mutableStateOf(initialWorker ?: activeWorkers.firstOrNull())
    }
    var isOneOff by remember { mutableStateOf(activeWorkers.isEmpty() && initialWorker == null) }

    // Minimal daily fields the owner fills!
    var workDate by remember { mutableStateOf(todayStr) }
    var workSite by remember { mutableStateOf("") }
    var attendance by remember { mutableStateOf("present") }
    var overtime by remember { mutableStateOf("0") }
    var advance by remember { mutableStateOf("0") }
    var notes by remember { mutableStateOf("") }

    // Only shown if adding a one-off worker without a saved profile
    var tempName by remember { mutableStateOf("") }
    var tempWage by remember { mutableStateOf("800") }
    var tempShift by remember { mutableStateOf("day") }
    var saving by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Quick Log Labour") },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(9.dp)
            ) {
                if (activeWorkers.isNotEmpty()) {
                    Text("SELECT PROFILE", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = PurvajColors.Muted)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        activeWorkers.forEach { w ->
                            val isSel = !isOneOff && selectedWorker?.id == w.id
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                modifier = Modifier
                                    .width(64.dp)
                                    .clickable {
                                        selectedWorker = w
                                        isOneOff = false
                                    }
                            ) {
                                WorkerAvatar(
                                    name = w.fullName,
                                    photoData = w.photoData,
                                    size = 50.dp,
                                    borderColor = if (isSel) PurvajColors.Bronze else Color.Transparent
                                )
                                Text(
                                    w.fullName.substringBefore(" "),
                                    fontSize = 11.sp,
                                    fontWeight = if (isSel) FontWeight.ExtraBold else FontWeight.Medium,
                                    color = if (isSel) PurvajColors.Bronze else PurvajColors.Charcoal,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }

                    val sel = selectedWorker
                    if (!isOneOff && sel != null) {
                        Surface(
                            color = Color(0xFFFFF8EE),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                "${sel.role} • ${shiftLabel(sel.defaultShift)} • ₹${sel.defaultDailyWage.toLong()}/day • Unpaid",
                                color = Color(0xFF6E441A),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                    }
                }

                if (isOneOff) {
                    OutlinedTextField(tempName, { tempName = it }, label = { Text("Temp Worker Name *") }, singleLine = true)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(tempWage, { tempWage = it }, label = { Text("Wage ₹") }, singleLine = true, modifier = Modifier.weight(1f))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        LABOUR_SHIFTS.forEach { s -> FilterPill(shiftLabel(s), tempShift == s) { tempShift = s } }
                    }
                }

                // Only the 6 daily fields!
                OutlinedTextField(workDate, { workDate = it }, label = { Text("Date (auto-detected)") }, singleLine = true)
                OutlinedTextField(workSite, { workSite = it }, label = { Text("Work Site *") }, singleLine = true)

                Text("ATTENDANCE", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = PurvajColors.Muted)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    LABOUR_ATTENDANCE.forEach { a -> FilterPill(attendanceLabel(a), attendance == a) { attendance = a } }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(overtime, { overtime = it }, label = { Text("Overtime ₹") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(advance, { advance = it }, label = { Text("Advance ₹") }, singleLine = true, modifier = Modifier.weight(1f))
                }

                OutlinedTextField(notes, { notes = it }, label = { Text("Note (optional)") }, singleLine = true)

                if (activeWorkers.isNotEmpty()) {
                    TextButton(
                        onClick = { isOneOff = !isOneOff },
                        contentPadding = PaddingValues(0.dp)
                    ) {
                        Text(
                            if (isOneOff) "Pick a saved profile instead" else "+ Log a temporary worker",
                            fontSize = 12.sp,
                            color = PurvajColors.Bronze
                        )
                    }
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !saving,
                onClick = {
                    val w = if (!isOneOff) selectedWorker else null
                    val finalName = w?.fullName ?: tempName.trim()
                    if (finalName.length < 2 || workSite.trim().length < 2) {
                        Toast.makeText(context, "Select/enter a worker and work site.", Toast.LENGTH_SHORT).show()
                        return@Button
                    }
                    saving = true
                    scope.launch {
                        try {
                            CrmApiClient.createLabourLog(
                                serverUrl, token,
                                workerId = w?.id,
                                workerName = finalName,
                                role = w?.role ?: "Painter",
                                workSite = workSite.trim(),
                                workDate = workDate.trim().ifBlank { todayStr },
                                shift = w?.defaultShift ?: tempShift,
                                attendance = attendance,
                                dailyWage = w?.defaultDailyWage ?: (tempWage.toDoubleOrNull() ?: 0.0),
                                overtimePay = overtime.toDoubleOrNull() ?: 0.0,
                                advancePaid = advance.toDoubleOrNull() ?: 0.0,
                                paymentStatus = "unpaid",
                                notes = notes.trim(),
                                saveWorker = false
                            )
                            onSaved()
                            onDismiss()
                            Toast.makeText(context, "Logged $finalName (Unpaid)", Toast.LENGTH_SHORT).show()
                        } catch (e: Exception) {
                            Toast.makeText(context, e.message ?: "Save failed", Toast.LENGTH_SHORT).show()
                        } finally {
                            saving = false
                        }
                    }
                }
            ) { Text(if (saving) "Saving..." else "Save Log") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}

@Composable
private fun LabKpi(label: String, value: String, dark: Boolean, modifier: Modifier) {
    Surface(
        color = if (dark) PurvajColors.Charcoal else Color.White,
        shape = RoundedCornerShape(14.dp),
        modifier = modifier
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(vertical = 11.dp, horizontal = 4.dp)) {
            Text(label.uppercase(), fontSize = 9.5.sp, fontWeight = FontWeight.Bold, color = if (dark) PurvajColors.BronzeLight else PurvajColors.Muted)
            Text(value, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = if (dark) Color.White else PurvajColors.Charcoal, maxLines = 1)
        }
    }
}

@Composable
private fun FilterPill(label: String, active: Boolean, onClick: () -> Unit) {
    Surface(
        color = if (active) PurvajColors.Charcoal else Color.White,
        shape = RoundedCornerShape(999.dp),
        modifier = Modifier.clickable(onClick = onClick)
    ) {
        Text(
            label,
            color = if (active) Color.White else PurvajColors.Charcoal,
            fontSize = 11.5.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp)
        )
    }
}

@Composable
private fun MiniBadge(text: String, bg: Color, fg: Color) {
    Surface(color = bg, shape = RoundedCornerShape(999.dp)) {
        Text(text, color = fg, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp))
    }
}
