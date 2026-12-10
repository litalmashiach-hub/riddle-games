import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) { w.evaluateJavaScript("1", in: nil, in: .page) { _ in } }

@main struct Probe { static func main() {} }
