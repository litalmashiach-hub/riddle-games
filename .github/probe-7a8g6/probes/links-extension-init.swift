import Foundation
import UIKit
import WebKit
@available(iOS 18.4, *) @MainActor func probe() async throws { _ = try await WKWebExtension(resourceBaseURL: URL(fileURLWithPath: "/")) }

@main struct Probe { static func main() {} }
