# Purvaj Services — Website, Leads & Labour CRM

A full-stack client website, mobile-first **Web CRM PWA**, **Native Android app (Kotlin + Jetpack Compose)**, **Native iOS app (Swift + SwiftUI)**, and **zero-dependency Node.js/SQLite API** built for a painting & wood-polishing contracting business (25+ years of experience).

Designed so the entire production stack runs at **\$0/month** on **Cloudflare Pages + Supabase (PostgreSQL + Auth + RLS) + Resend SMTP**, while also supporting self-hosting via **Docker + Node.js (`node:sqlite`)**.

---

## Key Features

### Public Website (`index.html`)
- Mobile-responsive landing page featuring a **25+ years experience** showcase, optimized real-site project gallery (`assets/work/`), before/after comparison slider, and interactive **Cost Estimator** with print rate sheet & WhatsApp handoff.
- Consultation booking form wired directly to a **write-only Supabase RPC** (`submit_public_lead`) with honeypot spam filtering and automatic fallback to the self-hosted Node.js API.
- Security headers via `_headers` (CSP, HSTS, `X-Frame-Options: DENY`, `Permissions-Policy`).

### Web CRM PWA (`crm/app/`)
- Installable on Android & iOS home screens (`manifest.webmanifest` + service worker `sw.js`).
- **Leads Inbox:** KPI tiles, search, status pipeline (`new`, `contacted`, `site_visit`, `quoted`, `won`, `lost`), priority, follow-up date, quote amount (₹), call/visit notes, one-tap Call / WhatsApp / SMS, and CSV export.
- **Labour Log & Roster:** Daily wages, work site, Day/Night/Both shift tracking, attendance (`present`, `half_day`, `absent`), overtime, advances, automatic server-side `wage_payable` calculation, payment status, and CSV export.
- **Owner Auth:** Sign In, Forgot Password (6-digit OTP email), Reset Password, and Change Password.

### Native Android App (`native/android/` — Kotlin + Jetpack Compose + Material 3)
- Single-site Purvaj CRM experience with **horizontal swipe gestures** between **Leads** and **Labour**.
- **UPI-style raised center `+ Log` button** for one-tap daily attendance entry.
- **Profile-first Worker Roster:** Save regular workers with name, phone, compressed JPEG avatar (`PhotoUtils.kt`), default shift, role, and daily wage — then quick-log shifts with only 6 fields (auto-detected date, work site, attendance, overtime, advance, note).
- Brand-tap **Settings bottom sheet** (account status, Lead CSV export, Sign Out).
- HTTPS-only release manifest (`usesCleartextTraffic="false"`) with debug override for local Wi-Fi testing.
- Export Labour & Leads CSVs directly via Android's Storage Access Framework.

### Native iOS App (`native/ios/` — Swift + SwiftUI, iOS 16+)
- Core Leads, Labour, and Settings views with **Apple Keychain** token storage, Forgot/Reset Password, and Supabase auto-detection.
- Includes `project.yml` for [XcodeGen](https://github.com/yonaskolb/XcodeGen). *(Note: UI parity with the latest Android Worker Profiles & swipe pager is on the roadmap.)*

### Dual-Backend Architecture
- **Cloudflare + Supabase (\$0/mo):** Direct browser/mobile auth + PostgREST with strict **Row Level Security (RLS)** and explicit `GRANT` permissions (`authenticated` only; `anon` has no table access).
- **Self-Hosted Node.js (`crm/server.mjs`):** Zero external npm dependencies using built-in `node:sqlite` (Node 22.5+), strict static file allowlist, `scrypt` password hashing with timing defense, SHA-256 hashed session & reset tokens, CSRF `Origin` checks, rate limiting, and CSV formula-injection neutralization.

---

## Architecture Overview

```mermaid
flowchart LR
    Visitor["Website Visitor"] -->|POST / RPC| Web["Public Website\n(Cloudflare Pages)"]
    Web -->|"submit_public_lead()\n(write-only)"| DB[("Supabase PostgreSQL\n+ RLS + Auth")]
    OwnerPWA["Owner (Web CRM PWA)"] -->|"Auth + PostgREST"| DB
    OwnerAndroid["Owner (Android App\nKotlin / Compose)"] -->|"Auth + PostgREST"| DB
    OwneriOS["Owner (iOS App\nSwift / SwiftUI)"] -->|"Auth + PostgREST"| DB
    DB -->|"Forgot Password OTP"| Email["Resend SMTP"]

    subgraph Alt["Alternative: Self-Hosted Mode"]
        NodeAPI["crm/server.mjs\n(Zero-Dep Node.js)"] --- SQLite[("SQLite\nnode:sqlite")]
    end
```

See [docs/architecture.md](docs/architecture.md) for the full **ER diagram** and security model.

---

## Project Structure

```text
├── index.html                           # Public website & interactive estimator
├── _headers                             # Cloudflare Pages security headers
├── build-cloudflare.sh                  # Safe public-only static build script
├── assets/
│   ├── brand/                           # Logo & PWA / app icons
│   └── work/                            # Optimized project gallery photos
├── crm/
│   ├── app/                             # Mobile-first Web CRM PWA
│   │   └── supabase-config.example.js   # Config template (copy to supabase-config.js)
│   ├── supabase/schema.sql              # Postgres schema, RLS, triggers & RPCs
│   ├── server.mjs                       # Zero-dependency Node.js/SQLite API
│   ├── embed.js                         # Reusable lead-capture SDK
│   ├── Dockerfile                       # Containerized self-hosting build
│   ├── .env.example                     # Environment variable template
│   └── package.json
├── docs/
│   ├── architecture.md                  # System design, ER diagram & security
│   ├── deployment-cloudflare-supabase.md # $0/mo production setup guide
│   └── self-hosting.md                  # Docker / Node.js self-hosting guide
└── native/
    ├── README.md                        # Android & iOS setup guide
    ├── android/                         # Kotlin + Jetpack Compose app
    │   └── local.properties.example
    └── ios/                             # Swift + SwiftUI app (XcodeGen ready)
```

---

## Quick Start

### Option A — Local Self-Hosted Mode (Node.js 22.5+, Zero Dependencies)
```bash
cp crm/app/supabase-config.example.js crm/app/supabase-config.js
node crm/server.mjs
```
- Website: `http://localhost:3001/`
- Web CRM: `http://localhost:3001/crm/`

Leave `supabaseUrl` and `supabaseAnonKey` empty in `supabase-config.js` to use the local SQLite backend.

### Option B — Free Production Stack (Cloudflare Pages + Supabase + Resend)
1. Create a Supabase project and run [`crm/supabase/schema.sql`](crm/supabase/schema.sql) in the SQL Editor.
2. Copy `crm/app/supabase-config.example.js` → `crm/app/supabase-config.js` and add your **Project URL** and **Publishable (anon) key**.
3. Follow [docs/deployment-cloudflare-supabase.md](docs/deployment-cloudflare-supabase.md) to deploy with `bash build-cloudflare.sh` (output directory: `dist`).

### Native Mobile Apps
- **Android:** Copy `native/android/local.properties.example` → `native/android/local.properties`, open `native/android/` in Android Studio, and run or build the APK. On the login screen, open **Server settings** and enter your Supabase URL + anon key (or local `http://<LAN-IP>:3001`).
- **iOS:** Install Xcode + `xcodegen`, run `xcodegen generate` in `native/ios/`, and open `PurvajCRM.xcodeproj`. See [native/README.md](native/README.md).

---

## Status Matrix

| Component | Status | Notes |
|---|---|---|
| Public Website | Production-ready | Mobile fixes, interactive estimator, Supabase RPC form |
| Web CRM PWA | Production-ready | Leads, Labour Logs, Worker Roster, CSV, Forgot Password |
| Node.js / SQLite API | Production-ready | Zero-dep `node:sqlite`, Dockerized, security hardened |
| Native Android App | Built & verified | Includes Worker Profiles, swipe pager, raised `+ Log`, brand menu |
| Native iOS App | Source syntax-checked | Core Leads/Labour/Settings + Keychain; requires Xcode to archive |

---

## License

MIT License — see [LICENSE](LICENSE).
