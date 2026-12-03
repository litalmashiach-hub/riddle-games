// TEST ONLY (copied from branch test/ios-accessibility-audit into test/qa-whole-branch-*), never for merging.
// Launches the built app sideways. For each screen that the audit director inside the app puts up (it names the
// screen in one accessibility label on an unpainted 44-point element, left quarter, mid height), it takes a picture, writes the
// accessibility tree that XCUITest sees, runs Apple's accessibility audit with every audit type, records every issue
// (the handler returns true, so none stops the run), and then taps that element: the director goes on.
import XCTest

final class A11yAudit: XCTestCase {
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
    // Which way the device is held: "left" (the default) or "right". The app supports both sideways ways.
    let side: UIDeviceOrientation = env["AUDIT_ORIENTATION"] == "right" ? .landscapeRight : .landscapeLeft
    XCUIDevice.shared.orientation = side
    let app = XCUIApplication(bundleIdentifier: bundle)
    app.launch()
    XCUIDevice.shared.orientation = side
    Thread.sleep(forTimeInterval: 2)
    log("orientation asked \(env["AUDIT_ORIENTATION"] ?? "left"), device reports \(XCUIDevice.shared.orientation.rawValue), window \(app.windows.firstMatch.frame)", dir)
    // The director's marker: one element whose label starts with "audit-" and names the screen that is up.
    let marker = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "audit-")).firstMatch
    log("start: \(marker.waitForExistence(timeout: 300)) \(marker.exists ? marker.label : "")", dir)
    func screenName(_ label: String) -> String {
      let first = label.split(separator: " ").first.map(String.init) ?? ""
      return first.hasPrefix("audit-") ? String(first.dropFirst(6)) : ""
    }
    // The test follows the marker and never assumes which screen is up: it audits whatever screen the marker names,
    // once each, and checks after the audit that the marker still names it.
    var seen = Set<String>()
    let deadline = Date().addingTimeInterval(2400)
    while Date() < deadline {
      let label = marker.exists ? marker.label : ""
      let name = screenName(label)
      if name == "done" { break }
      if name.isEmpty || name == "start" || name == "moving" || seen.contains(name) {
        Thread.sleep(forTimeInterval: 2)
        continue
      }
      seen.insert(name)
      log("screen \(name): \(label) at \(Date().timeIntervalSince1970)", dir)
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
      let after = marker.exists ? marker.label : ""
      log("audit \(name): \(n) issues in \(Int(Date().timeIntervalSince(t0))) s; marker after: \(screenName(after) == name ? "same screen" : "CHANGED to \(after)")", dir)
      // Say "go on": touch the marker's middle. If the director doesn't answer, try again; after that it goes on
      // by itself two minutes after it put the screen up.
      for attempt in 1...3 {
        let f = marker.exists ? marker.frame : CGRect(x: 217, y: 198, width: 44, height: 44)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: f.midX, dy: f.midY)).tap()
        Thread.sleep(forTimeInterval: 3)
        let now = marker.exists ? marker.label : ""
        if screenName(now) != name { log("moved on after touch \(attempt): \(now)", dir); break }
        if attempt == 3 { log("no answer to 3 touches on \(name)", dir) }
      }
    }
    log("end: seen \(seen.sorted().joined(separator: ",")); marker \(marker.exists ? marker.label : "gone")", dir)
    app.terminate()
  }

  // TEST ONLY (test/qa-whole-branch-7b209dd): level 9's label taps as the labels relight (#185), with a real finger.
  // The director (relight mode) plays a move, holds the page's frames while a label is still off, and names a point
  // on its marker: "relight-tap seq=<n> nx=<x / page width> ny=<y / page height> who=<name>". This test touches that
  // point of the web view, once per seq, with a picture just before and 1.5 s after; "relight-done" ends it.
  func testRelightTaps() throws {
    let env = ProcessInfo.processInfo.environment
    let dir = env["AUDIT_OUT"] ?? "/tmp/relight"
    let bundle = env["AUDIT_BUNDLE_ID"] ?? "com.example.riddlegames"
    try? FileManager.default.createDirectory(atPath: dir + "/shots", withIntermediateDirectories: true)
    continueAfterFailure = true
    executionTimeAllowance = 3600
    let side: UIDeviceOrientation = env["AUDIT_ORIENTATION"] == "right" ? .landscapeRight : .landscapeLeft
    XCUIDevice.shared.orientation = side
    let app = XCUIApplication(bundleIdentifier: bundle)
    app.launch()
    XCUIDevice.shared.orientation = side
    let marker = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "relight-")).firstMatch
    log("start: \(marker.waitForExistence(timeout: 600)) \(marker.exists ? marker.label : "")", dir, "relight-log.txt")
    let web = app.webViews.firstMatch
    log("web view \(web.exists ? "\(web.frame)" : "none"), window \(app.windows.firstMatch.frame)", dir, "relight-log.txt")
    var last = 0
    let deadline = Date().addingTimeInterval(3000)
    while Date() < deadline {
      let label = marker.exists ? marker.label : ""
      if label == "relight-done" { break }
      let parts = Dictionary(uniqueKeysWithValues: label.split(separator: " ").compactMap { p -> (String, String)? in
        let kv = p.split(separator: "=", maxSplits: 1)
        return kv.count == 2 ? (String(kv[0]), String(kv[1])) : nil
      })
      if label.hasPrefix("relight-tap"), let seq = Int(parts["seq"] ?? ""), seq > last,
         let nx = Double(parts["nx"] ?? ""), let ny = Double(parts["ny"] ?? "") {
        last = seq
        let t0 = Date()
        let before = XCUIScreen.main.screenshot()
        let target = (web.exists ? web : app as XCUIElement).coordinate(withNormalizedOffset: CGVector(dx: nx, dy: ny))
        target.tap()
        let tapped = Date()
        Thread.sleep(forTimeInterval: 1.5)
        let after = XCUIScreen.main.screenshot()
        try? before.pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/shots/relight-\(String(format: "%02d", seq))-a-before.png"))
        try? after.pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/shots/relight-\(String(format: "%02d", seq))-b-after.png"))
        log("seq \(seq): \(label); touched at \(target.screenPoint) after \(String(format: "%.2f", tapped.timeIntervalSince(t0))) s", dir, "relight-log.txt")
        continue
      }
      Thread.sleep(forTimeInterval: 0.25)
    }
    log("end: last seq \(last); marker \(marker.exists ? marker.label : "gone")", dir, "relight-log.txt")
    app.terminate()
  }
}
