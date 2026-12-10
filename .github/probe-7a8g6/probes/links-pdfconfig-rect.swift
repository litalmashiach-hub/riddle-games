import Foundation
import UIKit
import WebKit
@MainActor func probe() { let c = WKPDFConfiguration(); c.rect = CGRect(x: 0, y: 0, width: 1, height: 1); print(c.rect as Any) }

@main struct Probe { static func main() {} }
