import Foundation
import UIKit
import WebKit
import SwiftUI
@available(iOS 26.0, *) @MainActor func probe() -> some View { WebView(url: URL(string: "https://example.com")) }

@main struct Probe { static func main() {} }
