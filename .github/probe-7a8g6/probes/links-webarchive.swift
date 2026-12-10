import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) { w.createWebArchiveData { _ in } }

@main struct Probe { static func main() {} }
