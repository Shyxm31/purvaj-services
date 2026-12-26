package com.purvajservices.crm

data class UserProfile(
    val id: String,
    val fullName: String,
    val email: String,
    val role: String
)

data class AuthResult(
    val token: String,
    val user: UserProfile,
    val workspaceName: String
)

data class SiteItem(
    val id: String,
    val name: String,
    val domain: String,
    val siteKey: String,
    val accentColor: String,
    val isActive: Boolean,
    val leadCount: Int,
    val newCount: Int
)

data class LeadItem(
    val id: String,
    val siteId: String,
    val siteName: String,
    val siteAccent: String,
    val referenceId: String,
    val fullName: String,
    val phone: String,
    val email: String,
    val cityArea: String,
    val serviceNeeded: String,
    val preferredDate: String,
    val estimatedRange: String,
    val quotedAmount: Double?,
    val message: String,
    val customFields: Map<String, String>,
    val status: String,
    val priority: String,
    val followUpDate: String,
    val createdAt: String
)

data class LeadNote(
    val id: String,
    val authorName: String,
    val body: String,
    val createdAt: String
)

data class LeadDetailResult(
    val lead: LeadItem,
    val notes: List<LeadNote>
)

data class CrmStats(
    val total: Int = 0,
    val newCount: Int = 0,
    val siteVisitCount: Int = 0,
    val todayCount: Int = 0
)

val LEAD_STATUSES = listOf("new", "contacted", "site_visit", "quoted", "won", "lost")
val LEAD_PRIORITIES = listOf("low", "normal", "high")

fun statusLabel(status: String): String = when (status) {
    "new" -> "New"
    "contacted" -> "Contacted"
    "site_visit" -> "Site Visit"
    "quoted" -> "Quoted"
    "won" -> "Won"
    "lost" -> "Lost"
    else -> status.replaceFirstChar { it.uppercase() }
}

data class WorkerItem(
    val id: String,
    val fullName: String,
    val phone: String,
    val role: String,
    val defaultShift: String = "day",
    val defaultDailyWage: Double,
    val photoData: String = "",
    val isActive: Boolean
)

data class LabourLogItem(
    val id: String,
    val workerId: String,
    val workerName: String,
    val role: String,
    val workSite: String,
    val workDate: String,
    val shift: String,
    val attendance: String,
    val dailyWage: Double,
    val overtimePay: Double,
    val advancePaid: Double,
    val wagePayable: Double,
    val balanceDue: Double,
    val paymentStatus: String,
    val notes: String
)

data class LabourSummary(
    val totalEntries: Int = 0,
    val dayCount: Int = 0,
    val nightCount: Int = 0,
    val totalPayable: Double = 0.0,
    val totalAdvance: Double = 0.0,
    val balanceDue: Double = 0.0
)

data class LabourLogsResult(
    val logs: List<LabourLogItem>,
    val summary: LabourSummary
)

val WORKER_ROLES = listOf("Painter", "Polisher", "Texture Artist", "Helper", "Waterproofing", "Supervisor", "Other")
val LABOUR_SHIFTS = listOf("day", "night", "both")
val LABOUR_ATTENDANCE = listOf("present", "half_day", "absent")
val LABOUR_PAY_STATUSES = listOf("unpaid", "partial", "paid")

fun shiftLabel(shift: String): String = when (shift) {
    "day" -> "Day Shift"
    "night" -> "Night Shift"
    "both" -> "Day + Night"
    else -> shift
}

fun attendanceLabel(att: String): String = when (att) {
    "present" -> "Full Day"
    "half_day" -> "Half Day"
    "absent" -> "Absent"
    else -> att
}
