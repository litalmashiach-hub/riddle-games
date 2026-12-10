import Foundation
import UIKit
import WebKit
@available(iOS 17.0, *) @MainActor func probe() { print(WKWebsiteDataStore.default().proxyConfigurations) }

@main struct Probe { static func main() {} }
