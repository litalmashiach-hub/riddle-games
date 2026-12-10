import Foundation
import UIKit
import WebKit
@available(iOS 18.4, *) @MainActor func probe(_ c: WKWebExtensionController, _ t: any WKWebExtensionTab) { c.didMoveTab(t, from: 0) }

@main struct Probe { static func main() {} }
