// TEST ONLY (branch test/qa-ipad-*), never for merging.
// A reviewer's path through the app, by real taps on the simulator's screen, after launch/review-notes.md, Part 1:
// the level map; level 1's rules card and "Let's go!"; the first-play guide's ring ("Tap the wolf", "Tap the boat");
// the controls along the bottom and at the top; Hint before each move and level 1 won by taps on the animals and the
// Row button; the win card and "Next level"; level 1 played again and lost on purpose ("Oh no!", Undo, Restart); the
// cog's About & settings with its four pages; Reset progress with its confirm step; and the iPad held upright and
// the other way sideways. The in-app director (mode "review") drives nothing: it keeps one unseen, untouchable
// element whose label says where level 1's animals and the guide's ring are drawn (CSS pixels), and what the page
// shows. Every step is written to review/test-log.txt with a picture; nothing stops the run but the end.
import XCTest

final class ReviewPath: XCTestCase {
  var dir = "/tmp/review"
  var app: XCUIApplication!
  var shotN = 0

  func log(_ s: String, _ file: String = "test-log.txt") {
    let line = "\(String(format: "%.1f", Date().timeIntervalSince1970)) \(s)\n"
    print("REVIEWLOG " + line, terminator: "")
    let path = dir + "/" + file
    if let h = FileHandle(forWritingAtPath: path) { h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); h.closeFile() }
    else { try? line.write(toFile: path, atomically: true, encoding: .utf8) }
  }

  func shot(_ name: String) {
    shotN += 1
    let file = String(format: "%02d-%@", shotN, name)
    let s = XCUIScreen.main.screenshot()
    try? s.pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/shots/\(file).png"))
    log("SHOT \(file)")
  }

  /// Everything on screen that XCUITest sees, flat: type, label, frame. One snapshot, not one query per element.
  func flat() -> [(type: XCUIElement.ElementType, label: String, frame: CGRect)] {
    var out: [(type: XCUIElement.ElementType, label: String, frame: CGRect)] = []
    func walk(_ e: XCUIElementSnapshot) {
      out.append((type: e.elementType, label: e.label, frame: e.frame))
      for c in e.children { walk(c) }
    }
    if let root = try? app.snapshot() { walk(root) }
    return out
  }

  func f(_ r: CGRect) -> String { "\(Int(r.minX)),\(Int(r.minY)) \(Int(r.width))x\(Int(r.height))" }

  /// The words and buttons on screen, written to a file named after the step, and the buttons to the log.
  func record(_ name: String) {
    let all = flat()
    var lines: [String] = []
    for e in all where !e.label.isEmpty && !e.label.hasPrefix("qa-probe") {
      lines.append("\(e.type.rawValue)\t\(e.label.replacingOccurrences(of: "\n", with: " / "))\t\(f(e.frame))")
    }
    try? lines.joined(separator: "\n").write(toFile: "\(dir)/trees/\(name).txt", atomically: true, encoding: .utf8)
    let buttons = all.filter { $0.type == .button && !$0.label.isEmpty }.map { "\($0.label) [\(f($0.frame))]" }
    log("BUTTONS \(name): \(buttons.joined(separator: " | "))")
  }

  // ---- the director's probe ------------------------------------------------------------------------------------
  var probeEl: XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "qa-probe")).firstMatch }

  func probe() -> [String: String] {
    var out: [String: String] = [:]
    let e = probeEl
    guard e.exists else { return out }
    for part in e.label.split(separator: " ") {
      let kv = part.split(separator: "=", maxSplits: 1).map(String.init)
      if kv.count == 2 { out[kv[0]] = kv[1] }
    }
    return out
  }

  @discardableResult
  func waitProbe(_ what: String, _ timeout: TimeInterval, _ test: ([String: String]) -> Bool) -> [String: String] {
    let end = Date().addingTimeInterval(timeout)
    var p = probe()
    while Date() < end {
      if test(p) { return p }
      Thread.sleep(forTimeInterval: 0.5)
      p = probe()
    }
    log("WAIT TIMED OUT (\(Int(timeout)) s): \(what); probe: \(probeEl.exists ? probeEl.label : "none")")
    return p
  }

  /// A page point (CSS pixels) as a point on the screen: the probe stands at the page's (0, 0).
  func tapPage(_ xy: String, _ what: String) -> Bool {
    let n = xy.split(separator: ",").compactMap { Double($0) }
    guard n.count == 2 else { log("NO POINT for \(what): \(xy)"); return false }
    let p = probe()
    let view = (p["view"] ?? "").split(separator: "x").compactMap { Double($0) }
    let win = app.windows.firstMatch.frame
    let origin = probeEl.exists ? probeEl.frame.origin : win.origin
    let scale = view.count == 2 && view[0] > 0 ? win.width / CGFloat(view[0]) : 1
    let x = origin.x + CGFloat(n[0]) * scale, y = origin.y + CGFloat(n[1]) * scale
    log("TAP \(what) at page \(xy) = screen \(Int(x)),\(Int(y)) (scale \(scale), probe origin \(Int(origin.x)),\(Int(origin.y)))")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: x, dy: y)).tap()
    return true
  }

  /// A real tap on the button whose label is `label` (or begins with it), as a finger would.
  @discardableResult
  func tapButton(_ label: String, prefix: Bool = false, timeout: TimeInterval = 20) -> Bool {
    let pred = prefix ? NSPredicate(format: "label BEGINSWITH %@", label) : NSPredicate(format: "label == %@", label)
    let q = app.buttons.matching(pred)
    let end = Date().addingTimeInterval(timeout)
    while Date() < end {
      for b in q.allElementsBoundByIndex where b.exists && b.isHittable {
        log("TAP button \"\(b.label)\" [\(f(b.frame))]")
        b.tap()
        return true
      }
      Thread.sleep(forTimeInterval: 0.5)
    }
    // Some web buttons are exposed as other kinds; try any element with that label.
    let any = app.descendants(matching: .any).matching(pred).firstMatch
    if any.exists {
      log("TAP element \"\(any.label)\" (type \(any.elementType.rawValue)) [\(f(any.frame))] (not found as a hittable button)")
      app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: any.frame.midX, dy: any.frame.midY)).tap()
      return true
    }
    log("NOT FOUND: a button \"\(label)\"\(prefix ? "…" : "") within \(Int(timeout)) s")
    return false
  }

  func exists(_ label: String, prefix: Bool = false, timeout: TimeInterval = 15) -> Bool {
    let pred = prefix ? NSPredicate(format: "label BEGINSWITH %@", label) : NSPredicate(format: "label == %@", label)
    return app.descendants(matching: .any).matching(pred).firstMatch.waitForExistence(timeout: timeout)
  }

  func check(_ ok: Bool, _ what: String) { log("\(ok ? "OK" : "MISMATCH"): \(what)") }

  func int(_ p: [String: String], _ k: String) -> Int { Int(p[k] ?? "") ?? -1 }

  /// One crossing of level 1: Hint first (as the note suggests), then the passenger the hint's move takes, then Row.
  func crossing(_ k: Int) -> Bool {
    let p = waitProbe("level 1 ready for move \(k)", 60) { $0["status"] == "playing" && $0["busy"] == "0" && $0["next"] != nil }
    let before = int(p, "moves")
    let next = p["next"] ?? "none"
    if next == "none" { log("no next move in the plan at move \(before)"); return false }
    tapButton("Hint")
    Thread.sleep(forTimeInterval: 2)
    if k <= 2 { shot("level1-hint-move-\(before + 1)"); record("level1-hint-move-\(before + 1)") }
    if next != "alone" {
      let want = next == "wolf" ? "with_wolf" : "with_sheep"
      var picked = false
      for attempt in 1...2 {
        let q = probe()
        guard let at = q[next], at != "none" else { log("no point for \(next): \(probeEl.exists ? probeEl.label : "no probe")"); break }
        _ = tapPage(at, "the \(next) (attempt \(attempt))")
        let r = waitProbe("the Row button to say \(want)", 6) { ($0["row"] ?? "").contains(want) }
        if (r["row"] ?? "").contains(want) { picked = true; break }
        log("FAULT? the tap on the \(next) left the Row button as \(r["row"] ?? "?")")
        shot("level1-tap-\(next)-not-taken-\(attempt)")
      }
      if !picked { return false }
    }
    tapButton("Row ", prefix: true)
    let a = waitProbe("move \(before + 1) to be made", 20) { self.int($0, "moves") >= before + 1 }
    let ok = int(a, "moves") >= before + 1
    log("move \(before + 1) (\(next)): \(ok ? "made" : "NOT MADE")")
    return ok
  }

  func testReview() throws {
    let env = ProcessInfo.processInfo.environment
    dir = env["REVIEW_OUT"] ?? "/tmp/review"
    let bundle = env["REVIEW_BUNDLE_ID"] ?? "com.example.riddlegames"
    try? FileManager.default.createDirectory(atPath: dir + "/shots", withIntermediateDirectories: true)
    try? FileManager.default.createDirectory(atPath: dir + "/trees", withIntermediateDirectories: true)
    continueAfterFailure = true
    executionTimeAllowance = 5400
    XCUIDevice.shared.orientation = .landscapeLeft
    app = XCUIApplication(bundleIdentifier: bundle)
    let t0 = Date()
    app.launch()
    XCUIDevice.shared.orientation = .landscapeLeft

    // 1. The app opens on the level map.
    let card1 = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Level 1:")).firstMatch
    check(card1.waitForExistence(timeout: 300), "the level map came up (\(Int(Date().timeIntervalSince(t0))) s after launch)")
    Thread.sleep(forTimeInterval: 3)
    log("window \(f(app.windows.firstMatch.frame)), device orientation \(XCUIDevice.shared.orientation.rawValue), probe \(probeEl.exists ? probeEl.label : "none")")
    shot("map")
    record("map")

    // 2. Tap level 1, read its rules card, tap "Let's go!".
    log("TAP button \"\(card1.label)\"")
    card1.tap()
    check(exists("Let's go!", timeout: 120), "level 1's rules card with \"Let's go!\"")
    Thread.sleep(forTimeInterval: 2)
    shot("level1-rules")
    record("level1-rules")
    tapButton("Let's go!")

    // 3. The first-play guide: a ring and "Tap the wolf", then "Tap the boat"; Skip closes it.
    var p = waitProbe("the guide's ring", 30) { ($0["guide"] ?? "").contains("wolf") && $0["ring"] != nil }
    check((p["guide"] ?? "").contains("Tap_the_wolf"), "the guide says \"Tap the wolf\" (probe: \(p["guide"] ?? "none"))")
    check(exists("Skip the guide", timeout: 2), "the guide has a Skip button")
    Thread.sleep(forTimeInterval: 1.5)
    shot("level1-guide-wolf")
    record("level1-playing")

    // 4. The controls: on iPad undo, redo, restart and Hint in one row along the bottom; house top left; HD/SD,
    //    sound and (i) top right.
    let all = flat()
    let win = app.windows.firstMatch.frame
    func frameOf(_ label: String) -> CGRect? {
      all.filter { ($0.type == .button || $0.type == .toggle || $0.type == .switch) && $0.label == label && $0.frame.width > 0 && $0.frame.minX >= win.minX && $0.frame.maxX <= win.maxX + 1 }.map { $0.frame }.first
    }
    let bottom = ["Undo", "Redo", "Restart", "Hint"].map { ($0, frameOf($0)) }
    log("bottom controls: \(bottom.map { "\($0.0) \($0.1.map(f) ?? "missing")" }.joined(separator: "; "))")
    let fs = bottom.compactMap { $0.1 }
    if fs.count == 4 {
      let ys = fs.map { $0.midY }
      check(ys.max()! - ys.min()! < 6, "undo, redo, restart and Hint sit in one row (mid heights \(ys.map { Int($0) }))")
      check(fs.map { $0.maxY }.min()! > win.height * 0.75, "that row is along the bottom (window height \(Int(win.height)))")
      check(fs[0].minX < fs[1].minX && fs[1].minX < fs[2].minX, "undo, redo, restart from left to right")
    } else { check(false, "all four bottom controls found (found \(fs.count))") }
    let house = frameOf("Back to levels")
    check(house != nil && house!.midX < win.width * 0.25 && house!.midY < win.height * 0.25, "the house button is top left (\(house.map(f) ?? "missing"))")
    for l in ["HD graphics", "Sound", "Rules"] {
      let r = frameOf(l) ?? (l == "HD graphics" ? frameOf("SD graphics") : nil)
      check(r != nil && r!.midX > win.width * 0.6 && r!.midY < win.height * 0.25, "\(l) is top right (\(r.map(f) ?? "missing"))")
    }

    // 5. Level 1 by taps: the guide's ring on the wolf, then on the boat.
    p = probe()
    if let ring = p["ring"] { _ = tapPage(ring, "the guide's ring (the wolf)") }
    p = waitProbe("the wolf in the boat", 8) { ($0["row"] ?? "").contains("with_wolf") }
    check((p["row"] ?? "").contains("with_wolf"), "a tap on the ringed wolf puts it in the boat (Row button: \(p["row"] ?? "?"))")
    p = waitProbe("the guide to say Tap the boat", 8) { ($0["guide"] ?? "").contains("boat") && $0["ring"] != nil }
    check((p["guide"] ?? "").contains("Tap_the_boat"), "the guide moves on to \"Tap the boat\" (\(p["guide"] ?? "none"))")
    Thread.sleep(forTimeInterval: 1)
    shot("level1-guide-boat")
    if let ring = p["ring"], (p["row"] ?? "").contains("with_wolf") { _ = tapPage(ring, "the guide's ring (the boat)") }
    p = waitProbe("move 1 by the boat", 20) { self.int($0, "moves") >= 1 }
    check(int(p, "moves") == 1, "a tap on the ringed boat rows the wolf across (moves \(p["moves"] ?? "?"))")
    if int(p, "moves") < 1 {
      // The note also offers "Row across"; a reviewer would try it.
      tapButton("Row ", prefix: true)
      p = waitProbe("move 1 by the Row button", 20) { self.int($0, "moves") >= 1 }
    }
    p = waitProbe("the guide gone", 10) { $0["guide"] == nil }
    check(p["guide"] == nil, "the guide is gone after the first move")

    // 6. The other six moves, Hint before each.
    var k = 1
    while k < 12 {
      p = probe()
      if p["status"] != "playing" { break }
      if !crossing(k) { log("STOPPED at move \(int(probe(), "moves") + 1)"); break }
      k += 1
    }
    let solved = exists("Next level", timeout: 30)
    p = probe()
    check(solved && p["status"] == "won", "level 1 won by taps in \(p["moves"] ?? "?") moves; win card with \"Next level\"")
    Thread.sleep(forTimeInterval: 2)
    shot("level1-solved")
    record("level1-solved")

    // 7. "Next level" opens level 2's rules card.
    tapButton("Next level")
    check(exists("Let's go!", timeout: 120), "\"Next level\" opens level 2's rules card")
    p = waitProbe("level 2", 20) { $0["level"] == "2" }
    check(p["level"] == "2", "it is level 2 (probe level \(p["level"] ?? "?"))")
    Thread.sleep(forTimeInterval: 2)
    shot("level2-rules")
    record("level2-rules")
    tapButton("Let's go!")
    Thread.sleep(forTimeInterval: 3)
    shot("level2-playing")
    tapButton("Back to levels")
    check(card1.waitForExistence(timeout: 30), "the house button goes back to the map")
    Thread.sleep(forTimeInterval: 2)
    shot("map-after-level1")
    record("map-after-level1")

    // 8. Some levels can be lost: level 1 again, a sheep across first, "Oh no!", Undo, Restart.
    card1.tap()
    if exists("Let's go!", timeout: 120) { tapButton("Let's go!") }
    p = waitProbe("level 1 again", 60) { $0["level"] == "1" && $0["status"] == "playing" && $0["busy"] == "0" && $0["sheepA"] != nil && $0["sheepA"] != "none" }
    check(p["guide"] == nil, "no guide the second time")
    if let at = p["sheepA"] { _ = tapPage(at, "a sheep") }
    p = waitProbe("a sheep in the boat", 8) { ($0["row"] ?? "").contains("with_sheep") }
    check((p["row"] ?? "").contains("with_sheep"), "a tap on a sheep puts it in the boat (Row button: \(p["row"] ?? "?"))")
    tapButton("Row ", prefix: true)
    let lost = exists("Oh no!", timeout: 30)
    p = probe()
    check(lost && p["status"] == "lost", "leaving the wolf with a sheep loses: an \"Oh no!\" card (status \(p["status"] ?? "?"))")
    Thread.sleep(forTimeInterval: 3)
    shot("level1-lost")
    record("level1-lost")
    tapButton("Undo")
    p = waitProbe("Undo from the loss", 20) { $0["status"] == "playing" && $0["wolf"] != nil && $0["wolf"] != "none" }
    check(p["status"] == "playing" && int(p, "moves") == 0, "Undo steps back from the loss (status \(p["status"] ?? "?"), moves \(p["moves"] ?? "?"))")
    Thread.sleep(forTimeInterval: 2)
    shot("level1-after-undo")
    if let at = p["wolf"] { _ = tapPage(at, "the wolf") }
    _ = waitProbe("the wolf in the boat", 8) { ($0["row"] ?? "").contains("with_wolf") }
    tapButton("Row ", prefix: true)
    _ = waitProbe("a move", 20) { self.int($0, "moves") >= 1 }
    tapButton("Restart")
    if int(waitProbe("Restart (first tap)", 8) { self.int($0, "moves") == 0 }, "moves") != 0 {
      log("FAULT? the first tap on Restart was not taken; probe: \(probeEl.exists ? probeEl.label : "none")")
      shot("level1-restart-not-taken")
      tapButton("Restart")
    }
    Thread.sleep(forTimeInterval: 2)
    let maybeConfirm = flat().filter { $0.type == .button }.map { $0.label }
    log("buttons after Restart: \(maybeConfirm.joined(separator: " | "))")
    p = waitProbe("Restart", 20) { self.int($0, "moves") == 0 }
    check(int(p, "moves") == 0, "Restart takes the level back to its start (moves \(p["moves"] ?? "?"))")
    shot("level1-after-restart")
    tapButton("Back to levels")
    _ = card1.waitForExistence(timeout: 30)
    Thread.sleep(forTimeInterval: 2)

    // 9. The cog on the map: About & settings with Settings, Privacy, Contact, Credits.
    tapButton("About and settings")
    Thread.sleep(forTimeInterval: 3)
    shot("about-settings")
    record("about-settings")
    for page in ["Privacy", "Contact", "Credits", "Settings"] {
      if tapButton(page, timeout: 10) {
        Thread.sleep(forTimeInterval: 2.5)
        shot("about-\(page.lowercased())")
        record("about-\(page.lowercased())")
      }
    }
    // 10. Settings: sound, music, HD graphics, Reset progress with a confirm step.
    let settingsNames = flat().filter { $0.type == .switch || $0.type == .button }.map { $0.label }
    log("settings page controls: \(settingsNames.joined(separator: " | "))")
    if tapButton("Reset progress", prefix: true, timeout: 10) {
      check(exists("Erase your stars?", timeout: 10), "Reset progress asks first (\"Erase your stars?\")")
      Thread.sleep(forTimeInterval: 1.5)
      shot("reset-confirm")
      record("reset-confirm")
      tapButton("Erase stars")
      Thread.sleep(forTimeInterval: 2.5)
      shot("after-reset")
      record("after-reset")
    }
    tapButton("Back to levels")
    _ = card1.waitForExistence(timeout: 30)
    Thread.sleep(forTimeInterval: 2)
    let card2 = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Level 2:")).firstMatch
    log("after the reset: \(card1.label) | \(card2.exists ? card2.label : "no level 2 card")")
    check(card2.exists && card2.label.lowercased().contains("locked"), "after the reset level 2 is locked again")
    shot("map-after-reset")
    record("map-after-reset")

    // 11. Held upright the game stays sideways, shown smaller; and the other way sideways.
    XCUIDevice.shared.orientation = .portrait
    Thread.sleep(forTimeInterval: 4)
    log("held upright: device orientation \(XCUIDevice.shared.orientation.rawValue), window \(f(app.windows.firstMatch.frame)), probe \(probe()["view"] ?? "?")")
    shot("held-upright")
    XCUIDevice.shared.orientation = .landscapeRight
    Thread.sleep(forTimeInterval: 4)
    log("landscape right: window \(f(app.windows.firstMatch.frame)), probe \(probe()["view"] ?? "?")")
    shot("landscape-right")
    XCUIDevice.shared.orientation = .landscapeLeft
    Thread.sleep(forTimeInterval: 3)
    log("end after \(Int(Date().timeIntervalSince(t0))) s")
    app.terminate()
  }
}
