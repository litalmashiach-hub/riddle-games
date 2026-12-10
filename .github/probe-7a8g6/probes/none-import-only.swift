import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) { w.reload() }

@main struct Probe { static func main() {} }
