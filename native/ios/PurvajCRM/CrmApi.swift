import Foundation

struct CrmApiError: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }
}

final class CrmApi {
    static let shared = CrmApi()
    var supabaseAnonKey: String = ""
    private init() {}

    func isSupabase(_ serverUrl: String) -> Bool {
        serverUrl.lowercased().contains(".supabase.co")
    }

    private func clean(_ serverUrl: String) -> String {
        serverUrl.trimmingCharacters(in: .whitespacesAndNewlines)
            .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    }

    private func sendData(
        serverUrl: String,
        path: String,
        method: String = "GET",
        body: [String: Any]? = nil,
        token: String? = nil,
        extraHeaders: [String: String] = [:]
    ) async throws -> Data {
        let base = clean(serverUrl)
        guard let url = URL(string: "\(base)\(path)") else {
            throw CrmApiError(status: 0, message: "Invalid CRM server URL.")
        }

        var req = URLRequest(url: url, timeoutInterval: 15)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if isSupabase(base) && !supabaseAnonKey.isEmpty {
            req.setValue(supabaseAnonKey, forHTTPHeaderField: "apikey")
        }
        if let token, !token.isEmpty {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        for (k, v) in extraHeaders {
            req.setValue(v, forHTTPHeaderField: k)
        }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }

        let (data, response) = try await URLSession.shared.data(for: req)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0

        if !(200...299).contains(code) {
            if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                let msg = (obj["error_description"] as? String)
                    ?? (obj["msg"] as? String)
                    ?? (obj["message"] as? String)
                    ?? (obj["error"] as? String)
                    ?? "Request failed (\(code))"
                throw CrmApiError(status: code, message: msg)
            }
            let errBody = try? JSONDecoder().decode(ApiErrorBody.self, from: data)
            throw CrmApiError(status: code, message: errBody?.error ?? "Request failed (\(code))")
        }
        return data
    }

    private func send<T: Decodable>(
        serverUrl: String,
        path: String,
        method: String = "GET",
        body: [String: Any]? = nil,
        token: String? = nil,
        extraHeaders: [String: String] = [:]
    ) async throws -> T {
        let data = try await sendData(serverUrl: serverUrl, path: path, method: method, body: body, token: token, extraHeaders: extraHeaders)
        return try JSONDecoder().decode(T.self, from: data)
    }

    private func ensureWorkspace(serverUrl: String, token: String) async throws -> WorkspaceInfo {
        try await send(
            serverUrl: serverUrl,
            path: "/rest/v1/rpc/bootstrap_owner_workspace",
            method: "POST",
            body: ["p_workspace_name": "Purvaj Services"],
            token: token
        )
    }

    private func generateSiteKey(_ name: String) -> String {
        let slug = name.lowercased().replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression)
            .trimmingCharacters(in: CharacterSet(charactersIn: "-")).prefix(20)
        let suffix = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(12)
        return "\(slug.isEmpty ? "site" : String(slug))-\(suffix)"
    }

    func authStatus(serverUrl: String) async throws -> Bool {
        if isSupabase(serverUrl) { return true }
        let res: AuthStatusResponse = try await send(serverUrl: serverUrl, path: "/api/v1/auth/status")
        return res.initialized
    }

    func setup(serverUrl: String, fullName: String, email: String, password: String) async throws -> AuthResponse {
        try await send(
            serverUrl: serverUrl,
            path: "/api/v1/auth/setup",
            method: "POST",
            body: [
                "full_name": fullName,
                "workspace_name": "Purvaj Services",
                "email": email,
                "password": password
            ]
        )
    }

    func login(serverUrl: String, email: String, password: String) async throws -> AuthResponse {
        if isSupabase(serverUrl) {
            struct SbUser: Decodable { let id: String; let email: String?; let user_metadata: [String: JSONValue]? }
            struct SbTok: Decodable { let access_token: String; let user: SbUser }
            let tok: SbTok = try await send(
                serverUrl: serverUrl,
                path: "/auth/v1/token?grant_type=password",
                method: "POST",
                body: ["email": email, "password": password]
            )
            let ws = try await ensureWorkspace(serverUrl: serverUrl, token: tok.access_token)
            let name = tok.user.user_metadata?["full_name"]?.displayString ?? (email.components(separatedBy: "@").first ?? "Owner")
            return AuthResponse(ok: true, token: tok.access_token, user: UserProfile(id: tok.user.id, full_name: name, email: tok.user.email ?? email, role: "owner"), workspace: ws)
        }
        return try await send(
            serverUrl: serverUrl,
            path: "/api/v1/auth/login",
            method: "POST",
            body: ["email": email, "password": password]
        )
    }

    func forgotPassword(serverUrl: String, email: String) async throws -> String {
        if isSupabase(serverUrl) {
            _ = try await sendData(serverUrl: serverUrl, path: "/auth/v1/recover", method: "POST", body: ["email": email])
            return "If an account exists, a 6-digit recovery code (or reset email) has been sent."
        }
        struct MsgRes: Decodable { let message: String }
        let res: MsgRes = try await send(
            serverUrl: serverUrl,
            path: "/api/v1/auth/forgot-password",
            method: "POST",
            body: ["email": email]
        )
        return res.message
    }

    func resetPassword(serverUrl: String, email: String, code: String, newPassword: String) async throws -> String {
        if isSupabase(serverUrl) {
            struct VerifyRes: Decodable { let access_token: String? }
            let v: VerifyRes = try await send(
                serverUrl: serverUrl,
                path: "/auth/v1/verify",
                method: "POST",
                body: ["type": "recovery", "email": email, "token": code.trimmingCharacters(in: .whitespaces)]
            )
            guard let recToken = v.access_token, !recToken.isEmpty else {
                throw CrmApiError(status: 400, message: "Invalid or expired reset code.")
            }
            _ = try await sendData(serverUrl: serverUrl, path: "/auth/v1/user", method: "PUT", body: ["password": newPassword], token: recToken)
            return "Password updated! Please sign in with your new password."
        }
        struct MsgRes: Decodable { let message: String }
        let res: MsgRes = try await send(
            serverUrl: serverUrl,
            path: "/api/v1/auth/reset-password",
            method: "POST",
            body: ["email": email, "code": code, "new_password": newPassword]
        )
        return res.message
    }

    func logout(serverUrl: String, token: String) async {
        let p = isSupabase(serverUrl) ? "/auth/v1/logout" : "/api/v1/auth/logout"
        _ = try? await sendData(serverUrl: serverUrl, path: p, method: "POST", body: [:], token: token)
    }

    func me(serverUrl: String, token: String) async throws -> MeResponse {
        if isSupabase(serverUrl) {
            struct SbUser: Decodable { let id: String; let email: String?; let user_metadata: [String: JSONValue]? }
            let u: SbUser = try await send(serverUrl: serverUrl, path: "/auth/v1/user", token: token)
            let ws = try await ensureWorkspace(serverUrl: serverUrl, token: token)
            let email = u.email ?? ""
            let name = u.user_metadata?["full_name"]?.displayString ?? (email.components(separatedBy: "@").first ?? "Owner")
            return MeResponse(user: UserProfile(id: u.id, full_name: name, email: email, role: "owner"), workspace: ws)
        }
        return try await send(serverUrl: serverUrl, path: "/api/v1/auth/me", token: token)
    }

    func getStats(serverUrl: String, token: String, siteId: String) async throws -> CrmStats {
        if isSupabase(serverUrl) {
            struct Row: Decodable { let status: String; let created_at: String }
            let f = siteId.isEmpty ? "" : "&site_id=eq.\(siteId)"
            let rows: [Row] = try await send(serverUrl: serverUrl, path: "/rest/v1/leads?select=status,created_at\(f)", token: token)
            let df = DateFormatter(); df.dateFormat = "yyyy-MM-dd"
            let today = df.string(from: Date())
            return CrmStats(
                total: rows.count,
                new_count: rows.filter { $0.status == "new" }.count,
                site_visit_count: rows.filter { $0.status == "site_visit" }.count,
                today_count: rows.filter { $0.created_at.hasPrefix(today) }.count
            )
        }
        let q = siteId.isEmpty ? "" : "?site_id=\(siteId.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")"
        return try await send(serverUrl: serverUrl, path: "/api/v1/stats\(q)", token: token)
    }

    func getSites(serverUrl: String, token: String) async throws -> [SiteItem] {
        if isSupabase(serverUrl) {
            return try await send(serverUrl: serverUrl, path: "/rest/v1/sites?select=*&order=created_at.asc", token: token)
        }
        let res: SitesResponse = try await send(serverUrl: serverUrl, path: "/api/v1/sites", token: token)
        return res.sites
    }

    func createSite(serverUrl: String, token: String, name: String, domain: String, color: String, origins: String) async throws -> SiteItem {
        if isSupabase(serverUrl) {
            let ws = try await ensureWorkspace(serverUrl: serverUrl, token: token)
            let origList = origins.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            let arr: [SiteItem] = try await send(
                serverUrl: serverUrl,
                path: "/rest/v1/sites",
                method: "POST",
                body: [
                    "workspace_id": ws.id,
                    "name": name,
                    "domain": domain.isEmpty ? NSNull() : domain,
                    "site_key": generateSiteKey(name),
                    "accent_color": color,
                    "allowed_origins": origList.isEmpty ? ["*"] : origList,
                    "is_active": true
                ],
                token: token,
                extraHeaders: ["Prefer": "return=representation"]
            )
            return arr[0]
        }
        let res: SingleSiteResponse = try await send(
            serverUrl: serverUrl,
            path: "/api/v1/sites",
            method: "POST",
            body: ["name": name, "domain": domain, "accent_color": color, "allowed_origins": origins],
            token: token
        )
        return res.site
    }

    func toggleSiteActive(serverUrl: String, token: String, siteId: String, isActive: Bool) async throws -> SiteItem {
        if isSupabase(serverUrl) {
            let arr: [SiteItem] = try await send(
                serverUrl: serverUrl, path: "/rest/v1/sites?id=eq.\(siteId)", method: "PATCH",
                body: ["is_active": isActive], token: token, extraHeaders: ["Prefer": "return=representation"]
            )
            return arr[0]
        }
        let res: SingleSiteResponse = try await send(
            serverUrl: serverUrl, path: "/api/v1/sites/\(siteId)", method: "PATCH", body: ["is_active": isActive], token: token
        )
        return res.site
    }

    func rotateSiteKey(serverUrl: String, token: String, siteId: String) async throws -> SiteItem {
        if isSupabase(serverUrl) {
            let arr: [SiteItem] = try await send(
                serverUrl: serverUrl, path: "/rest/v1/sites?id=eq.\(siteId)", method: "PATCH",
                body: ["site_key": generateSiteKey("site")], token: token, extraHeaders: ["Prefer": "return=representation"]
            )
            return arr[0]
        }
        let res: SingleSiteResponse = try await send(
            serverUrl: serverUrl, path: "/api/v1/sites/\(siteId)/rotate-key", method: "POST", body: [:], token: token
        )
        return res.site
    }

    func getLeads(serverUrl: String, token: String, siteId: String, status: String, query: String) async throws -> [LeadItem] {
        if isSupabase(serverUrl) {
            struct SbSite: Decodable { let name: String; let accent_color: String? }
            struct SbLead: Decodable {
                let id: String; let site_id: String; let reference_id: String; let full_name: String
                let phone: String; let email: String?; let city_area: String?; let service_needed: String?
                let preferred_date: String?; let estimated_range: String?; let quoted_amount: Double?
                let message: String?; let custom_fields: [String: JSONValue]?; let status: String
                let priority: String; let follow_up_date: String?; let created_at: String; let sites: SbSite?
            }
            var parts = ["select=*,sites(name,accent_color)", "order=created_at.desc", "limit=150"]
            if !siteId.isEmpty { parts.append("site_id=eq.\(siteId)") }
            if !status.isEmpty { parts.append("status=eq.\(status)") }
            let rows: [SbLead] = try await send(serverUrl: serverUrl, path: "/rest/v1/leads?\(parts.joined(separator: "&"))", token: token)
            let q = query.trimmingCharacters(in: .whitespaces).lowercased()
            return rows.map { r in
                LeadItem(
                    id: r.id, site_id: r.site_id, site_name: r.sites?.name ?? "Website",
                    site_accent: r.sites?.accent_color ?? "#9E6327", reference_id: r.reference_id,
                    full_name: r.full_name, phone: r.phone, email: r.email, city_area: r.city_area,
                    service_needed: r.service_needed, preferred_date: r.preferred_date,
                    estimated_range: r.estimated_range, quoted_amount: r.quoted_amount,
                    message: r.message, custom_fields: r.custom_fields, status: r.status,
                    priority: r.priority, follow_up_date: r.follow_up_date, created_at: r.created_at
                )
            }.filter { q.isEmpty || "\($0.full_name) \($0.phone) \($0.city_area ?? "") \($0.reference_id)".lowercased().contains(q) }
        }
        var comps = URLComponents()
        var items = [URLQueryItem(name: "limit", value: "150")]
        if !siteId.isEmpty { items.append(URLQueryItem(name: "site_id", value: siteId)) }
        if !status.isEmpty { items.append(URLQueryItem(name: "status", value: status)) }
        if !query.isEmpty { items.append(URLQueryItem(name: "q", value: query)) }
        comps.queryItems = items
        let res: LeadsResponse = try await send(serverUrl: serverUrl, path: "/api/v1/leads?\(comps.percentEncodedQuery ?? "")", token: token)
        return res.leads
    }

    func getLeadDetail(serverUrl: String, token: String, leadId: String) async throws -> LeadDetailResponse {
        if isSupabase(serverUrl) {
            let leads = try await getLeads(serverUrl: serverUrl, token: token, siteId: "", status: "", query: "")
            guard let match = leads.first(where: { $0.id == leadId }) else {
                throw CrmApiError(status: 404, message: "Lead not found.")
            }
            let notes: [LeadNote] = try await send(serverUrl: serverUrl, path: "/rest/v1/lead_notes?lead_id=eq.\(leadId)&order=created_at.desc", token: token)
            return LeadDetailResponse(lead: match, notes: notes)
        }
        return try await send(serverUrl: serverUrl, path: "/api/v1/leads/\(leadId)", token: token)
    }

    func updateLead(serverUrl: String, token: String, leadId: String, status: String, priority: String, followUp: String, quotedAmount: Double?) async throws -> LeadItem {
        let body: [String: Any] = [
            "status": status, "priority": priority,
            "follow_up_date": followUp.isEmpty ? NSNull() : followUp,
            "quoted_amount": quotedAmount ?? NSNull()
        ]
        if isSupabase(serverUrl) {
            _ = try await sendData(serverUrl: serverUrl, path: "/rest/v1/leads?id=eq.\(leadId)", method: "PATCH", body: body, token: token)
            return try await getLeadDetail(serverUrl: serverUrl, token: token, leadId: leadId).lead
        }
        let res: SingleLeadResponse = try await send(serverUrl: serverUrl, path: "/api/v1/leads/\(leadId)", method: "PATCH", body: body, token: token)
        return res.lead
    }

    func addNote(serverUrl: String, token: String, leadId: String, text: String) async throws {
        if isSupabase(serverUrl) {
            let ws = try await ensureWorkspace(serverUrl: serverUrl, token: token)
            _ = try await sendData(
                serverUrl: serverUrl, path: "/rest/v1/lead_notes", method: "POST",
                body: ["workspace_id": ws.id, "lead_id": leadId, "author_name": "Owner", "body": text], token: token
            )
            return
        }
        struct NoteOk: Decodable { let note: LeadNote }
        let _: NoteOk = try await send(serverUrl: serverUrl, path: "/api/v1/leads/\(leadId)/notes", method: "POST", body: ["body": text], token: token)
    }

    func deleteLead(serverUrl: String, token: String, leadId: String) async throws {
        if isSupabase(serverUrl) {
            _ = try await sendData(serverUrl: serverUrl, path: "/rest/v1/leads?id=eq.\(leadId)", method: "DELETE", token: token)
            return
        }
        struct OkRes: Decodable { let ok: Bool }
        let _: OkRes = try await send(serverUrl: serverUrl, path: "/api/v1/leads/\(leadId)", method: "DELETE", token: token)
    }

    func getWorkers(serverUrl: String, token: String) async throws -> [WorkerItem] {
        if isSupabase(serverUrl) {
            return try await send(serverUrl: serverUrl, path: "/rest/v1/workers?select=*&order=is_active.desc,full_name.asc", token: token)
        }
        let res: WorkersResponse = try await send(serverUrl: serverUrl, path: "/api/v1/workers", token: token)
        return res.workers
    }

    func getLabourLogs(serverUrl: String, token: String, shift: String, payStatus: String, query: String) async throws -> LabourLogsResponse {
        if isSupabase(serverUrl) {
            struct SbLab: Decodable {
                let id: String; let worker_id: String?; let worker_name: String; let role: String
                let work_site: String; let work_date: String; let shift: String; let attendance: String
                let daily_wage: Double; let overtime_pay: Double; let advance_paid: Double
                let wage_payable: Double; let payment_status: String; let notes: String?
            }
            var parts = ["select=*", "order=work_date.desc,created_at.desc", "limit=200"]
            if !shift.isEmpty { parts.append("shift=eq.\(shift)") }
            if !payStatus.isEmpty { parts.append("payment_status=eq.\(payStatus)") }
            let rows: [SbLab] = try await send(serverUrl: serverUrl, path: "/rest/v1/labour_logs?\(parts.joined(separator: "&"))", token: token)
            let q = query.trimmingCharacters(in: .whitespaces).lowercased()
            let logs = rows.map { r in
                let due = r.payment_status == "paid" ? 0 : max(0, r.wage_payable - r.advance_paid)
                return LabourLogItem(
                    id: r.id, worker_id: r.worker_id, worker_name: r.worker_name, role: r.role,
                    work_site: r.work_site, work_date: r.work_date, shift: r.shift, attendance: r.attendance,
                    daily_wage: r.daily_wage, overtime_pay: r.overtime_pay, advance_paid: r.advance_paid,
                    wage_payable: r.wage_payable, balance_due: due, payment_status: r.payment_status, notes: r.notes
                )
            }.filter { q.isEmpty || "\($0.worker_name) \($0.work_site) \($0.role)".lowercased().contains(q) }
            let sum = LabourSummary(
                total_entries: logs.count,
                day_count: logs.filter { $0.shift == "day" || $0.shift == "both" }.count,
                night_count: logs.filter { $0.shift == "night" || $0.shift == "both" }.count,
                total_payable: logs.reduce(0) { $0 + $1.wage_payable },
                total_advance: logs.reduce(0) { $0 + $1.advance_paid },
                balance_due: logs.reduce(0) { $0 + $1.balance_due }
            )
            return LabourLogsResponse(logs: logs, summary: sum)
        }
        var comps = URLComponents()
        var items = [URLQueryItem(name: "limit", value: "200")]
        if !shift.isEmpty { items.append(URLQueryItem(name: "shift", value: shift)) }
        if !payStatus.isEmpty { items.append(URLQueryItem(name: "payment_status", value: payStatus)) }
        if !query.isEmpty { items.append(URLQueryItem(name: "q", value: query)) }
        comps.queryItems = items
        return try await send(serverUrl: serverUrl, path: "/api/v1/labour-logs?\(comps.percentEncodedQuery ?? "")", token: token)
    }

    func createLabourLog(
        serverUrl: String, token: String, workerId: String?, workerName: String, role: String,
        workSite: String, workDate: String, shift: String, attendance: String, dailyWage: Double,
        overtimePay: Double, advancePaid: Double, paymentStatus: String, notes: String, saveWorker: Bool
    ) async throws {
        if isSupabase(serverUrl) {
            let ws = try await ensureWorkspace(serverUrl: serverUrl, token: token)
            var finalWorkerId = workerId
            if finalWorkerId == nil && saveWorker {
                let wArr: [WorkerItem] = try await send(
                    serverUrl: serverUrl, path: "/rest/v1/workers", method: "POST",
                    body: ["workspace_id": ws.id, "full_name": workerName, "role": role, "default_daily_wage": dailyWage, "is_active": true],
                    token: token, extraHeaders: ["Prefer": "return=representation"]
                )
                finalWorkerId = wArr.first?.id
            }
            _ = try await sendData(
                serverUrl: serverUrl, path: "/rest/v1/labour_logs", method: "POST",
                body: [
                    "workspace_id": ws.id, "worker_id": finalWorkerId ?? NSNull(),
                    "worker_name": workerName, "role": role, "work_site": workSite,
                    "work_date": workDate, "shift": shift, "attendance": attendance,
                    "daily_wage": dailyWage, "overtime_pay": overtimePay, "advance_paid": advancePaid,
                    "payment_status": paymentStatus, "notes": notes.isEmpty ? NSNull() : notes
                ],
                token: token
            )
            return
        }
        struct SingleLogRes: Decodable { let log: LabourLogItem }
        let _: SingleLogRes = try await send(
            serverUrl: serverUrl, path: "/api/v1/labour-logs", method: "POST",
            body: [
                "worker_id": workerId ?? NSNull(), "worker_name": workerName, "role": role,
                "work_site": workSite, "work_date": workDate, "shift": shift, "attendance": attendance,
                "daily_wage": dailyWage, "overtime_pay": overtimePay, "advance_paid": advancePaid,
                "payment_status": paymentStatus, "notes": notes, "save_worker": saveWorker
            ],
            token: token
        )
    }

    func updateLabourPayment(serverUrl: String, token: String, logId: String, paymentStatus: String) async throws {
        if isSupabase(serverUrl) {
            _ = try await sendData(serverUrl: serverUrl, path: "/rest/v1/labour_logs?id=eq.\(logId)", method: "PATCH", body: ["payment_status": paymentStatus], token: token)
            return
        }
        struct SingleLogRes: Decodable { let log: LabourLogItem }
        let _: SingleLogRes = try await send(
            serverUrl: serverUrl, path: "/api/v1/labour-logs/\(logId)", method: "PATCH",
            body: ["payment_status": paymentStatus], token: token
        )
    }

    func deleteLabourLog(serverUrl: String, token: String, logId: String) async throws {
        if isSupabase(serverUrl) {
            _ = try await sendData(serverUrl: serverUrl, path: "/rest/v1/labour_logs?id=eq.\(logId)", method: "DELETE", token: token)
            return
        }
        struct OkRes: Decodable { let ok: Bool }
        let _: OkRes = try await send(serverUrl: serverUrl, path: "/api/v1/labour-logs/\(logId)", method: "DELETE", token: token)
    }
}
