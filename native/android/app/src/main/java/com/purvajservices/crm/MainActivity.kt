package com.purvajservices.crm

import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Engineering
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.purvajservices.crm.ui.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = SessionStore(applicationContext)
        setContent {
            PurvajTheme {
                PurvajCrmRoot(store)
            }
        }
    }
}

private fun leadsCsv(leads: List<LeadItem>): String {
    fun esc(v: Any?): String {
        var s = v?.toString() ?: ""
        if (s.startsWith("=") || s.startsWith("+") || s.startsWith("-") || s.startsWith("@") || s.startsWith("\t") || s.startsWith("\r")) {
            s = "'$s"
        }
        return "\"${s.replace("\"", "\"\"")}\""
    }
    val head = listOf("Reference", "Name", "Phone", "Email", "City / Area", "Service", "Status", "Priority", "Preferred Date", "Estimate", "Quoted", "Message", "Created At")
        .joinToString(",") { esc(it) }
    val body = leads.map {
        listOf(
            it.referenceId, it.fullName, it.phone, it.email, it.cityArea, it.serviceNeeded,
            it.status, it.priority, it.preferredDate, it.estimatedRange, it.quotedAmount?.toLong() ?: "", it.message, it.createdAt
        ).joinToString(",") { c -> esc(c) }
    }
    return (listOf(head) + body).joinToString("\r\n")
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PurvajCrmRoot(store: SessionStore) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val pagerState = rememberPagerState(initialPage = 0, pageCount = { 2 })

    var booting by remember { mutableStateOf(true) }
    var serverUrl by remember { mutableStateOf(store.serverUrl) }
    var anonKey by remember { mutableStateOf(store.supabaseAnonKey) }
    var token by remember { mutableStateOf(store.token) }
    var user by remember { mutableStateOf<UserProfile?>(null) }
    CrmApiClient.supabaseAnonKey = anonKey

    var leads by remember { mutableStateOf<List<LeadItem>>(emptyList()) }
    var stats by remember { mutableStateOf(CrmStats()) }
    var workers by remember { mutableStateOf<List<WorkerItem>>(emptyList()) }
    var labourLogs by remember { mutableStateOf<List<LabourLogItem>>(emptyList()) }
    var labourSummary by remember { mutableStateOf(LabourSummary()) }
    var labShiftFilter by remember { mutableStateOf("") }
    var labPayFilter by remember { mutableStateOf("") }
    var labSearchQuery by remember { mutableStateOf("") }
    var selectedStatus by remember { mutableStateOf("") }
    var searchQuery by remember { mutableStateOf("") }
    var refreshing by remember { mutableStateOf(false) }
    var activeLeadId by remember { mutableStateOf<String?>(null) }

    var showSettingsMenu by remember { mutableStateOf(false) }
    var showLogLabourDialog by remember { mutableStateOf(false) }
    var quickLogWorker by remember { mutableStateOf<WorkerItem?>(null) }

    val leadsCsvLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("text/csv")
    ) { uri ->
        if (uri != null) {
            try {
                context.contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(leadsCsv(leads).toByteArray(Charsets.UTF_8))
                }
                Toast.makeText(context, "Saved leads CSV (${leads.size} rows)", Toast.LENGTH_SHORT).show()
            } catch (e: Exception) {
                Toast.makeText(context, e.message ?: "CSV save failed", Toast.LENGTH_SHORT).show()
            }
        }
    }

    suspend fun syncAll() {
        val currentUser = user ?: return
        if (serverUrl.isBlank() || token.isBlank() || currentUser.id.isBlank()) return
        try {
            val st = CrmApiClient.getStats(serverUrl, token, null)
            val l = CrmApiClient.getLeads(serverUrl, token, "", selectedStatus, searchQuery.trim())
            val w = CrmApiClient.getWorkers(serverUrl, token)
            val lab = CrmApiClient.getLabourLogs(serverUrl, token, labShiftFilter, labPayFilter, labSearchQuery.trim())
            stats = st
            leads = l
            workers = w
            labourLogs = lab.logs
            labourSummary = lab.summary
        } catch (e: ApiException) {
            if (e.status == 401) {
                store.clearToken()
                token = ""
                user = null
            }
        } catch (_: Exception) {
        }
    }

    LaunchedEffect(Unit) {
        if (serverUrl.isNotBlank() && token.isNotBlank()) {
            try {
                user = CrmApiClient.me(serverUrl, token).first
            } catch (_: Exception) {
                store.clearToken()
                token = ""
            }
        }
        booting = false
    }

    LaunchedEffect(user, token, selectedStatus, searchQuery, labShiftFilter, labPayFilter, labSearchQuery) {
        if (user != null && token.isNotBlank()) {
            if (searchQuery.isNotBlank() || labSearchQuery.isNotBlank()) delay(250)
            syncAll()
        }
    }

    LaunchedEffect(user, token) {
        while (user != null && token.isNotBlank()) {
            delay(15_000)
            syncAll()
        }
    }

    if (booting) {
        Box(
            modifier = Modifier.fillMaxSize().background(PurvajColors.Charcoal),
            contentAlignment = Alignment.Center
        ) {
            CircularProgressIndicator(color = PurvajColors.BronzeLight)
        }
        return
    }

    val currentUser = user
    if (currentUser == null) {
        AuthScreen(
            initialServerUrl = serverUrl,
            initialAnonKey = anonKey,
            onAuthenticated = { url, key, result ->
                store.serverUrl = url
                store.supabaseAnonKey = key
                store.token = result.token
                CrmApiClient.supabaseAnonKey = key
                serverUrl = url
                anonKey = key
                token = result.token
                user = result.user
            }
        )
        return
    }

    Scaffold(
        topBar = {
            Surface(color = PurvajColors.Charcoal) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    // Tapping Brand Name / Logo opens Settings menu sheet!
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(12.dp))
                            .clickable { showSettingsMenu = true }
                            .padding(end = 8.dp, top = 2.dp, bottom = 2.dp)
                    ) {
                        Image(
                            painter = painterResource(id = R.drawable.purvaj_logo),
                            contentDescription = "Purvaj Settings",
                            modifier = Modifier.size(38.dp).clip(RoundedCornerShape(10.dp))
                        )
                        Column {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Purvaj CRM", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)
                                Icon(
                                    Icons.Default.KeyboardArrowDown,
                                    contentDescription = "Open menu",
                                    tint = PurvajColors.BronzeLight,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                Box(modifier = Modifier.size(7.dp).clip(CircleShape).background(Color(0xFF22C55E)))
                                Text("Live sync • Tap for menu", color = Color(0xB8FFFFFF), fontSize = 10.5.sp)
                            }
                        }
                    }

                    IconButton(onClick = {
                        scope.launch {
                            refreshing = true
                            syncAll()
                            refreshing = false
                        }
                    }) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = Color.White)
                    }
                }
            }
        },
        bottomBar = {
            // UPI-style bottom bar with raised center "+ Log" button
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
            ) {
                Surface(
                    color = Color.White,
                    shadowElevation = 10.dp,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(66.dp)
                        .align(Alignment.BottomCenter)
                ) {
                    Row(
                        modifier = Modifier.fillMaxSize().padding(horizontal = 24.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        // Left Tab: Leads
                        BottomTabItem(
                            selected = pagerState.currentPage == 0,
                            label = "Leads",
                            badge = stats.newCount,
                            icon = { Icon(Icons.Default.ChatBubble, contentDescription = "Leads") },
                            onClick = { scope.launch { pagerState.animateScrollToPage(0) } }
                        )

                        Spacer(modifier = Modifier.width(84.dp))

                        // Right Tab: Labour
                        BottomTabItem(
                            selected = pagerState.currentPage == 1,
                            label = "Labour",
                            badge = 0,
                            icon = { Icon(Icons.Default.Engineering, contentDescription = "Labour") },
                            onClick = { scope.launch { pagerState.animateScrollToPage(1) } }
                        )
                    }
                }

                // Raised center UPI-style "Log" action button
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .offset(y = (-18).dp)
                        .clickable { showLogLabourDialog = true }
                ) {
                    Box(
                        modifier = Modifier
                            .size(58.dp)
                            .shadow(8.dp, CircleShape)
                            .clip(CircleShape)
                            .background(PurvajColors.Bronze),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            Icons.Default.Add,
                            contentDescription = "Log Labour",
                            tint = Color.White,
                            modifier = Modifier.size(30.dp)
                        )
                    }
                    Spacer(Modifier.height(2.dp))
                    Text(
                        "Log",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = PurvajColors.Bronze
                    )
                }
            }
        }
    ) { innerPadding ->
        // Swipe left / right seamlessly between Leads & Labour!
        HorizontalPager(
            state = pagerState,
            modifier = Modifier.padding(innerPadding).fillMaxSize()
        ) { page ->
            if (page == 0) {
                LeadsScreen(
                    leads = leads,
                    stats = stats,
                    selectedStatus = selectedStatus,
                    searchQuery = searchQuery,
                    refreshing = refreshing,
                    onSelectStatus = { selectedStatus = it },
                    onChangeSearch = { searchQuery = it },
                    onRefresh = {
                        scope.launch {
                            refreshing = true
                            syncAll()
                            refreshing = false
                        }
                    },
                    onOpenLead = { activeLeadId = it.id }
                )
            } else {
                LabourScreen(
                    workers = workers,
                    logs = labourLogs,
                    summary = labourSummary,
                    shiftFilter = labShiftFilter,
                    payFilter = labPayFilter,
                    searchQuery = labSearchQuery,
                    onSelectShift = { labShiftFilter = it },
                    onSelectPay = { labPayFilter = it },
                    onChangeSearch = { labSearchQuery = it },
                    onQuickLogWorker = {
                        quickLogWorker = it
                        showLogLabourDialog = true
                    },
                    onRefresh = { scope.launch { syncAll() } },
                    serverUrl = serverUrl,
                    token = token
                )
            }
        }
    }

    // Center button Log Daily Labour dialog (or tapped directly from a worker profile!)
    if (showLogLabourDialog) {
        LogLabourDialog(
            workers = workers,
            initialWorker = quickLogWorker,
            serverUrl = serverUrl,
            token = token,
            onDismiss = {
                showLogLabourDialog = false
                quickLogWorker = null
            },
            onSaved = {
                scope.launch {
                    syncAll()
                    pagerState.animateScrollToPage(1)
                }
            }
        )
    }

    // Brand-tap Settings Menu Sheet
    if (showSettingsMenu) {
        ModalBottomSheet(
            onDismissRequest = { showSettingsMenu = false },
            containerColor = Color.White
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp)
                    .padding(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Image(
                        painter = painterResource(id = R.drawable.purvaj_logo),
                        contentDescription = "Purvaj",
                        modifier = Modifier.size(48.dp).clip(RoundedCornerShape(12.dp))
                    )
                    Column {
                        Text(currentUser.fullName, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold)
                        Text(currentUser.email, fontSize = 13.sp, color = PurvajColors.Muted)
                    }
                }

                Surface(color = PurvajColors.OkBg, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(
                        if (serverUrl.contains(".supabase.co", ignoreCase = true)) {
                            "Connected • Purvaj Cloud Database"
                        } else {
                            "Connected • $serverUrl"
                        },
                        color = PurvajColors.Ok,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(12.dp)
                    )
                }

                FilledTonalButton(
                    onClick = {
                        showSettingsMenu = false
                        if (leads.isEmpty()) {
                            Toast.makeText(context, "No leads to export yet.", Toast.LENGTH_SHORT).show()
                        } else {
                            leadsCsvLauncher.launch("purvaj-leads.csv")
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(14.dp)
                ) {
                    Icon(Icons.Default.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Export Client Leads (CSV)", fontWeight = FontWeight.Bold)
                }

                Button(
                    onClick = {
                        showSettingsMenu = false
                        scope.launch {
                            CrmApiClient.logout(serverUrl, token)
                            store.clearToken()
                            token = ""
                            user = null
                            leads = emptyList()
                            workers = emptyList()
                            labourLogs = emptyList()
                            labourSummary = LabourSummary()
                            stats = CrmStats()
                        }
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = PurvajColors.DangerBg,
                        contentColor = PurvajColors.Danger
                    ),
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(14.dp)
                ) {
                    Text("Sign Out", fontWeight = FontWeight.Bold)
                }
            }
        }
    }

    val openId = activeLeadId
    if (openId != null) {
        LeadDetailDialog(
            leadId = openId,
            serverUrl = serverUrl,
            token = token,
            onDismiss = { activeLeadId = null },
            onChanged = { scope.launch { syncAll() } }
        )
    }
}

@Composable
private fun BottomTabItem(
    selected: Boolean,
    label: String,
    badge: Int,
    icon: @Composable () -> Unit,
    onClick: () -> Unit
) {
    val tint = if (selected) PurvajColors.Bronze else PurvajColors.Muted
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 6.dp)
    ) {
        BadgedBox(
            badge = {
                if (badge > 0) {
                    Badge(containerColor = PurvajColors.Bronze) {
                        Text(if (badge > 99) "99+" else badge.toString())
                    }
                }
            }
        ) {
            CompositionLocalProvider(LocalContentColor provides tint) {
                icon()
            }
        }
        Text(
            label,
            fontSize = 11.sp,
            fontWeight = if (selected) FontWeight.ExtraBold else FontWeight.SemiBold,
            color = tint
        )
    }
}
