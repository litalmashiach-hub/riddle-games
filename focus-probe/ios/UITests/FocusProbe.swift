// TEST ONLY (throwaway branch test/voiceover-focus-BpMqj), never for merging.
// Launches the built app sideways and plays, with real taps, the two moments a VoiceOver player loses their place
// in the website build: closing a hint, and Back to levels. After each tap it reads the page's focus probe (an
// unpainted element whose label says where the web page's focus is and which element last took it), and the
// elements that XCUITest's own accessibility snapshot marks as focused, and takes a picture.
import XCTest

final class FocusProbe: XCTestCase {
  var dir = "/tmp/focus"
  var pass = "pass"

  func log(_ s: String, _ file: String = "test-log.txt") {
    let line = "\(s)\n"
    print("PROBELOG " + line, terminator: "")
    let path = dir + "/" + file
    if let h = FileHandle(forWritingAtPath: path) { h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); h.closeFile() }
    else { try? line.write(toFile: path, atomically: true, encoding: .utf8) }
  }

  func clean(_ s: String) -> String { s.replacingOccurrences(of: "\t", with: " ").replacingOccurrences(of: "\n", with: " / ") }

  /**
   * Every element XCUITest's snapshot marks as focused, by label: any attribute whose name holds "focus" and is true.
   * Read from the snapshot's dictionary, so it builds whether or not this SDK offers hasFocus on iOS.
   */
  func axFocused(_ app: XCUIApplication) -> String {
    guard let snap = try? app.snapshot() else { return "snapshot-failed" }
    var out: [String] = []
    var keys = Set<String>()
    func walk(_ d: [XCUIElement.AttributeName: Any]) {
      var label = ""
      var focused = false
      for (k, v) in d {
        let name = k.rawValue
        if name == "label", let s = v as? String { label = s }
        if name.lowercased().contains("focus") {
          keys.insert(name)
          if let b = v as? Bool, b { focused = true }
          if let n = v as? NSNumber, n.boolValue { focused = true }
        }
      }
      if focused { out.append(label.isEmpty ? "(no label)" : label) }
      for (_, v) in d {
        if let list = v as? [[XCUIElement.AttributeName: Any]] { list.forEach(walk) }
      }
    }
    walk(snap.dictionaryRepresentation)
    let found = out.isEmpty ? "none" : out.joined(separator: " | ")
    return "\(found) [keys: \(keys.sorted().joined(separator: ","))]"
  }

  func element(_ app: XCUIApplication, _ label: String, prefix: Bool = false) -> XCUIElement {
    let p = prefix ? NSPredicate(format: "label BEGINSWITH %@", label) : NSPredicate(format: "label == %@", label)
    let b = app.buttons.matching(p).firstMatch
    if b.exists { return b }
    return app.descendants(matching: .any).matching(p).firstMatch
  }

  func testFocus() throws {
    let env = ProcessInfo.processInfo.environment
    dir = env["PROBE_OUT"] ?? "/tmp/focus"
    pass = env["PROBE_PASS"] ?? "pass"
    let bundle = env["PROBE_BUNDLE_ID"] ?? "com.example.riddlegames"
    try? FileManager.default.createDirectory(atPath: dir + "/shots", withIntermediateDirectories: true)
    continueAfterFailure = true
    executionTimeAllowance = 3000
    XCUIDevice.shared.orientation = .landscapeLeft
    let app = XCUIApplication(bundleIdentifier: bundle)
    app.launch()
    XCUIDevice.shared.orientation = .landscapeLeft
    let probe = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "probe ")).firstMatch
    log("probe found: \(probe.waitForExistence(timeout: 240))")

    func step(_ name: String, shot: Bool = false) {
      Thread.sleep(forTimeInterval: 2.5)
      let p = probe.exists ? probe.label : "probe-missing"
      let ax = axFocused(app)
      log([pass, name, clean(p), clean(ax)].joined(separator: "\t"), "results.tsv")
      log("\(name): \(p) | ax focus: \(ax)")
      if shot { try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/shots/\(pass)-\(name).png")) }
    }
    func tap(_ label: String, prefix: Bool = false, wait: Double = 60) -> Bool {
      let e = element(app, label, prefix: prefix)
      guard e.waitForExistence(timeout: wait) else { log("not found: \(label)"); return false }
      var tries = 0
      while !e.isHittable && tries < 10 { Thread.sleep(forTimeInterval: 1); tries += 1 }
      if !e.isHittable { log("not hittable: \(label) \(e.frame)") }
      e.tap()
      log("tapped \(label) at \(e.frame)")
      return true
    }

    // The map, on level 2 (the level the player is up to).
    let two = element(app, "Level 2:", prefix: true)
    log("map: \(two.waitForExistence(timeout: 120))")
    step("map-start", shot: true)

    // Level 2: rules card, Let's go!, then Hint and its Close, twice.
    _ = tap("Level 2:", prefix: true)
    _ = element(app, "Let's go!").waitForExistence(timeout: 240)
    step("rules-card")
    _ = tap("Let's go!")
    step("after-lets-go")
    Thread.sleep(forTimeInterval: 2)
    _ = tap("Hint")
    step("hint-up", shot: true)
    _ = tap("Close")
    step("after-close", shot: true)
    _ = tap("Hint")
    step("hint-up-2")
    _ = tap("Close")
    step("after-close-2", shot: true)

    // Back to levels, from level 2.
    _ = tap("Back to levels")
    step("after-back", shot: true)

    // Level 1, which is not the level the map opens on: open it, start it, and go back.
    let one = element(app, "Level 1:", prefix: true)
    if one.waitForExistence(timeout: 30) {
      var swipes = 0
      while !one.isHittable && swipes < 6 { app.swipeRight(); swipes += 1; Thread.sleep(forTimeInterval: 1) }
      log("level 1 card hittable: \(one.isHittable) after \(swipes) swipes")
    }
    _ = tap("Level 1:", prefix: true)
    _ = element(app, "Let's go!").waitForExistence(timeout: 240)
    _ = tap("Let's go!")
    Thread.sleep(forTimeInterval: 2)
    let skip = element(app, "Skip the guide")
    if skip.waitForExistence(timeout: 5) { skip.tap(); log("skipped the guide") }
    step("level1-playing")
    _ = tap("Back to levels")
    step("after-back-level1", shot: true)

    // About and settings, and back.
    _ = tap("About and settings")
    step("about")
    _ = tap("Back to levels")
    step("after-back-about", shot: true)
    log("end")
    app.terminate()
  }
}
