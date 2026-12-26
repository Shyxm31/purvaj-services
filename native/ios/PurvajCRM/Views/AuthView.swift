import SwiftUI

struct AuthView: View {
    let initialServerUrl: String
    let initialAnonKey: String
    let onAuthenticated: (String, String, AuthResponse) -> Void

    enum AuthMode { case login, setup, forgot, reset }

    @State private var serverUrl: String = ""
    @State private var anonKey: String = ""
    @State private var mode: AuthMode = .login
    @State private var fullName = ""
    @State private var email = ""
    @State private var password = ""
    @State private var resetCode = ""
    @State private var newPassword = ""
    @State private var confirmPassword = ""
    @State private var statusNote = ""
    @State private var error = ""
    @State private var loading = false

    init(initialServerUrl: String, initialAnonKey: String = "", onAuthenticated: @escaping (String, String, AuthResponse) -> Void) {
        self.initialServerUrl = initialServerUrl
        self.initialAnonKey = initialAnonKey
        self.onAuthenticated = onAuthenticated
        _serverUrl = State(initialValue: initialServerUrl.isEmpty ? "https://your-project.supabase.co" : initialServerUrl)
        _anonKey = State(initialValue: initialAnonKey)
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Spacer(minLength: 40)

                VStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 12) {
                        Image("PurvajLogo")
                            .resizable()
                            .scaledToFill()
                            .frame(width: 54, height: 54)
                            .clipShape(RoundedRectangle(cornerRadius: 14))
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Purvaj CRM")
                                .font(.title2.bold())
                                .foregroundStyle(PurvajTheme.charcoal)
                            Text(mode == .setup ? "First-Time Owner Setup" : mode == .forgot ? "Reset Password" : mode == .reset ? "Enter Reset Code" : "Private Owner App")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(PurvajTheme.bronze)
                        }
                    }
                    .padding(.bottom, 4)

                    VStack(alignment: .leading, spacing: 6) {
                        Text("CRM SERVER URL").font(.caption2.bold()).foregroundStyle(.secondary)
                        HStack(spacing: 8) {
                            TextField("https://your-crm-domain.com", text: $serverUrl)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .keyboardType(.URL)
                                .padding(12)
                                .background(PurvajTheme.bg)
                                .clipShape(RoundedRectangle(cornerRadius: 12))
                            Button("Check") {
                                Task { await checkServer() }
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 12)
                            .background(PurvajTheme.linen)
                            .foregroundStyle(PurvajTheme.charcoal)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                            .disabled(loading)
                        }
                    }

                    if CrmApi.shared.isSupabase(serverUrl) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("SUPABASE ANON KEY").font(.caption2.bold()).foregroundStyle(.secondary)
                            TextField("Paste publishable / anon key", text: $anonKey)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .padding(12)
                                .background(PurvajTheme.bg)
                                .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                    }

                    if !statusNote.isEmpty {
                        Text(statusNote)
                            .font(.caption)
                            .foregroundStyle(Color(hex: "#6E441A"))
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color(hex: "#FFF8EE"))
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                    }

                    if mode == .setup {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("OWNER NAME").font(.caption2.bold()).foregroundStyle(.secondary)
                            TextField("Your name", text: $fullName)
                                .padding(12)
                                .background(PurvajTheme.bg)
                                .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                    }

                    VStack(alignment: .leading, spacing: 6) {
                        Text("EMAIL").font(.caption2.bold()).foregroundStyle(.secondary)
                        TextField("owner@example.com", text: $email)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.emailAddress)
                            .padding(12)
                            .background(PurvajTheme.bg)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }

                    if mode == .login || mode == .setup {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("PASSWORD").font(.caption2.bold()).foregroundStyle(.secondary)
                            SecureField("At least 8 characters", text: $password)
                                .padding(12)
                                .background(PurvajTheme.bg)
                                .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                    }

                    if mode == .reset {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("6-DIGIT RESET CODE").font(.caption2.bold()).foregroundStyle(.secondary)
                            TextField("123456", text: $resetCode)
                                .keyboardType(.numberPad)
                                .padding(12)
                                .background(PurvajTheme.bg)
                                .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                        VStack(alignment: .leading, spacing: 6) {
                            Text("NEW PASSWORD").font(.caption2.bold()).foregroundStyle(.secondary)
                            SecureField("At least 8 characters", text: $newPassword)
                                .padding(12)
                                .background(PurvajTheme.bg)
                                .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                        VStack(alignment: .leading, spacing: 6) {
                            Text("CONFIRM NEW PASSWORD").font(.caption2.bold()).foregroundStyle(.secondary)
                            SecureField("Re-enter new password", text: $confirmPassword)
                                .padding(12)
                                .background(PurvajTheme.bg)
                                .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                    }

                    if !error.isEmpty {
                        Text(error)
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(PurvajTheme.danger)
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(PurvajTheme.dangerBg)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                    }

                    Button {
                        Task { await submit() }
                    } label: {
                        Group {
                            if loading {
                                ProgressView().tint(.white)
                            } else {
                                Text(mode == .setup ? "Create Owner Login" : mode == .forgot ? "Send Reset Code" : mode == .reset ? "Reset Password" : "Sign In").bold()
                            }
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 14)
                        .background(PurvajTheme.bronze)
                        .foregroundStyle(.white)
                        .clipShape(Capsule())
                    }
                    .disabled(loading)

                    if mode != .setup {
                        Button(mode == .login ? "Forgot password?" : "Back to Sign In") {
                            error = ""
                            statusNote = ""
                            mode = mode == .login ? .forgot : .login
                        }
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(PurvajTheme.bronze)
                        .frame(maxWidth: .infinity)
                    }

                    Text("Local test: run node crm/server.mjs and enter http://<MAC-IP>:3001. Once hosted, use your https:// URL.")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                }
                .padding(22)
                .background(.white)
                .clipShape(RoundedRectangle(cornerRadius: 24))
                .shadow(color: .black.opacity(0.08), radius: 16, y: 8)
                .padding(.horizontal, 18)
            }
        }
        .background(PurvajTheme.bg.ignoresSafeArea())
    }

    private func checkServer() async {
        error = ""
        statusNote = ""
        loading = true
        defer { loading = false }
        let clean = serverUrl.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        CrmApi.shared.supabaseAnonKey = anonKey.trimmingCharacters(in: .whitespaces)
        guard clean.hasPrefix("http://") || clean.hasPrefix("https://") else {
            error = "Server URL must start with http:// or https://"
            return
        }
        do {
            let initialized = try await CrmApi.shared.authStatus(serverUrl: clean)
            serverUrl = clean
            mode = initialized ? .login : .setup
            statusNote = mode == .setup ? "Server connected! Create your owner login below." : "Server connected! Please sign in."
        } catch let e {
            error = e.localizedDescription
        }
    }

    private func submit() async {
        error = ""
        statusNote = ""
        let clean = serverUrl.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        CrmApi.shared.supabaseAnonKey = anonKey.trimmingCharacters(in: .whitespaces)
        guard clean.hasPrefix("http://") || clean.hasPrefix("https://") else {
            error = "Server URL must start with http:// or https://"
            return
        }
        guard !email.trimmingCharacters(in: .whitespaces).isEmpty else {
            error = "Please enter your email address."
            return
        }
        loading = true
        defer { loading = false }
        do {
            switch mode {
            case .forgot:
                let msg = try await CrmApi.shared.forgotPassword(serverUrl: clean, email: email.lowercased())
                mode = .reset
                statusNote = msg
            case .reset:
                guard newPassword == confirmPassword else {
                    error = "New passwords do not match."
                    return
                }
                guard newPassword.count >= 8 else {
                    error = "Password must be at least 8 characters."
                    return
                }
                let msg = try await CrmApi.shared.resetPassword(serverUrl: clean, email: email.lowercased(), code: resetCode, newPassword: newPassword)
                resetCode = ""; newPassword = ""; confirmPassword = ""; password = ""
                mode = .login
                statusNote = msg
            case .setup:
                guard fullName.trimmingCharacters(in: .whitespaces).count >= 2, password.count >= 8 else {
                    error = "Enter your name and a password (at least 8 characters)."
                    return
                }
                let res = try await CrmApi.shared.setup(serverUrl: clean, fullName: fullName.trimmingCharacters(in: .whitespaces), email: email.lowercased(), password: password)
                onAuthenticated(clean, anonKey.trimmingCharacters(in: .whitespaces), res)
            case .login:
                guard password.count >= 8 else {
                    error = "Password must be at least 8 characters."
                    return
                }
                let res = try await CrmApi.shared.login(serverUrl: clean, email: email.lowercased(), password: password)
                onAuthenticated(clean, anonKey.trimmingCharacters(in: .whitespaces), res)
            }
        } catch let e {
            error = e.localizedDescription
        }
    }
}
