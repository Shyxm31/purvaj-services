package com.purvajservices.crm

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

class ApiException(message: String, val status: Int) : Exception(message)

object CrmApiClient {
    var supabaseAnonKey: String = ""

    fun isSupabase(serverUrl: String): Boolean =
        serverUrl.lowercase().contains(".supabase.co")

    private fun enc(v: String): String = URLEncoder.encode(v, "UTF-8")

    private fun generateSiteKey(name: String): String {
        val base = name.lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-').take(20).ifBlank { "site" }
        val rand = java.util.UUID.randomUUID().toString().replace("-", "").take(12)
        return "$base-$rand"
    }

    private suspend fun requestRaw(
        serverUrl: String,
        path: String,
        method: String = "GET",
        body: String? = null,
        token: String? = null,
        extraHeaders: Map<String, String> = emptyMap()
    ): String = withContext(Dispatchers.IO) {
        val base = serverUrl.trim().trimEnd('/')
        if (base.isEmpty()) throw ApiException("Enter your server or Supabase URL first.", 0)

        val conn = (URL("$base$path").openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 10_000
            readTimeout = 15_000
            setRequestProperty("Accept", "application/json")
            if (isSupabase(base) && supabaseAnonKey.isNotBlank()) {
                setRequestProperty("apikey", supabaseAnonKey)
            }
            if (!token.isNullOrBlank()) {
                setRequestProperty("Authorization", "Bearer $token")
            }
            extraHeaders.forEach { (k, v) -> setRequestProperty(k, v) }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                outputStream.use { os -> os.write(body.toByteArray(Charsets.UTF_8)) }
            }
        }

        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val text = if (stream != null) {
            BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
        } else {
            ""
        }
        conn.disconnect()

        if (code !in 200..299) {
            val errMsg = try {
                val obj = JSONObject(text)
                obj.optString("error_description")
                    .ifBlank { obj.optString("msg") }
                    .ifBlank { obj.optString("message") }
                    .ifBlank { obj.optString("error", "Request failed ($code)") }
            } catch (_: Exception) {
                "Request failed ($code)"
            }
            throw ApiException(errMsg, code)
        }
        text
    }

    private suspend fun request(
        serverUrl: String,
        path: String,
        method: String = "GET",
        body: JSONObject? = null,
        token: String? = null
    ): JSONObject {
        val text = requestRaw(serverUrl, path, method, body?.toString(), token)
        return try {
            if (text.isBlank()) JSONObject() else JSONObject(text)
        } catch (_: Exception) {
            JSONObject()
        }
    }

    private suspend fun ensureSupabaseWorkspace(serverUrl: String, token: String): Pair<String, String> {
        val res = request(
            serverUrl,
            "/rest/v1/rpc/bootstrap_owner_workspace",
            "POST",
            JSONObject().put("p_workspace_name", "Purvaj Services"),
            token
        )
        return res.optString("id") to res.optString("name", "Purvaj Services")
    }

    suspend fun authStatus(serverUrl: String): Boolean {
        if (isSupabase(serverUrl)) return true
        val res = request(serverUrl, "/api/v1/auth/status")
        return res.optBoolean("initialized", true)
    }

    suspend fun setup(
        serverUrl: String,
        fullName: String,
        email: String,
        password: String
    ): AuthResult {
        val body = JSONObject()
            .put("full_name", fullName)
            .put("workspace_name", "Purvaj Services")
            .put("email", email)
            .put("password", password)
        val res = request(serverUrl, "/api/v1/auth/setup", "POST", body)
        return parseAuth(res)
    }

    suspend fun login(serverUrl: String, email: String, password: String): AuthResult {
        val body = JSONObject().put("email", email).put("password", password)
        if (isSupabase(serverUrl)) {
            val res = request(serverUrl, "/auth/v1/token?grant_type=password", "POST", body)
            val tok = res.getString("access_token")
            val u = res.getJSONObject("user")
            val meta = u.optJSONObject("user_metadata")
            val ws = ensureSupabaseWorkspace(serverUrl, tok)
            return AuthResult(
                token = tok,
                user = UserProfile(
                    id = u.optString("id"),
                    fullName = meta?.optString("full_name")?.ifBlank { null } ?: email.substringBefore("@"),
                    email = u.optString("email", email),
                    role = "owner"
                ),
                workspaceName = ws.second
            )
        }
        val res = request(serverUrl, "/api/v1/auth/login", "POST", body)
        return parseAuth(res)
    }

    suspend fun forgotPassword(serverUrl: String, email: String): String {
        val body = JSONObject().put("email", email)
        if (isSupabase(serverUrl)) {
            request(serverUrl, "/auth/v1/recover", "POST", body)
            return "If an account exists, a 6-digit recovery code (or reset email) has been sent."
        }
        val res = request(serverUrl, "/api/v1/auth/forgot-password", "POST", body)
        return res.optString("message", "If an account exists, a 6-digit reset code has been sent.")
    }

    suspend fun resetPassword(serverUrl: String, email: String, code: String, newPassword: String): String {
        if (isSupabase(serverUrl)) {
            val verified = request(
                serverUrl,
                "/auth/v1/verify",
                "POST",
                JSONObject().put("type", "recovery").put("email", email).put("token", code.trim())
            )
            val recToken = verified.optString("access_token")
            if (recToken.isBlank()) throw ApiException("Invalid or expired reset code.", 400)
            request(serverUrl, "/auth/v1/user", "PUT", JSONObject().put("password", newPassword), recToken)
            return "Password updated! Please sign in with your new password."
        }
        val body = JSONObject()
            .put("email", email)
            .put("code", code)
            .put("new_password", newPassword)
        val res = request(serverUrl, "/api/v1/auth/reset-password", "POST", body)
        return res.optString("message", "Password updated! Please sign in.")
    }

    suspend fun logout(serverUrl: String, token: String) {
        try {
            val path = if (isSupabase(serverUrl)) "/auth/v1/logout" else "/api/v1/auth/logout"
            request(serverUrl, path, "POST", JSONObject(), token)
        } catch (_: Exception) {
        }
    }

    suspend fun me(serverUrl: String, token: String): Pair<UserProfile, String> {
        if (isSupabase(serverUrl)) {
            val u = request(serverUrl, "/auth/v1/user", token = token)
            val meta = u.optJSONObject("user_metadata")
            val email = u.optString("email")
            val ws = ensureSupabaseWorkspace(serverUrl, token)
            return UserProfile(
                id = u.optString("id"),
                fullName = meta?.optString("full_name")?.ifBlank { null } ?: email.substringBefore("@"),
                email = email,
                role = "owner"
            ) to ws.second
        }
        val res = request(serverUrl, "/api/v1/auth/me", token = token)
        val u = res.getJSONObject("user")
        val w = res.getJSONObject("workspace")
        return UserProfile(
            id = u.optString("id"),
            fullName = u.optString("full_name"),
            email = u.optString("email"),
            role = u.optString("role")
        ) to w.optString("name")
    }

    suspend fun getStats(serverUrl: String, token: String, siteId: String?): CrmStats {
        if (isSupabase(serverUrl)) {
            val f = if (!siteId.isNullOrBlank()) "&site_id=eq.${enc(siteId)}" else ""
            val arr = JSONArray(requestRaw(serverUrl, "/rest/v1/leads?select=status,created_at$f", token = token))
            var newC = 0; var visitC = 0; var todayC = 0
            val today = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                if (o.optString("status") == "new") newC++
                if (o.optString("status") == "site_visit") visitC++
                if (o.optString("created_at").startsWith(today)) todayC++
            }
            return CrmStats(arr.length(), newC, visitC, todayC)
        }
        val q = if (!siteId.isNullOrBlank()) "?site_id=${enc(siteId)}" else ""
        val r = request(serverUrl, "/api/v1/stats$q", token = token)
        return CrmStats(
            total = r.optInt("total"),
            newCount = r.optInt("new_count"),
            siteVisitCount = r.optInt("site_visit_count"),
            todayCount = r.optInt("today_count")
        )
    }

    suspend fun getSites(serverUrl: String, token: String): List<SiteItem> {
        if (isSupabase(serverUrl)) {
            val sArr = JSONArray(requestRaw(serverUrl, "/rest/v1/sites?select=*&order=created_at.asc", token = token))
            val lArr = JSONArray(requestRaw(serverUrl, "/rest/v1/leads?select=site_id,status", token = token))
            return List(sArr.length()) { i ->
                val o = sArr.getJSONObject(i)
                val sid = optClean(o, "id")
                var total = 0; var newC = 0
                for (j in 0 until lArr.length()) {
                    val lo = lArr.getJSONObject(j)
                    if (lo.optString("site_id") == sid) {
                        total++
                        if (lo.optString("status") == "new") newC++
                    }
                }
                parseSite(o).copy(leadCount = total, newCount = newC)
            }
        }
        val r = request(serverUrl, "/api/v1/sites", token = token)
        val arr = r.optJSONArray("sites") ?: JSONArray()
        return List(arr.length()) { i -> parseSite(arr.getJSONObject(i)) }
    }

    suspend fun createSite(
        serverUrl: String,
        token: String,
        name: String,
        domain: String,
        accentColor: String,
        allowedOrigins: String
    ): SiteItem {
        if (isSupabase(serverUrl)) {
            val wsId = ensureSupabaseWorkspace(serverUrl, token).first
            val origins = JSONArray(allowedOrigins.split(",").map { it.trim() }.filter { it.isNotBlank() }.ifEmpty { listOf("*") })
            val body = JSONObject()
                .put("workspace_id", wsId)
                .put("name", name)
                .put("domain", domain.ifBlank { JSONObject.NULL })
                .put("site_key", generateSiteKey(name))
                .put("accent_color", accentColor)
                .put("allowed_origins", origins)
                .put("is_active", true)
            val arr = JSONArray(requestRaw(serverUrl, "/rest/v1/sites", "POST", body.toString(), token, mapOf("Prefer" to "return=representation")))
            return parseSite(arr.getJSONObject(0))
        }
        val body = JSONObject()
            .put("name", name)
            .put("domain", domain)
            .put("accent_color", accentColor)
            .put("allowed_origins", allowedOrigins)
        val r = request(serverUrl, "/api/v1/sites", "POST", body, token)
        return parseSite(r.getJSONObject("site"))
    }

    suspend fun toggleSiteActive(
        serverUrl: String,
        token: String,
        siteId: String,
        isActive: Boolean
    ): SiteItem {
        val body = JSONObject().put("is_active", isActive)
        if (isSupabase(serverUrl)) {
            val arr = JSONArray(requestRaw(serverUrl, "/rest/v1/sites?id=eq.${enc(siteId)}", "PATCH", body.toString(), token, mapOf("Prefer" to "return=representation")))
            return parseSite(arr.getJSONObject(0))
        }
        val r = request(serverUrl, "/api/v1/sites/${enc(siteId)}", "PATCH", body, token)
        return parseSite(r.getJSONObject("site"))
    }

    suspend fun rotateSiteKey(serverUrl: String, token: String, siteId: String): SiteItem {
        if (isSupabase(serverUrl)) {
            val newKey = generateSiteKey("site")
            val body = JSONObject().put("site_key", newKey)
            val arr = JSONArray(requestRaw(serverUrl, "/rest/v1/sites?id=eq.${enc(siteId)}", "PATCH", body.toString(), token, mapOf("Prefer" to "return=representation")))
            return parseSite(arr.getJSONObject(0))
        }
        val r = request(
            serverUrl,
            "/api/v1/sites/${enc(siteId)}/rotate-key",
            "POST",
            JSONObject(),
            token
        )
        return parseSite(r.getJSONObject("site"))
    }

    suspend fun getLeads(
        serverUrl: String,
        token: String,
        siteId: String,
        status: String,
        query: String
    ): List<LeadItem> {
        if (isSupabase(serverUrl)) {
            val parts = mutableListOf("select=*,sites(name,site_key,accent_color)", "order=created_at.desc", "limit=150")
            if (siteId.isNotBlank()) parts.add("site_id=eq.${enc(siteId)}")
            if (status.isNotBlank()) parts.add("status=eq.${enc(status)}")
            val arr = JSONArray(requestRaw(serverUrl, "/rest/v1/leads?${parts.joinToString("&")}", token = token))
            val qLower = query.trim().lowercase()
            return List(arr.length()) { i -> parseSupabaseLead(arr.getJSONObject(i)) }
                .filter { qLower.isBlank() || "${it.fullName} ${it.phone} ${it.cityArea} ${it.referenceId} ${it.serviceNeeded}".lowercase().contains(qLower) }
        }
        val parts = mutableListOf("limit=150")
        if (siteId.isNotBlank()) parts.add("site_id=${enc(siteId)}")
        if (status.isNotBlank()) parts.add("status=${enc(status)}")
        if (query.isNotBlank()) parts.add("q=${enc(query)}")
        val r = request(serverUrl, "/api/v1/leads?${parts.joinToString("&")}", token = token)
        val arr = r.optJSONArray("leads") ?: JSONArray()
        return List(arr.length()) { i -> parseLead(arr.getJSONObject(i)) }
    }

    suspend fun getLeadDetail(serverUrl: String, token: String, leadId: String): LeadDetailResult {
        if (isSupabase(serverUrl)) {
            val lArr = JSONArray(requestRaw(serverUrl, "/rest/v1/leads?id=eq.${enc(leadId)}&select=*,sites(name,site_key,accent_color)", token = token))
            if (lArr.length() == 0) throw ApiException("Lead not found.", 404)
            val nArr = JSONArray(requestRaw(serverUrl, "/rest/v1/lead_notes?lead_id=eq.${enc(leadId)}&order=created_at.desc", token = token))
            val notes = List(nArr.length()) { i ->
                val o = nArr.getJSONObject(i)
                LeadNote(optClean(o, "id"), optClean(o, "author_name"), optClean(o, "body"), optClean(o, "created_at"))
            }
            return LeadDetailResult(parseSupabaseLead(lArr.getJSONObject(0)), notes)
        }
        val r = request(serverUrl, "/api/v1/leads/${enc(leadId)}", token = token)
        val lead = parseLead(r.getJSONObject("lead"))
        val arr = r.optJSONArray("notes") ?: JSONArray()
        val notes = List(arr.length()) { i ->
            val o = arr.getJSONObject(i)
            LeadNote(
                id = o.optString("id"),
                authorName = o.optString("author_name"),
                body = o.optString("body"),
                createdAt = o.optString("created_at")
            )
        }
        return LeadDetailResult(lead, notes)
    }

    suspend fun updateLead(
        serverUrl: String,
        token: String,
        leadId: String,
        status: String,
        priority: String,
        followUpDate: String,
        quotedAmount: Double?
    ): LeadItem {
        val body = JSONObject()
            .put("status", status)
            .put("priority", priority)
            .put("follow_up_date", if (followUpDate.isBlank()) JSONObject.NULL else followUpDate)
            .put("quoted_amount", quotedAmount ?: JSONObject.NULL)
        if (isSupabase(serverUrl)) {
            val arr = JSONArray(requestRaw(serverUrl, "/rest/v1/leads?id=eq.${enc(leadId)}&select=*,sites(name,site_key,accent_color)", "PATCH", body.toString(), token, mapOf("Prefer" to "return=representation")))
            return parseSupabaseLead(arr.getJSONObject(0))
        }
        val r = request(serverUrl, "/api/v1/leads/${enc(leadId)}", "PATCH", body, token)
        return parseLead(r.getJSONObject("lead"))
    }

    suspend fun addNote(serverUrl: String, token: String, leadId: String, text: String) {
        if (isSupabase(serverUrl)) {
            val wsId = ensureSupabaseWorkspace(serverUrl, token).first
            requestRaw(
                serverUrl, "/rest/v1/lead_notes", "POST",
                JSONObject().put("workspace_id", wsId).put("lead_id", leadId).put("author_name", "Owner").put("body", text).toString(),
                token, mapOf("Prefer" to "return=representation")
            )
            return
        }
        request(
            serverUrl,
            "/api/v1/leads/${enc(leadId)}/notes",
            "POST",
            JSONObject().put("body", text),
            token
        )
    }

    suspend fun deleteLead(serverUrl: String, token: String, leadId: String) {
        if (isSupabase(serverUrl)) {
            requestRaw(serverUrl, "/rest/v1/leads?id=eq.${enc(leadId)}", "DELETE", token = token)
            return
        }
        request(serverUrl, "/api/v1/leads/${enc(leadId)}", "DELETE", token = token)
    }

    suspend fun getWorkers(serverUrl: String, token: String): List<WorkerItem> {
        val arr = if (isSupabase(serverUrl)) {
            JSONArray(requestRaw(serverUrl, "/rest/v1/workers?select=*&order=is_active.desc,full_name.asc", token = token))
        } else {
            request(serverUrl, "/api/v1/workers", token = token).optJSONArray("workers") ?: JSONArray()
        }
        return List(arr.length()) { i ->
            val o = arr.getJSONObject(i)
            WorkerItem(
                id = optClean(o, "id"),
                fullName = optClean(o, "full_name"),
                phone = optClean(o, "phone"),
                role = optClean(o, "role", "Painter"),
                defaultShift = optClean(o, "default_shift", "day").ifBlank { "day" },
                defaultDailyWage = o.optDouble("default_daily_wage", 0.0),
                photoData = optClean(o, "photo_data"),
                isActive = o.optBoolean("is_active", true)
            )
        }
    }

    suspend fun createWorker(
        serverUrl: String,
        token: String,
        fullName: String,
        phone: String,
        role: String,
        defaultShift: String,
        defaultWage: Double,
        photoData: String
    ) {
        val body = JSONObject()
            .put("full_name", fullName)
            .put("phone", phone.ifBlank { JSONObject.NULL })
            .put("role", role)
            .put("default_shift", defaultShift)
            .put("default_daily_wage", defaultWage)
            .put("photo_data", photoData.ifBlank { JSONObject.NULL })
        if (isSupabase(serverUrl)) {
            val wsId = ensureSupabaseWorkspace(serverUrl, token).first
            body.put("workspace_id", wsId).put("is_active", true)
            requestRaw(serverUrl, "/rest/v1/workers", "POST", body.toString(), token, mapOf("Prefer" to "return=representation"))
            return
        }
        request(serverUrl, "/api/v1/workers", "POST", body, token)
    }

    suspend fun updateWorker(
        serverUrl: String,
        token: String,
        workerId: String,
        fullName: String,
        phone: String,
        role: String,
        defaultShift: String,
        defaultWage: Double,
        photoData: String
    ) {
        val body = JSONObject()
            .put("full_name", fullName)
            .put("phone", phone.ifBlank { JSONObject.NULL })
            .put("role", role)
            .put("default_shift", defaultShift)
            .put("default_daily_wage", defaultWage)
            .put("photo_data", photoData.ifBlank { JSONObject.NULL })
        if (isSupabase(serverUrl)) {
            requestRaw(serverUrl, "/rest/v1/workers?id=eq.${enc(workerId)}", "PATCH", body.toString(), token)
            return
        }
        request(serverUrl, "/api/v1/workers/${enc(workerId)}", "PATCH", body, token)
    }

    suspend fun deleteWorker(serverUrl: String, token: String, workerId: String) {
        if (isSupabase(serverUrl)) {
            requestRaw(serverUrl, "/rest/v1/workers?id=eq.${enc(workerId)}", "DELETE", token = token)
            return
        }
        request(serverUrl, "/api/v1/workers/${enc(workerId)}", "DELETE", token = token)
    }

    suspend fun getLabourLogs(
        serverUrl: String,
        token: String,
        shift: String,
        payStatus: String,
        query: String
    ): LabourLogsResult {
        val arr = if (isSupabase(serverUrl)) {
            val parts = mutableListOf("select=*", "order=work_date.desc,created_at.desc", "limit=200")
            if (shift.isNotBlank()) parts.add("shift=eq.${enc(shift)}")
            if (payStatus.isNotBlank()) parts.add("payment_status=eq.${enc(payStatus)}")
            JSONArray(requestRaw(serverUrl, "/rest/v1/labour_logs?${parts.joinToString("&")}", token = token))
        } else {
            val parts = mutableListOf("limit=200")
            if (shift.isNotBlank()) parts.add("shift=${enc(shift)}")
            if (payStatus.isNotBlank()) parts.add("payment_status=${enc(payStatus)}")
            if (query.isNotBlank()) parts.add("q=${enc(query)}")
            request(serverUrl, "/api/v1/labour-logs?${parts.joinToString("&")}", token = token).optJSONArray("logs") ?: JSONArray()
        }
        val qLower = query.trim().lowercase()
        val logs = List(arr.length()) { i ->
            val o = arr.getJSONObject(i)
            val payable = o.optDouble("wage_payable", 0.0)
            val adv = o.optDouble("advance_paid", 0.0)
            val pStatus = optClean(o, "payment_status", "unpaid")
            val due = if (o.has("balance_due") && !o.isNull("balance_due")) o.optDouble("balance_due", 0.0)
            else if (pStatus == "paid") 0.0 else kotlin.math.max(0.0, payable - adv)
            LabourLogItem(
                id = optClean(o, "id"),
                workerId = optClean(o, "worker_id"),
                workerName = optClean(o, "worker_name"),
                role = optClean(o, "role", "Painter"),
                workSite = optClean(o, "work_site"),
                workDate = optClean(o, "work_date"),
                shift = optClean(o, "shift", "day"),
                attendance = optClean(o, "attendance", "present"),
                dailyWage = o.optDouble("daily_wage", 0.0),
                overtimePay = o.optDouble("overtime_pay", 0.0),
                advancePaid = adv,
                wagePayable = payable,
                balanceDue = due,
                paymentStatus = pStatus,
                notes = optClean(o, "notes")
            )
        }.filter { !isSupabase(serverUrl) || qLower.isBlank() || "${it.workerName} ${it.workSite} ${it.role} ${it.notes}".lowercase().contains(qLower) }

        val summary = LabourSummary(
            totalEntries = logs.size,
            dayCount = logs.count { it.shift == "day" || it.shift == "both" },
            nightCount = logs.count { it.shift == "night" || it.shift == "both" },
            totalPayable = logs.sumOf { it.wagePayable },
            totalAdvance = logs.sumOf { it.advancePaid },
            balanceDue = logs.sumOf { it.balanceDue }
        )
        return LabourLogsResult(logs, summary)
    }

    suspend fun createLabourLog(
        serverUrl: String,
        token: String,
        workerId: String?,
        workerName: String,
        role: String,
        workSite: String,
        workDate: String,
        shift: String,
        attendance: String,
        dailyWage: Double,
        overtimePay: Double,
        advancePaid: Double,
        paymentStatus: String,
        notes: String,
        saveWorker: Boolean
    ) {
        if (isSupabase(serverUrl)) {
            val wsId = ensureSupabaseWorkspace(serverUrl, token).first
            var wId = workerId?.ifBlank { null }
            if (wId == null && saveWorker) {
                val wArr = JSONArray(requestRaw(
                    serverUrl, "/rest/v1/workers", "POST",
                    JSONObject().put("workspace_id", wsId).put("full_name", workerName).put("role", role).put("default_daily_wage", dailyWage).put("is_active", true).toString(),
                    token, mapOf("Prefer" to "return=representation")
                ))
                wId = optClean(wArr.getJSONObject(0), "id").ifBlank { null }
            }
            val body = JSONObject()
                .put("workspace_id", wsId)
                .put("worker_id", wId ?: JSONObject.NULL)
                .put("worker_name", workerName)
                .put("role", role)
                .put("work_site", workSite)
                .put("work_date", workDate)
                .put("shift", shift)
                .put("attendance", attendance)
                .put("daily_wage", dailyWage)
                .put("overtime_pay", overtimePay)
                .put("advance_paid", advancePaid)
                .put("payment_status", paymentStatus)
                .put("notes", notes.ifBlank { JSONObject.NULL })
            requestRaw(serverUrl, "/rest/v1/labour_logs", "POST", body.toString(), token, mapOf("Prefer" to "return=representation"))
            return
        }
        val body = JSONObject()
            .put("worker_id", if (workerId.isNullOrBlank()) JSONObject.NULL else workerId)
            .put("worker_name", workerName)
            .put("role", role)
            .put("work_site", workSite)
            .put("work_date", workDate)
            .put("shift", shift)
            .put("attendance", attendance)
            .put("daily_wage", dailyWage)
            .put("overtime_pay", overtimePay)
            .put("advance_paid", advancePaid)
            .put("payment_status", paymentStatus)
            .put("notes", notes)
            .put("save_worker", saveWorker)
        request(serverUrl, "/api/v1/labour-logs", "POST", body, token)
    }

    suspend fun updateLabourPayment(
        serverUrl: String,
        token: String,
        logId: String,
        paymentStatus: String
    ) {
        val body = JSONObject().put("payment_status", paymentStatus)
        if (isSupabase(serverUrl)) {
            requestRaw(serverUrl, "/rest/v1/labour_logs?id=eq.${enc(logId)}", "PATCH", body.toString(), token)
            return
        }
        request(serverUrl, "/api/v1/labour-logs/${enc(logId)}", "PATCH", body, token)
    }

    suspend fun deleteLabourLog(serverUrl: String, token: String, logId: String) {
        if (isSupabase(serverUrl)) {
            requestRaw(serverUrl, "/rest/v1/labour_logs?id=eq.${enc(logId)}", "DELETE", token = token)
            return
        }
        request(serverUrl, "/api/v1/labour-logs/${enc(logId)}", "DELETE", token = token)
    }

    private fun parseSupabaseLead(o: JSONObject): LeadItem {
        val site = o.optJSONObject("sites")
        val base = parseLead(o)
        return if (site != null) {
            base.copy(
                siteName = optClean(site, "name", "Website"),
                siteAccent = optClean(site, "accent_color", "#9E6327").ifBlank { "#9E6327" }
            )
        } else base
    }

    private fun parseAuth(res: JSONObject): AuthResult {
        val u = res.getJSONObject("user")
        val w = res.getJSONObject("workspace")
        return AuthResult(
            token = res.getString("token"),
            user = UserProfile(
                id = u.optString("id"),
                fullName = u.optString("full_name"),
                email = u.optString("email"),
                role = u.optString("role")
            ),
            workspaceName = w.optString("name")
        )
    }

    private fun optClean(o: JSONObject, key: String, fallback: String = ""): String =
        if (!o.has(key) || o.isNull(key)) fallback else o.optString(key, fallback)

    private fun parseSite(o: JSONObject): SiteItem = SiteItem(
        id = optClean(o, "id"),
        name = optClean(o, "name"),
        domain = optClean(o, "domain"),
        siteKey = optClean(o, "site_key"),
        accentColor = optClean(o, "accent_color", "#9E6327").ifBlank { "#9E6327" },
        isActive = o.optBoolean("is_active", true),
        leadCount = o.optInt("lead_count", 0),
        newCount = o.optInt("new_count", 0)
    )

    private fun parseLead(o: JSONObject): LeadItem {
        val cfObj = o.optJSONObject("custom_fields")
        val cfMap = mutableMapOf<String, String>()
        if (cfObj != null) {
            val keys = cfObj.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                cfMap[k] = optClean(cfObj, k)
            }
        }
        return LeadItem(
            id = optClean(o, "id"),
            siteId = optClean(o, "site_id"),
            siteName = optClean(o, "site_name"),
            siteAccent = optClean(o, "site_accent", "#9E6327").ifBlank { "#9E6327" },
            referenceId = optClean(o, "reference_id"),
            fullName = optClean(o, "full_name"),
            phone = optClean(o, "phone"),
            email = optClean(o, "email"),
            cityArea = optClean(o, "city_area"),
            serviceNeeded = optClean(o, "service_needed"),
            preferredDate = optClean(o, "preferred_date"),
            estimatedRange = optClean(o, "estimated_range"),
            quotedAmount = if (!o.has("quoted_amount") || o.isNull("quoted_amount")) null else o.optDouble("quoted_amount"),
            message = optClean(o, "message"),
            customFields = cfMap,
            status = optClean(o, "status", "new").ifBlank { "new" },
            priority = optClean(o, "priority", "normal").ifBlank { "normal" },
            followUpDate = optClean(o, "follow_up_date"),
            createdAt = optClean(o, "created_at")
        )
    }
}

fun formatWaDigits(phone: String): String {
    val digits = phone.filter { it.isDigit() }
    return if (digits.length == 10) "91$digits" else digits
}
