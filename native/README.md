# Purvaj CRM — Native Android & iOS Apps

Native single-owner CRM apps built with minimal dependencies, supporting both **Supabase (PostgreSQL + Auth + RLS)** and the self-hosted **`crm/server.mjs`** REST API.

| Platform | Folder | Tech Stack | Storage |
|---|---|---|---|
| **Android** | `native/android/` | Kotlin + Jetpack Compose + Material 3 | App-private `SharedPreferences` |
| **iOS** | `native/ios/` | Swift + SwiftUI (iOS 16+) | Apple Keychain (`Security`) |

## Feature Summary

- **Android (latest):**
  - Horizontal swipe pager between **Leads** and **Labour**
  - UPI-style raised center `+ Log` button
  - **Worker Profiles** (compressed photo avatars via `PhotoUtils.kt`, default shift, role, daily wage) + streamlined 6-field quick-log dialog
  - Brand-tap **Settings bottom sheet** (account status, Lead CSV export, Sign Out)
  - Labour & Leads **CSV export** via Storage Access Framework
  - Forgot / Reset Password flow
  - HTTPS-only release manifest (`usesCleartextTraffic="false"`) with debug override for local Wi-Fi testing
- **iOS:**
  - Leads, Labour, and Settings views with Apple Keychain storage, Forgot/Reset Password, and Supabase URL auto-detection
  - *(Worker Profiles, swipe pager, and brand menu are planned for parity with Android)*

---

## 1. Run & Build Android (`native/android/`)

1. Copy `native/android/local.properties.example` to `native/android/local.properties` and set `sdk.dir` to your Android SDK path.
2. Open `native/android/` in **Android Studio** and let Gradle sync.
3. Run on a device/emulator (▶), or build a signed release APK via **Build → Generate Signed App Bundle / APK**.
4. On the login screen, **Server settings** opens automatically when unconfigured:
   - **Supabase:** enter `https://<project-ref>.supabase.co` + your **publishable / anon key**
   - **Local Node server:** start `node crm/server.mjs` and enter `http://<YOUR-LAN-IP>:3001`

---

## 2. Run & Build iOS (`native/ios/`)

Requires macOS with full **Xcode** installed:

1. With [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`):
   ```bash
   cd native/ios
   xcodegen generate
   open PurvajCRM.xcodeproj
   ```
2. Select your Signing Team in Xcode, connect an iPhone (or choose a simulator), and press **Run (▶)**.
