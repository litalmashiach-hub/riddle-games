import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) async throws { _ = try await w.find("x") }

@main struct Probe { static func main() {} }
