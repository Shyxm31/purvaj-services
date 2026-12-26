import Foundation

struct UserProfile: Codable, Identifiable {
    let id: String
    let full_name: String
    let email: String
    let role: String
}

struct WorkspaceInfo: Codable {
    let id: String
    let name: String
}

struct AuthResponse: Codable {
    let ok: Bool
    let token: String
    let user: UserProfile
    let workspace: WorkspaceInfo
}

struct MeResponse: Codable {
    let user: UserProfile
    let workspace: WorkspaceInfo
}

struct AuthStatusResponse: Codable {
    let initialized: Bool
    let signup_enabled: Bool?
}

struct SiteItem: Codable, Identifiable {
    let id: String
    let name: String
    let domain: String?
    let site_key: String
    let accent_color: String?
    let is_active: Bool
    let lead_count: Int?
    let new_count: Int?
}

struct SitesResponse: Codable {
    let sites: [SiteItem]
}

struct SingleSiteResponse: Codable {
    let site: SiteItem
}

enum JSONValue: Codable {
    case string(String)
    case number(Double)
    case bool(Bool)

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let s = try? c.decode(String.self) { self = .string(s) }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let d = try? c.decode(Double.self) { self = .number(d) }
        else { self = .string("") }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let s): try c.encode(s)
        case .number(let d): try c.encode(d)
        case .bool(let b): try c.encode(b)
        }
    }

    var displayString: String {
        switch self {
        case .string(let s): return s
        case .number(let d): return d.truncatingRemainder(dividingBy: 1) == 0 ? String(Int(d)) : String(d)
        case .bool(let b): return b ? "Yes" : "No"
        }
    }
}

struct LeadItem: Codable, Identifiable {
    let id: String
    let site_id: String
    let site_name: String?
    let site_accent: String?
    let reference_id: String
    let full_name: String
    let phone: String
    let email: String?
    let city_area: String?
    let service_needed: String?
    let preferred_date: String?
    let estimated_range: String?
    let quoted_amount: Double?
    let message: String?
    let custom_fields: [String: JSONValue]?
    let status: String
    let priority: String
    let follow_up_date: String?
    let created_at: String
}

struct LeadsResponse: Codable {
    let leads: [LeadItem]
}

struct LeadNote: Codable, Identifiable {
    let id: String
    let author_name: String
    let body: String
    let created_at: String
}

struct LeadDetailResponse: Codable {
    let lead: LeadItem
    let notes: [LeadNote]
}

struct SingleLeadResponse: Codable {
    let lead: LeadItem
}

struct CrmStats: Codable {
    let total: Int
    let new_count: Int
    let site_visit_count: Int
    let today_count: Int

    static let empty = CrmStats(total: 0, new_count: 0, site_visit_count: 0, today_count: 0)
}

struct ApiErrorBody: Codable {
    let error: String?
}

let leadStatuses = ["new", "contacted", "site_visit", "quoted", "won", "lost"]
let leadPriorities = ["low", "normal", "high"]

func statusLabel(_ status: String) -> String {
    switch status {
    case "new": return "New"
    case "contacted": return "Contacted"
    case "site_visit": return "Site Visit"
    case "quoted": return "Quoted"
    case "won": return "Won"
    case "lost": return "Lost"
    default: return status.capitalized
    }
}

func formatWhatsAppPhone(_ phone: String) -> String {
    let digits = phone.filter(\.isNumber)
    return digits.count == 10 ? "91\(digits)" : digits
}

struct WorkerItem: Codable, Identifiable {
    let id: String
    let full_name: String
    let phone: String?
    let role: String
    let default_daily_wage: Double
    let is_active: Bool
}

struct WorkersResponse: Codable {
    let workers: [WorkerItem]
}

struct LabourLogItem: Codable, Identifiable {
    let id: String
    let worker_id: String?
    let worker_name: String
    let role: String
    let work_site: String
    let work_date: String
    let shift: String
    let attendance: String
    let daily_wage: Double
    let overtime_pay: Double
    let advance_paid: Double
    let wage_payable: Double
    let balance_due: Double
    let payment_status: String
    let notes: String?
}

struct LabourSummary: Codable {
    let total_entries: Int
    let day_count: Int
    let night_count: Int
    let total_payable: Double
    let total_advance: Double
    let balance_due: Double

    static let empty = LabourSummary(total_entries: 0, day_count: 0, night_count: 0, total_payable: 0, total_advance: 0, balance_due: 0)
}

struct LabourLogsResponse: Codable {
    let logs: [LabourLogItem]
    let summary: LabourSummary
}

let workerRoles = ["Painter", "Polisher", "Texture Artist", "Helper", "Waterproofing", "Supervisor", "Other"]
let labourShifts = ["day", "night", "both"]
let labourAttendance = ["present", "half_day", "absent"]
let labourPayStatuses = ["unpaid", "partial", "paid"]

func shiftLabel(_ shift: String) -> String {
    switch shift {
    case "day": return "Day Shift"
    case "night": return "Night Shift"
    case "both": return "Day + Night"
    default: return shift.capitalized
    }
}

func attendanceLabel(_ att: String) -> String {
    switch att {
    case "present": return "Full Day"
    case "half_day": return "Half Day"
    case "absent": return "Absent"
    default: return att.capitalized
    }
}
