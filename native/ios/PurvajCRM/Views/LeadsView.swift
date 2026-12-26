import SwiftUI

struct LeadsView: View {
    let leads: [LeadItem]
    let stats: CrmStats
    @Binding var selectedStatus: String
    @Binding var searchQuery: String
    let onRefresh: () async -> Void
    let onOpenLead: (LeadItem) -> Void

    @Environment(\.openURL) private var openURL

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollView {
                    LazyVStack(spacing: 10) {
                        // KPIs
                        HStack(spacing: 8) {
                            KpiCard(label: "New", value: stats.new_count, dark: true)
                            KpiCard(label: "Today", value: stats.today_count, dark: false)
                            KpiCard(label: "Visits", value: stats.site_visit_count, dark: false)
                            KpiCard(label: "Total", value: stats.total, dark: false)
                        }

                        // Status Chips
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                FilterChip(label: "All", active: selectedStatus.isEmpty) { selectedStatus = "" }
                                ForEach(leadStatuses, id: \.self) { st in
                                    FilterChip(label: statusLabel(st), active: selectedStatus == st) {
                                        selectedStatus = st
                                    }
                                }
                            }
                            .padding(.vertical, 4)
                        }

                        if leads.isEmpty {
                            VStack(spacing: 8) {
                                Image(systemName: "tray")
                                    .font(.largeTitle)
                                    .foregroundStyle(.secondary)
                                Text("No client requests yet").font(.headline)
                                Text("Pull down to refresh. Leads from Purvaj and your connected websites will show up here.")
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                                    .multilineTextAlignment(.center)
                            }
                            .padding(34)
                            .frame(maxWidth: .infinity)
                            .background(.white)
                            .clipShape(RoundedRectangle(cornerRadius: 18))
                        } else {
                            ForEach(leads) { lead in
                                LeadCard(
                                    lead: lead,
                                    onTap: { onOpenLead(lead) },
                                    onCall: {
                                        if let url = URL(string: "tel:\(lead.phone)") { openURL(url) }
                                    },
                                    onWhatsApp: {
                                        let msg = "Hello \(lead.full_name), thank you for contacting \(lead.site_name ?? "Purvaj Services") (Ref: \(lead.reference_id))."
                                        if let enc = msg.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
                                           let url = URL(string: "https://wa.me/\(formatWhatsAppPhone(lead.phone))?text=\(enc)") {
                                            openURL(url)
                                        }
                                    }
                                )
                            }
                        }
                    }
                    .padding(14)
                }
                .background(PurvajTheme.bg)
                .refreshable { await onRefresh() }
            }
            .navigationTitle("Purvaj CRM")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $searchQuery, prompt: "Search name, phone, area, ref...")
            .toolbarBackground(PurvajTheme.charcoal, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(.dark, for: .navigationBar)
        }
    }
}

private struct KpiCard: View {
    let label: String
    let value: Int
    let dark: Bool

    var body: some View {
        VStack(spacing: 2) {
            Text(label.uppercased())
                .font(.caption2.bold())
                .foregroundStyle(dark ? PurvajTheme.bronzeLight : .secondary)
            Text("\(value)")
                .font(.title3.bold())
                .foregroundStyle(dark ? .white : PurvajTheme.charcoal)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 12)
        .background(dark ? PurvajTheme.charcoal : .white)
        .clipShape(RoundedRectangle(cornerRadius: 14))
    }
}

private struct FilterChip: View {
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

private struct LeadCard: View {
    let lead: LeadItem
    let onTap: () -> Void
    let onCall: () -> Void
    let onWhatsApp: () -> Void

    var body: some View {
        let st = PurvajTheme.statusColors(lead.status)
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(lead.full_name).font(.headline).foregroundStyle(PurvajTheme.charcoal)
                    let sub = [lead.service_needed, lead.city_area].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " • ")
                    Text(sub.isEmpty ? lead.phone : sub)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer()
                Text(statusLabel(lead.status).uppercased())
                    .font(.caption2.bold())
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(st.bg)
                    .foregroundStyle(st.fg)
                    .clipShape(Capsule())
            }

            HStack(spacing: 6) {
                Text(lead.reference_id)
                    .font(.caption2.bold())
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(PurvajTheme.bronze.opacity(0.14))
                    .foregroundStyle(Color(hex: "#7C4B1A"))
                    .clipShape(Capsule())
            }

            Divider()

            HStack(spacing: 8) {
                Button(action: onCall) {
                    Label("Call \(lead.phone)", systemImage: "phone.fill")
                        .font(.caption.bold())
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 9)
                        .background(PurvajTheme.charcoal)
                        .foregroundStyle(.white)
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                }
                Button(action: onWhatsApp) {
                    Label("WhatsApp", systemImage: "message.fill")
                        .font(.caption.bold())
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 9)
                        .background(PurvajTheme.whatsapp)
                        .foregroundStyle(.white)
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                }
            }
        }
        .padding(14)
        .background(.white)
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .onTapGesture(perform: onTap)
    }
}
