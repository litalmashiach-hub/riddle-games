import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) { w.createPDF { _ in } }

@main struct Probe { static func main() {} }
