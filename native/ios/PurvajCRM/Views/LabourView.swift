import SwiftUI

struct LabourView: View {
    let workers: [WorkerItem]
    let logs: [LabourLogItem]
    let summary: LabourSummary
    @Binding var shiftFilter: String
    @Binding var payFilter: String
    @Binding var searchQuery: String
    let serverUrl: String
    let token: String
    let onRefresh: () async -> Void

    @State private var showAdd = false
    @State private var deleteTarget: LabourLogItem?
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 10) {
                    HStack(spacing: 8) {
                        LabKpiBox(label: "Balance Due", value: "₹\(Int(summary.balance_due))", dark: true)
                        LabKpiBox(label: "Total Wage", value: "₹\(Int(summary.total_payable))", dark: false)
                        LabKpiBox(label: "Day / Night", value: "\(summary.day_count) / \(summary.night_count)", dark: false)
                    }

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            LabFilterChip(label: "All Shifts", active: shiftFilter.isEmpty) { shiftFilter = "" }
                            ForEach(labourShifts, id: \.self) { sh in
                                LabFilterChip(label: shiftLabel(sh), active: shiftFilter == sh) { shiftFilter = sh }
                            }
                        }
                    }

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            LabFilterChip(label: "All Pay", active: payFilter.isEmpty) { payFilter = "" }
                            ForEach(labourPayStatuses, id: \.self) { p in
                                LabFilterChip(label: p.capitalized, active: payFilter == p) { payFilter = p }
                            }
                        }
                    }

                    if logs.isEmpty {
                        VStack(spacing: 6) {
                            Image(systemName: "person.3").font(.largeTitle).foregroundStyle(.secondary)
                            Text("No labour entries yet").font(.headline)
                            Text("Tap + to log daily wages, work site, and day/night shift.")
                                .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                        }
                        .padding(32)
                        .frame(maxWidth: .infinity)
                        .background(.white)
                        .clipShape(RoundedRectangle(cornerRadius: 16))
                    } else {
                        ForEach(logs) { item in
                            LabourCard(
                                item: item,
                                onTogglePaid: {
                                    Task {
                                        let next = item.payment_status == "paid" ? "unpaid" : "paid"
                                        do {
                                            try await CrmApi.shared.updateLabourPayment(serverUrl: serverUrl, token: token, logId: item.id, paymentStatus: next)
                                            await onRefresh()
                                        } catch let e { errorMessage = e.localizedDescription }
                                    }
                                },
                                onDelete: { deleteTarget = item }
                            )
                        }
                    }
                }
                .padding(14)
            }
            .background(PurvajTheme.bg)
            .refreshable { await onRefresh() }
            .navigationTitle("Labour Log")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $searchQuery, prompt: "Search worker or site...")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showAdd = true } label: { Image(systemName: "plus") }
                }
            }
            .sheet(isPresented: $showAdd) {
                AddLabourSheet(workers: workers, serverUrl: serverUrl, token: token) {
                    Task { await onRefresh() }
                }
            }
            .confirmationDialog(
                "Delete labour entry?",
                isPresented: Binding(get: { deleteTarget != nil }, set: { if !$0 { deleteTarget = nil } }),
                titleVisibility: .visible
            ) {
                Button("Delete", role: .destructive) {
                    guard let t = deleteTarget else { return }
                    deleteTarget = nil
                    Task {
                        do {
                            try await CrmApi.shared.deleteLabourLog(serverUrl: serverUrl, token: token, logId: t.id)
                            await onRefresh()
                        } catch let e { errorMessage = e.localizedDescription }
                    }
                }
            }
            .alert("Error", isPresented: Binding(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(errorMessage ?? "")
            }
        }
    }
}

private struct LabKpiBox: View {
    let label: String
    let value: String
    let dark: Bool

    var body: some View {
        VStack(spacing: 2) {
            Text(label.uppercased()).font(.caption2.bold()).foregroundStyle(dark ? PurvajTheme.bronzeLight : .secondary)
            Text(value).font(.headline.bold()).foregroundStyle(dark ? .white : PurvajTheme.charcoal).lineLimit(1).minimumScaleFactor(0.75)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 11)
        .background(dark ? PurvajTheme.charcoal : .white)
        .clipShape(RoundedRectangle(cornerRadius: 14))
    }
}

private struct LabFilterChip: View {
    let label: String
    let active: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(label)
                .font(.caption.weight(.semibold))
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(active ? PurvajTheme.charcoal : .white)
                .foregroundStyle(active ? .white : PurvajTheme.charcoal)
                .clipShape(Capsule())
        }
    }
}

private struct LabourCard: View {
    let item: LabourLogItem
    let onTogglePaid: () -> Void
    let onDelete: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.worker_name).font(.headline)
                    Text("\(item.work_site) • \(item.work_date)").font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Text(shiftLabel(item.shift).uppercased())
                    .font(.caption2.bold())
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(item.shift == "night" ? PurvajTheme.charcoal : Color(hex: "#FEF3C7"))
                    .foregroundStyle(item.shift == "night" ? Color(hex: "#FDE68A") : Color(hex: "#92400E"))
                    .clipShape(Capsule())
            }
            HStack(spacing: 6) {
                Text(item.role).font(.caption2.bold()).padding(.horizontal, 8).padding(.vertical, 3).background(PurvajTheme.linen).clipShape(Capsule())
                Text(attendanceLabel(item.attendance)).font(.caption2.bold()).padding(.horizontal, 8).padding(.vertical, 3).background(PurvajTheme.linen).clipShape(Capsule())
                Text(item.payment_status.uppercased())
                    .font(.caption2.bold())
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background(item.payment_status == "paid" ? PurvajTheme.okBg : PurvajTheme.dangerBg)
                    .foregroundStyle(item.payment_status == "paid" ? PurvajTheme.ok : PurvajTheme.danger)
                    .clipShape(Capsule())
            }
            Text("Wage ₹\(Int(item.wage_payable)) • Advance ₹\(Int(item.advance_paid)) • Due ₹\(Int(item.balance_due))")
                .font(.caption).foregroundStyle(.secondary)
            if let notes = item.notes, !notes.isEmpty {
                Text(notes).font(.caption).foregroundStyle(PurvajTheme.charcoal)
            }
            HStack(spacing: 10) {
                Button(item.payment_status == "paid" ? "Mark Unpaid" : "Mark Paid", action: onTogglePaid)
                    .buttonStyle(.borderedProminent).tint(PurvajTheme.bronze)
                Button("Delete", role: .destructive, action: onDelete)
                    .buttonStyle(.bordered)
            }
            .font(.caption.bold())
        }
        .padding(14)
        .background(.white)
        .clipShape(RoundedRectangle(cornerRadius: 16))
    }
}

private struct AddLabourSheet: View {
    let workers: [WorkerItem]
    let serverUrl: String
    let token: String
    let onSaved: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var workerId: String = ""
    @State private var workerName = ""
    @State private var role = "Painter"
    @State private var workSite = ""
    @State private var workDate = {
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; return f.string(from: Date())
    }()
    @State private var shift = "day"
    @State private var attendance = "present"
    @State private var dailyWage = "800"
    @State private var overtime = "0"
    @State private var advance = "0"
    @State private var payStatus = "unpaid"
    @State private var notes = ""
    @State private var saveWorker = false
    @State private var saving = false
    @State private var errText = ""

    var body: some View {
        NavigationStack {
            Form {
                if !workers.isEmpty {
                    Picker("Saved Worker", selection: $workerId) {
                        Text("New / One-off Worker").tag("")
                        ForEach(workers.filter(\.is_active)) { w in
                            Text("\(w.full_name) (₹\(Int(w.default_daily_wage)))").tag(w.id)
                        }
                    }
                    .onChange(of: workerId) { id in
                        if let w = workers.first(where: { $0.id == id }) {
                            workerName = w.full_name
                            role = w.role
                            dailyWage = String(Int(w.default_daily_wage))
                            saveWorker = false
                        }
                    }
                }
                TextField("Worker Name *", text: $workerName)
                Picker("Role", selection: $role) {
                    ForEach(workerRoles, id: \.self) { Text($0).tag($0) }
                }
                TextField("Work Site *", text: $workSite)
                TextField("Date (YYYY-MM-DD)", text: $workDate)
                Picker("Shift", selection: $shift) {
                    ForEach(labourShifts, id: \.self) { Text(shiftLabel($0)).tag($0) }
                }
                Picker("Attendance", selection: $attendance) {
                    ForEach(labourAttendance, id: \.self) { Text(attendanceLabel($0)).tag($0) }
                }
                TextField("Daily Wage (₹)", text: $dailyWage).keyboardType(.decimalPad)
                TextField("Overtime (₹)", text: $overtime).keyboardType(.decimalPad)
                TextField("Advance Paid (₹)", text: $advance).keyboardType(.decimalPad)
                Picker("Payment Status", selection: $payStatus) {
                    ForEach(labourPayStatuses, id: \.self) { Text($0.capitalized).tag($0) }
                }
                if workerId.isEmpty {
                    Toggle("Save worker to roster", isOn: $saveWorker)
                }
                TextField("Notes (optional)", text: $notes)
                if !errText.isEmpty {
                    Text(errText).foregroundStyle(PurvajTheme.danger).font(.footnote)
                }
                Button(saving ? "Saving..." : "Save Labour Entry") {
                    Task { await submit() }
                }
                .disabled(saving)
            }
            .navigationTitle("Log Daily Labour")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { Button("Cancel") { dismiss() } }
            }
        }
    }

    private func submit() async {
        errText = ""
        guard workerName.trimmingCharacters(in: .whitespaces).count >= 2,
              workSite.trimmingCharacters(in: .whitespaces).count >= 2 else {
            errText = "Enter worker name and work site."
            return
        }
        saving = true
        defer { saving = false }
        do {
            try await CrmApi.shared.createLabourLog(
                serverUrl: serverUrl,
                token: token,
                workerId: workerId.isEmpty ? nil : workerId,
                workerName: workerName.trimmingCharacters(in: .whitespaces),
                role: role,
                workSite: workSite.trimmingCharacters(in: .whitespaces),
                workDate: workDate,
                shift: shift,
                attendance: attendance,
                dailyWage: Double(dailyWage) ?? 0,
                overtimePay: Double(overtime) ?? 0,
                advancePaid: Double(advance) ?? 0,
                paymentStatus: payStatus,
                notes: notes.trimmingCharacters(in: .whitespaces),
                saveWorker: saveWorker
            )
            onSaved()
            dismiss()
        } catch let e {
            errText = e.localizedDescription
        }
    }
}
