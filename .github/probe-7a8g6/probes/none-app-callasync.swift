import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) { w.__callAsyncJavaScript("1", arguments: [:], inFrame: nil, in: .page) { _, _ in } }

@main struct Probe { static func main() {} }
