import SwiftUI

struct ContentView: View {
    @State private var booting = true
    @State private var serverUrl = KeychainHelper.read(key: "server_url") ?? ""
    @State private var anonKey = KeychainHelper.read(key: "supabase_anon_key") ?? ""
    @State private var token = KeychainHelper.read(key: "session_token") ?? ""
    @State private var user: UserProfile?

    @State private var leads: [LeadItem] = []
    @State private var stats: CrmStats = .empty
    @State private var workers: [WorkerItem] = []
    @State private var labourLogs: [LabourLogItem] = []
    @State private var labourSummary: LabourSummary = .empty
    @State private var labShiftFilter = ""
    @State private var labPayFilter = ""
    @State private var labSearchQuery = ""
    @State private var selectedStatus = ""
    @State private var searchQuery = ""
    @State private var activeLead: LeadItem?

    var body: some View {
        Group {
            if booting {
                ZStack {
                    PurvajTheme.charcoal.ignoresSafeArea()
                    ProgressView().tint(PurvajTheme.bronzeLight)
                }
            } else if let currentUser = user {
                TabView {
                    LeadsView(
                        leads: leads,
                        stats: stats,
                        selectedStatus: $selectedStatus,
                        searchQuery: $searchQuery,
                        onRefresh: { await syncAll() },
                        onOpenLead: { activeLead = $0 }
                    )
                    .tabItem {
                        Label("Leads", systemImage: "bubble.left.and.bubble.right.fill")
                    }
                    .badge(stats.new_count)

                    LabourView(
                        workers: workers,
                        logs: labourLogs,
                        summary: labourSummary,
                        shiftFilter: $labShiftFilter,
                        payFilter: $labPayFilter,
                        searchQuery: $labSearchQuery,
                        serverUrl: serverUrl,
                        token: token,
                        onRefresh: { await syncAll() }
                    )
                    .tabItem {
                        Label("Labour", systemImage: "person.3.fill")
                    }

                    SettingsView(
                        user: currentUser,
                        serverUrl: serverUrl,
                        onSignOut: {
                            Task {
                                await CrmApi.shared.logout(serverUrl: serverUrl, token: token)
                                KeychainHelper.delete(key: "session_token")
                                token = ""
                                user = nil
                                leads = []
                                workers = []
                                labourLogs = []
                                labourSummary = .empty
                                stats = .empty
                            }
                        }
                    )
                    .tabItem {
                        Label("Settings", systemImage: "gearshape.fill")
                    }
                }
                .tint(PurvajTheme.bronze)
                .sheet(item: $activeLead) { lead in
                    LeadDetailView(
                        leadId: lead.id,
                        serverUrl: serverUrl,
                        token: token,
                        onChanged: { Task { await syncAll() } }
                    )
                }
                .task(id: "\(token)-\(selectedStatus)-\(searchQuery)-\(labShiftFilter)-\(labPayFilter)-\(labSearchQuery)") {
                    await syncAll()
                }
                .task(id: token) {
                    while !Task.isCancelled && !token.isEmpty {
                        try? await Task.sleep(nanoseconds: 15_000_000_000)
                        await syncAll()
                    }
                }
            } else {
                AuthView(initialServerUrl: serverUrl, initialAnonKey: anonKey) { url, key, auth in
                    KeychainHelper.save(url, key: "server_url")
                    KeychainHelper.save(key, key: "supabase_anon_key")
                    KeychainHelper.save(auth.token, key: "session_token")
                    CrmApi.shared.supabaseAnonKey = key
                    serverUrl = url
                    anonKey = key
                    token = auth.token
                    user = auth.user
                }
            }
        }
        .task {
            CrmApi.shared.supabaseAnonKey = anonKey
            if !serverUrl.isEmpty && !token.isEmpty {
                do {
                    let me = try await CrmApi.shared.me(serverUrl: serverUrl, token: token)
                    user = me.user
                } catch {
                    KeychainHelper.delete(key: "session_token")
                    token = ""
                }
            }
            booting = false
        }
    }

    private func syncAll() async {
        guard user != nil, !serverUrl.isEmpty, !token.isEmpty else { return }
        do {
            async let st = CrmApi.shared.getStats(serverUrl: serverUrl, token: token, siteId: "")
            async let l = CrmApi.shared.getLeads(serverUrl: serverUrl, token: token, siteId: "", status: selectedStatus, query: searchQuery)
            async let w = CrmApi.shared.getWorkers(serverUrl: serverUrl, token: token)
            async let lab = CrmApi.shared.getLabourLogs(serverUrl: serverUrl, token: token, shift: labShiftFilter, payStatus: labPayFilter, query: labSearchQuery)
            let (statsRes, leadsRes, workersRes, labourRes) = try await (st, l, w, lab)
            stats = statsRes
            leads = leadsRes
            workers = workersRes
            labourLogs = labourRes.logs
            labourSummary = labourRes.summary
        } catch let err as CrmApiError where err.status == 401 {
            KeychainHelper.delete(key: "session_token")
            token = ""
            user = nil
        } catch {
            // Keep cached view state on transient network blips
        }
    }
}
