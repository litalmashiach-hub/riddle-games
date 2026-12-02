// TEST ONLY (branch test/ios-accessibility-audit), never for merging.
// Launches the built app sideways. For each screen that the audit director inside the app puts up (it names the
// screen in one accessibility label on an 8-point element in the top-left corner), it takes a picture, writes the
// accessibility tree that XCUITest sees, runs Apple's accessibility audit with every audit type, records every issue
// (the handler returns true, so none stops the run), and then taps that element: the director goes on.
import XCTest

final class A11yAudit: XCTestCase {
  let screens = ["map", "about", "rules-01", "level-01", "level-07", "level-13", "level-17", "level-23", "level-26", "level-30"]

  func log(_ s: String, _ dir: String, _ file: String = "test-log.txt") {
    let line = "\(s)\n"
    print("AUDITLOG " + line, terminator: "")
    let path = dir + "/" + file
    if let h = FileHandle(forWritingAtPath: path) { h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); h.closeFile() }
    else { try? line.write(toFile: path, atomically: true, encoding: .utf8) }
  }

  func typeName(_ t: XCUIAccessibilityAuditType) -> String {
    let names: [(XCUIAccessibilityAuditType, String)] = [
      (.contrast, "contrast"), (.elementDetection, "elementDetection"), (.hitRegion, "hitRegion"),
      (.sufficientElementDescription, "sufficientElementDescription"), (.dynamicType, "dynamicType"),
      (.textClipped, "textClipped"), (.trait, "trait"),
    ]
    let found = names.filter { t.contains($0.0) }.map { $0.1 }
    return found.isEmpty ? "raw\(t.rawValue)" : found.joined(separator: "+")
  }

  func clean(_ s: String) -> String { s.replacingOccurrences(of: "\t", with: " ").replacingOccurrences(of: "\n", with: " / ") }

  func testAudit() throws {
    let env = ProcessInfo.processInfo.environment
    let dir = env["AUDIT_OUT"] ?? "/tmp/audit"
    let bundle = env["AUDIT_BUNDLE_ID"] ?? "com.example.riddlegames"
    try? FileManager.default.createDirectory(atPath: dir + "/shots", withIntermediateDirectories: true)
    try? FileManager.default.createDirectory(atPath: dir + "/trees", withIntermediateDirectories: true)
    continueAfterFailure = true
    executionTimeAllowance = 9000
    XCUIDevice.shared.orientation = .landscapeLeft
    let app = XCUIApplication(bundleIdentifier: bundle)
    app.launch()
    XCUIDevice.shared.orientation = .landscapeLeft
    let start = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "audit-start")).firstMatch
    log("start: \(start.waitForExistence(timeout: 300)) \(start.exists ? start.label : "")", dir)
    for name in screens {
      let m = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "audit-\(name) ")).firstMatch
      let ok = m.waitForExistence(timeout: 300)
      log("screen \(name): \(ok) \(ok ? m.label : "") at \(Date().timeIntervalSince1970)", dir)
      Thread.sleep(forTimeInterval: 2)
      let shot = XCUIScreen.main.screenshot()
      try? shot.pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/shots/\(name).png"))
      try? app.debugDescription.write(toFile: "\(dir)/trees/\(name).txt", atomically: true, encoding: .utf8)
      var n = 0
      let t0 = Date()
      do {
        try app.performAccessibilityAudit(for: .all) { issue in
          n += 1
          // One snapshot of the element, not one query per property: each query waits for the app to idle,
          // which a 3D scene makes slow.
          var label = "", ident = "", type = "", frame = ""
          if let snap = try? issue.element?.snapshot() {
            label = snap.label; ident = snap.identifier; type = "\(snap.elementType.rawValue)"
            let f = snap.frame
            frame = "\(Int(f.minX)),\(Int(f.minY)),\(Int(f.width))x\(Int(f.height))"
          }
          self.log([name, self.typeName(issue.auditType), self.clean(issue.compactDescription), self.clean(issue.detailedDescription),
                    self.clean(label), self.clean(ident), type, frame].joined(separator: "\t"), dir, "issues.tsv")
          return true
        }
      } catch {
        log("audit error on \(name): \(error)", dir)
      }
      log("audit \(name): \(n) issues in \(Int(Date().timeIntervalSince(t0))) s", dir)
      // The marker is too small for XCUITest to call it hittable: tap its place on the screen.
      app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 3, dy: 3)).tap()
    }
    let done = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "audit-done")).firstMatch
    log("done: \(done.waitForExistence(timeout: 120))", dir)
    app.terminate()
  }
}
