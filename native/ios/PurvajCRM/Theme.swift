import SwiftUI

enum PurvajTheme {
    static let charcoal = Color(hex: "#1E242B")
    static let bronze = Color(hex: "#9E6327")
    static let bronzeLight = Color(hex: "#C68B42")
    static let bg = Color(hex: "#F6F3EE")
    static let linen = Color(hex: "#EFEAE2")
    static let whatsapp = Color(hex: "#1FAD53")
    static let danger = Color(hex: "#B42318")
    static let dangerBg = Color(hex: "#FEF3F2")
    static let ok = Color(hex: "#067647")
    static let okBg = Color(hex: "#ECFDF3")

    static func statusColors(_ status: String) -> (bg: Color, fg: Color) {
        switch status {
        case "new": return (Color(hex: "#FEF3C7"), Color(hex: "#92400E"))
        case "contacted": return (Color(hex: "#E0F2FE"), Color(hex: "#075985"))
        case "site_visit": return (Color(hex: "#EDE9FE"), Color(hex: "#5B21B6"))
        case "quoted": return (Color(hex: "#FFEDD5"), Color(hex: "#9A3412"))
        case "won": return (okBg, ok)
        default: return (Color(hex: "#F2F4F7"), Color(hex: "#475467"))
        }
    }
}

extension Color {
    init(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&int)
        let r = Double((int >> 16) & 0xFF) / 255
        let g = Double((int >> 8) & 0xFF) / 255
        let b = Double(int & 0xFF) / 255
        self.init(.sRGB, red: r, green: g, blue: b, opacity: 1)
    }
}
