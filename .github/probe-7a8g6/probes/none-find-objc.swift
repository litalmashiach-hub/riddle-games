import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) { w.__find("x", with: nil) { _ in } }

@main struct Probe { static func main() {} }
