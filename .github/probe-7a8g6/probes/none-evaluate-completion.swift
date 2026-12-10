import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) { w.evaluateJavaScript("1") { _, _ in } }

@main struct Probe { static func main() {} }
