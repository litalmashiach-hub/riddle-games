import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) async throws { _ = try await w.evaluateJavaScript("1") }

@main struct Probe { static func main() {} }
