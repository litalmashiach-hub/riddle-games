import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) { w.__createPDF(with: nil) { _, _ in } }

@main struct Probe { static func main() {} }
