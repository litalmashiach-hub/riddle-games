import Foundation
import UIKit
import WebKit
@MainActor func probe() { let c = WKPDFConfiguration(); c.__rect = .zero; print(c.__rect) }

@main struct Probe { static func main() {} }
