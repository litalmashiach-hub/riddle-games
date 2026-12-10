import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) { w.callAsyncJavaScript("1", arguments: [:], in: nil, in: .page) { _ in } }

@main struct Probe { static func main() {} }
