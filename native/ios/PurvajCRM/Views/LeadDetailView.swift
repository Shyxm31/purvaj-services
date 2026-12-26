import SwiftUI

struct LeadDetailView: View {
    let leadId: String
    let serverUrl: String
    let token: String
    let onChanged: () -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    @State private var loading = true
    @State private var lead: LeadItem?
    @State private var notes: [LeadNote] = []
    @State private var status = "new"
    @State private var priority = "normal"
    @State private var followUp = ""
    @State private var quote = ""
    @State private var noteText = ""
    @State private var saving = false
    @State private var confirmDelete = false
    @State private var errorMessage: String?
    @State private var savedBanner = false

    var body: some View {
        NavigationStack {
            Group {
                if loading || lead == nil {
                    ProgressView().tint(PurvajTheme.bronze)
                } else if let lead {
                    Form {
                        Section {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(lead.full_name).font(.title2.bold())
                                Text("\(lead.phone) • \(lead.site_name ?? "")").font(.subheadline).foregroundStyle(.secondary)
                            }
                            HStack(spacing: 8) {
                                Button("Call") {
                                    if let u = URL(string: "tel:\(lead.phone)") { openURL(u) }
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(PurvajTheme.charcoal)

                                Button("WhatsApp") {
                                    let msg = "Hello \(lead.full_name), regarding your request (\(lead.reference_id))."
                                    if let e = msg.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
                                       let u = URL(string: "https://wa.me/\(formatWhatsAppPhone(lead.phone))?text=\(e)") {
                                        openURL(u)
                                    }
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(PurvajTheme.whatsapp)

                                Button("SMS") {
                                    if let u = URL(string: "sms:\(lead.phone)") { openURL(u) }
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(PurvajTheme.bronze)
                            }
                        }

                        Section("Inquiry Details") {
                            LabeledContent("Reference", value: lead.reference_id)
                            LabeledContent("City / Area", value: lead.city_area ?? "-")
                            LabeledContent("Service", value: lead.service_needed ?? "-")
                            if let est = lead.estimated_range, !est.isEmpty {
                                LabeledContent("Site Estimate", value: est)
                            }
                            if let pd = lead.preferred_date, !pd.isEmpty {
                                LabeledContent("Preferred Date", value: pd)
                            }
                            if let cf = lead.custom_fields {
                                ForEach(cf.keys.sorted(), id: \.self) { k in
                                    LabeledContent(k, value: cf[k]?.displayString ?? "")
                                }
                            }
                            if let msg = lead.message, !msg.isEmpty {
                                Text(msg).font(.body)
                            }
                        }

                        Section("Update Lead") {
                            Picker("Status", selection: $status) {
                                ForEach(leadStatuses, id: \.self) { Text(statusLabel($0)).tag($0) }
                            }
                            Picker("Priority", selection: $priority) {
                                ForEach(leadPriorities, id: \.self) { Text($0.capitalized).tag($0) }
                            }
                            TextField("Follow-up Date (YYYY-MM-DD)", text: $followUp)
                            TextField("Quoted Amount (₹)", text: $quote).keyboardType(.decimalPad)
                            Button(savedBanner ? "Saved!" : "Save Updates") {
                                Task { await saveUpdate() }
                            }
                            .disabled(saving)
                            Button("Delete Lead", role: .destructive) {
                                confirmDelete = true
                            }
                        }

                        Section("Call & Visit Notes") {
                            HStack {
                                TextField("Add follow-up note...", text: $noteText)
                                Button("Add") {
                                    Task { await addNote() }
                                }
                                .disabled(noteText.trimmingCharacters(in: .whitespaces).isEmpty || saving)
                            }
                            ForEach(notes) { note in
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(note.body)
                                    Text("\(note.author_name) • \(note.created_at.prefix(16).replacingOccurrences(of: "T", with: " "))")
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle(lead?.reference_id ?? "Client Details")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }
                }
            }
            .confirmationDialog("Delete this lead?", isPresented: $confirmDelete) {
                Button("Delete", role: .destructive) {
                    Task {
                        do {
                            try await CrmApi.shared.deleteLead(serverUrl: serverUrl, token: token, leadId: leadId)
                            onChanged()
                            dismiss()
                        } catch let err {
                            errorMessage = err.localizedDescription
                        }
                    }
                }
            }
            .alert("Error", isPresented: Binding(
                get: { errorMessage != nil },
                set: { if !$0 { errorMessage = nil } }
            )) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(errorMessage ?? "")
            }
            .task { await loadDetail() }
        }
    }

    private func loadDetail() async {
        loading = true
        defer { loading = false }
        do {
            let res = try await CrmApi.shared.getLeadDetail(serverUrl: serverUrl, token: token, leadId: leadId)
            lead = res.lead
            notes = res.notes
            status = res.lead.status
            priority = res.lead.priority
            followUp = res.lead.follow_up_date ?? ""
            quote = res.lead.quoted_amount.map { String(Int($0)) } ?? ""
        } catch let err {
            errorMessage = err.localizedDescription
        }
    }

    private func saveUpdate() async {
        saving = true
        defer { saving = false }
        let amount = Double(quote.trimmingCharacters(in: .whitespaces))
        do {
            let updated = try await CrmApi.shared.updateLead(
                serverUrl: serverUrl, token: token, leadId: leadId,
                status: status, priority: priority, followUp: followUp, quotedAmount: amount
            )
            lead = updated
            savedBanner = true
            onChanged()
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            savedBanner = false
        } catch let err {
            errorMessage = err.localizedDescription
        }
    }

    private func addNote() async {
        let trimmed = noteText.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return }
        saving = true
        defer { saving = false }
        do {
            try await CrmApi.shared.addNote(serverUrl: serverUrl, token: token, leadId: leadId, text: trimmed)
            noteText = ""
            await loadDetail()
            onChanged()
        } catch let err {
            errorMessage = err.localizedDescription
        }
    }
}
