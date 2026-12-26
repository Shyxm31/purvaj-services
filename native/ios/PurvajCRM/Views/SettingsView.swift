import SwiftUI

struct SettingsView: View {
    let user: UserProfile
    let serverUrl: String
    let onSignOut: () -> Void
    @Environment(\.openURL) private var openURL

    var body: some View {
        NavigationStack {
            Form {
                Section("Owner Profile") {
                    LabeledContent("Name", value: user.full_name)
                    LabeledContent("Email", value: user.email)
                }
                Section("Connected Server") {
                    Text(serverUrl)
                        .font(.system(.caption, design: .monospaced))
                        .textSelection(.enabled)
                    Button("Open Purvaj Website") {
                        if let u = URL(string: "\(serverUrl)/") { openURL(u) }
                    }
                }
                Section {
                    Button("Sign Out", role: .destructive, action: onSignOut)
                }
            }
            .navigationTitle("Settings")
        }
    }
}
