import Foundation
import UIKit
import WebKit
@MainActor func probe(_ w: WKWebView) async throws { _ = try await w.callAsyncJavaScript("1", contentWorld: .page) }

@main struct Probe { static func main() {} }
