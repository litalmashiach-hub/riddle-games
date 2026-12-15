import UIKit
import UIKit.UIGestureRecognizerSubclass
import QuartzCore
import WebKit
import Capacitor

/// The game's only screen: Capacitor's web view, set up to behave like a game and not like a web page.
class GameViewController: CAPBridgeViewController {

    /// The launch screen's picture, kept on top of the web view until the game has drawn.
    private var launchCover: UIImageView?
    private var loadingWatch: NSKeyValueObservation?
    /// Stands between the web view and Capacitor's own navigation handler (see `PageProcessWatch`). Kept here because
    /// the web view holds its navigation delegate weakly.
    private var pageWatch: PageProcessWatch?
    /// How many times the game was loaded again from the start after its page's process ended before it had loaded.
    private var freshStarts = 0

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        // The app's own plugin, the request for an App Store rating (RatingPlugin.swift). Registered here,
        // before the page loads, so that the page finds it as it finds the installed plugins.
        bridge?.registerPluginInstance(RatingPlugin())
        guard let webView = webView else { return }
        // No rubber-band bounce, no page scroll, no pinch zoom of the page.
        // (The 3D view has its own pinch, handled inside the game.)
        webView.scrollView.bounces = false
        webView.scrollView.alwaysBounceVertical = false
        webView.scrollView.alwaysBounceHorizontal = false
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        // Dark blue behind the page, so nothing flashes white between the launch screen and the first frame.
        let background = UIColor(red: 15 / 255, green: 34 / 255, blue: 54 / 255, alpha: 1)
        view.backgroundColor = background
        webView.backgroundColor = background
        webView.scrollView.backgroundColor = background
        webView.isOpaque = false
        coverUntilDrawn(webView)
        watchPageProcess(webView)
        // TEST ONLY (branch test/touch-cancel-ATfc8, never for merging): the touch probe, below.
        if TouchProbe.enabled { TouchProbe.shared.attach(to: webView) }
    }

    /// The page runs in a process of its own (WebKit's WebContent), which can end while the app goes on: WebKit
    /// crashes, or iOS takes the memory back. Capacitor's handler then reloads the page, and the game comes back
    /// with its saves, which live outside that process. But when the process ends before the page has loaded for
    /// the first time, there is nothing to reload yet: WebKit's reload does nothing, and the player would be left
    /// with an empty dark screen until they closed the app. In that case the game is loaded again from the start,
    /// as at launch. At most three times, so that a page that can never start doesn't load over and over.
    private func watchPageProcess(_ webView: WKWebView) {
        guard pageWatch == nil, let capacitor = webView.navigationDelegate else { return }
        let watch = PageProcessWatch(next: capacitor) { [weak self] webView in
            guard let self = self, webView.backForwardList.currentItem == nil, self.freshStarts < 3 else { return }
            self.freshStarts += 1
            self.loadWebView()
        }
        pageWatch = watch
        webView.navigationDelegate = watch
    }

    /// The system takes its launch screen away as soon as this view exists, which is before the page
    /// has drawn anything. So the same picture, laid out the same way as in LaunchScreen.storyboard,
    /// stays on top until the game's first screen has been drawn, and then fades into it. Without it
    /// the player would see the launch picture, then an empty dark screen, then the game.
    private func coverUntilDrawn(_ webView: WKWebView) {
        guard launchCover == nil, let picture = UIImage(named: "Splash") else { return }
        let cover = UIImageView(image: picture)
        cover.contentMode = .scaleAspectFill
        cover.clipsToBounds = true
        cover.isUserInteractionEnabled = true   // no tap reaches the game before it can be seen
        cover.backgroundColor = webView.backgroundColor
        cover.frame = webView.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.addSubview(cover)
        launchCover = cover
        loadingWatch = webView.observe(\.isLoading, options: [.new]) { [weak self] webView, _ in
            guard !webView.isLoading, webView.url != nil else { return }
            DispatchQueue.main.async { self?.uncoverOnceDrawn(webView) }
        }
        // Never keep the game hidden, whatever happens to the page.
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in self?.uncover() }
    }

    /// Asks the loaded page to answer once its first screen is in place: something is inside the
    /// game's root element, two frames have been drawn, and the first screen's own fade-in is over.
    private func uncoverOnceDrawn(_ webView: WKWebView) {
        guard launchCover != nil, loadingWatch != nil else { return }
        loadingWatch = nil
        let drawn = """
            await new Promise((done) => {
              const look = () => document.querySelector('#root > *')
                ? requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 450)))
                : setTimeout(look, 50);
              look();
            });
            """
        webView.callAsyncJavaScript(drawn, arguments: [:], in: nil, in: .page) { [weak self] _ in
            self?.uncover()
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        launchCover?.frame = view.bounds
    }

    private func uncover() {
        guard let cover = launchCover else { return }
        launchCover = nil
        loadingWatch = nil
        UIView.animate(withDuration: 0.3, animations: { cover.alpha = 0 }, completion: { _ in cover.removeFromSuperview() })
    }

    // Full-screen game: no status bar. The page keeps clear of the notch and the home bar
    // itself, with CSS safe-area insets.
    override var prefersStatusBarHidden: Bool { true }

    // A first swipe from the bottom edge only shows the home bar; the second one leaves the game.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .bottom }

    // Sideways only, both directions, on iPhone and iPad alike: every scene is built wide, and upright they
    // come out unfinished. On an iPad held upright, iPadOS shows the game sideways and smaller, with dark
    // bars above and below; a resized window keeps the sideways shape. Info.plist says the same, and
    // apps/mobile/src/shellSettings.test.ts keeps the two in step. See docs/ios-app.md.
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
}

/// Hands every navigation callback on to Capacitor's own handler, unchanged. Only when the page's process has ended
/// does it also run `afterProcessEnded`, once Capacitor has handled it (Capacitor resets its bridge and reloads).
private final class PageProcessWatch: NSObject, WKNavigationDelegate {
    /// Capacitor's handler. Held strongly here, as the web view holds its navigation delegate weakly.
    private let next: WKNavigationDelegate
    private let afterProcessEnded: (WKWebView) -> Void

    init(next: WKNavigationDelegate, afterProcessEnded: @escaping (WKWebView) -> Void) {
        self.next = next
        self.afterProcessEnded = afterProcessEnded
        super.init()
    }

    // WebKit asks which callbacks the delegate has when it is set: answer for Capacitor's handler too, and send it
    // every callback this class doesn't have itself.
    override func responds(to aSelector: Selector!) -> Bool {
        super.responds(to: aSelector) || next.responds(to: aSelector)
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        next.responds(to: aSelector) ? next : super.forwardingTarget(for: aSelector)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        next.webViewWebContentProcessDidTerminate?(webView)
        afterProcessEnded(webView)
    }
}

// MARK: - TEST ONLY (branch test/touch-cancel-ATfc8, never for merging): the touch probe

/// Writes down, on one clock (CACurrentMediaTime, the clock of UITouch.timestamp), what becomes of each touch: as UIKit
/// hands it to the window (with the state of every gesture recognizer that sees it, before and after), as a passive
/// recognizer on the window sees it, and as the page sees it (its own pointer and touch events, sent back by a script
/// message). It only reads, bar one switch: the launch argument `-probeOff a|b`, or the file Documents/probe-off.txt, turns
/// off each gesture recognizer whose class or name holds one of those words, so that a suspected cause can be switched off.
/// One summary line for each touch always goes to Documents/touch-probe.log; the detailed lines are kept in memory and
/// written only around a touch that ends in a cancel, as UIKit or as the page saw it, or that never ends.
final class TouchProbe: NSObject, WKScriptMessageHandler {
    static let shared = TouchProbe()
    /// False when the test run has put Documents/probe-disabled.txt into the app's folder: the app is then as shipped.
    static let enabled: Bool = !FileManager.default.fileExists(atPath: FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("probe-disabled.txt").path)

    private let file: FileHandle?
    private var ring: [String] = []
    private var dumpLeft = 0
    private var seen = Set<ObjectIdentifier>()
    private var labels: [ObjectIdentifier: String] = [:]
    private var starts: [ObjectIdentifier: (t: TimeInterval, at: String, view: String, label: String)] = [:]
    private var touchLabels: [ObjectIdentifier: String] = [:]
    private var nextTouch = 0
    private var counts: [String: Int] = [:]
    private var lastTick = CACurrentMediaTime()
    private var ticker: Timer?
    private var attached = false
    /// Gesture recognizers whose class or name holds one of these words are switched off (launch argument -probeOff).
    let off: [String]

    private override init() {
        let args = ProcessInfo.processInfo.arguments
        var words: [String] = []
        if let i = args.firstIndex(of: "-probeOff"), i + 1 < args.count {
            words = args[i + 1].split(separator: "|").map(String.init).filter { !$0.isEmpty }
        }
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        // The same switch as a file that the test run puts into the app's own folder, so that it holds after a relaunch.
        if let text = try? String(contentsOf: dir.appendingPathComponent("probe-off.txt"), encoding: .utf8) {
            words += text.split(whereSeparator: { $0 == "|" || $0 == "\n" }).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        }
        off = words
        let url = dir.appendingPathComponent("touch-probe.log")
        if !FileManager.default.fileExists(atPath: url.path) {
            FileManager.default.createFile(atPath: url.path, contents: nil)
        }
        file = try? FileHandle(forWritingTo: url)
        file?.seekToEndOfFile()
        super.init()
        let wall = Date().timeIntervalSince1970
        write("LAUNCH wall=\(String(format: "%.3f", wall)) off=\(words.joined(separator: "|")) args=\(args.joined(separator: " "))")
    }

    // MARK: writing

    private static func fmt(_ t: TimeInterval) -> String { String(format: "%.4f", t) }
    private func stamp() -> String { TouchProbe.fmt(CACurrentMediaTime()) }

    private func raw(_ line: String) {
        if let d = (line + "\n").data(using: .utf8) { file?.write(d) }
    }

    /// Always written.
    func write(_ s: String) { raw("\(stamp()) \(s)") }

    /// Kept in memory, written only around a cancel.
    func note(_ s: String) {
        let line = "\(stamp()) \(s)"
        if dumpLeft > 0 {
            dumpLeft -= 1
            raw(line)
            if dumpLeft == 0 { raw("=== end of the lines after it") }
            return
        }
        ring.append(line)
        if ring.count > 500 { ring.removeFirst(ring.count - 500) }
    }

    func anomaly(_ why: String) {
        count("anomaly")
        if dumpLeft > 0 {
            raw("\(stamp()) === ALSO: \(why)")
            dumpLeft = max(dumpLeft, 120)
            return
        }
        raw("=== \(stamp()) ANOMALY: \(why). The \(ring.count) lines before it:")
        for l in ring { raw(l) }
        ring.removeAll()
        raw("=== and the lines after it:")
        dumpLeft = 160
    }

    private func count(_ k: String) {
        counts[k, default: 0] += 1
        let total = counts["began", default: 0]
        if k == "began" && total % 100 == 0 { writeCounts() }
    }

    private func writeCounts() {
        write("COUNTS " + counts.keys.sorted().map { "\($0)=\(counts[$0]!)" }.joined(separator: " "))
    }

    // MARK: names

    private func label(_ gr: UIGestureRecognizer) -> String {
        let id = ObjectIdentifier(gr)
        if let l = labels[id] { return l }
        let l = "g\(labels.count + 1)"
        labels[id] = l
        return l
    }

    private func touchLabel(_ t: UITouch) -> String {
        let id = ObjectIdentifier(t)
        if let l = touchLabels[id] { return l }
        nextTouch += 1
        let l = "t\(nextTouch)"
        touchLabels[id] = l
        return l
    }

    private static func stateName(_ s: UIGestureRecognizer.State) -> String {
        switch s {
        case .possible: return "possible"
        case .began: return "BEGAN"
        case .changed: return "CHANGED"
        case .ended: return "ENDED"
        case .cancelled: return "CANCELLED"
        case .failed: return "failed"
        @unknown default: return "state\(s.rawValue)"
        }
    }

    private static func phaseName(_ p: UITouch.Phase) -> String {
        switch p {
        case .began: return "began"
        case .moved: return "moved"
        case .stationary: return "stationary"
        case .ended: return "ended"
        case .cancelled: return "CANCELLED"
        default: return "phase\(p.rawValue)"
        }
    }

    private static func className(_ o: AnyObject?) -> String {
        guard let o = o else { return "nil" }
        return String(describing: type(of: o))
    }

    // MARK: set-up

    func attach(to webView: WKWebView) {
        guard !attached else { return }
        attached = true
        let page = """
            (() => {
              const post = (s) => { try { window.webkit.messageHandlers.touchProbe.postMessage(s); } catch (e) {} };
              const at = (e) => {
                const t = e.changedTouches && e.changedTouches[0];
                const x = e.clientX !== undefined ? e.clientX : (t ? t.clientX : -1);
                const y = e.clientY !== undefined ? e.clientY : (t ? t.clientY : -1);
                return Math.round(x) + ',' + Math.round(y);
              };
              for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'touchcancel', 'click']) {
                window.addEventListener(type, (e) => {
                  const t = e.changedTouches && e.changedTouches[0];
                  const id = e.pointerId !== undefined ? e.pointerId : (t ? t.identifier : '-');
                  const on = e.target && e.target.tagName ? e.target.tagName : '?';
                  post(type + ' id=' + id + ' ts=' + e.timeStamp.toFixed(1) + ' now=' + performance.now().toFixed(1) + ' at=' + at(e) + ' on=' + on + ' n=' + (e.touches ? e.touches.length : '-'));
                }, { capture: true, passive: true });
              }
              post('page start origin=' + performance.timeOrigin.toFixed(1) + ' wall=' + Date.now() + ' href=' + location.href);
            })();
            """
        let controller = webView.configuration.userContentController
        controller.addUserScript(WKUserScript(source: page, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        controller.add(self, name: "touchProbe")
        let center = NotificationCenter.default
        let names: [(Notification.Name, String)] = [
            (UIApplication.willResignActiveNotification, "app will resign active"),
            (UIApplication.didBecomeActiveNotification, "app did become active"),
            (UIApplication.didEnterBackgroundNotification, "app did enter background"),
            (UIApplication.willEnterForegroundNotification, "app will enter foreground"),
            (UIApplication.didReceiveMemoryWarningNotification, "memory warning"),
            (UIWindow.didBecomeKeyNotification, "a window became key"),
            (UIWindow.didResignKeyNotification, "a window resigned key"),
            (UIScene.willDeactivateNotification, "scene will deactivate"),
            (UIScene.didActivateNotification, "scene did activate"),
        ]
        for (name, words) in names {
            center.addObserver(forName: name, object: nil, queue: .main) { [weak self] n in
                self?.write("APP \(words) (\(TouchProbe.className(n.object as AnyObject?)))")
                self?.note("APP \(words)")
            }
        }
        // A tick every 50 ms on the main thread: a gap of more than 150 ms means the main thread was held up.
        let t = Timer(timeInterval: 0.05, repeats: true) { [weak self] _ in self?.tick() }
        RunLoop.main.add(t, forMode: .common)
        ticker = t
        scan(webView)
        write("ATTACHED to \(TouchProbe.className(webView)); off=\(off.joined(separator: "|"))")
    }

    private func tick() {
        let now = CACurrentMediaTime()
        let gap = now - lastTick
        lastTick = now
        if gap > 0.15 { note("MAIN THREAD held up: \(Int(gap * 1000)) ms between ticks") }
        // A touch that began and has neither ended nor been cancelled after 1.5 s.
        for (id, s) in starts where now - s.t > 1.5 {
            starts.removeValue(forKey: id)
            write("SUMMARY touch \(s.label) NO END after \(Int((now - s.t) * 1000)) ms at \(s.at) on \(s.view)")
            anomaly("touch \(s.label) never ended")
        }
    }

    /// Notes every gesture recognizer in the view tree (and switches off those that -probeOff names).
    func scan(_ view: UIView) {
        for gr in view.gestureRecognizers ?? [] { observe(gr) }
        for v in view.subviews { scan(v) }
    }

    private func observe(_ gr: UIGestureRecognizer) {
        let id = ObjectIdentifier(gr)
        guard !seen.contains(id) else { return }
        seen.insert(id)
        let l = label(gr)
        let cls = TouchProbe.className(gr)
        var info = "GR \(l) class=\(cls) name=\(gr.name ?? "-") view=\(TouchProbe.className(gr.view)) delegate=\(TouchProbe.className(gr.delegate as AnyObject?)) enabled=\(gr.isEnabled) cancelsTouchesInView=\(gr.cancelsTouchesInView) delaysBegan=\(gr.delaysTouchesBegan) delaysEnded=\(gr.delaysTouchesEnded)"
        if let lp = gr as? UILongPressGestureRecognizer { info += " minimumPressDuration=\(lp.minimumPressDuration)" }
        if let tap = gr as? UITapGestureRecognizer { info += " taps=\(tap.numberOfTapsRequired) fingers=\(tap.numberOfTouchesRequired)" }
        let words = "\(cls) \(gr.name ?? "")"
        if gr.isEnabled && off.contains(where: { words.contains($0) }) {
            gr.isEnabled = false
            info += " SWITCHED OFF by -probeOff"
        }
        write(info)
        gr.addTarget(self, action: #selector(recognizerActed(_:)))
    }

    @objc private func recognizerActed(_ gr: UIGestureRecognizer) {
        note("ACT \(label(gr)) \(TouchProbe.stateName(gr.state))")
    }

    // MARK: what is seen

    private func states(_ touch: UITouch) -> String {
        (touch.gestureRecognizers ?? []).map { "\(label($0))=\(TouchProbe.stateName($0.state))" }.joined(separator: ",")
    }

    /// From the window's sendEvent, before (after == false) and after UIKit has handed the event on.
    func sawEvent(_ event: UIEvent, in window: UIWindow, after: Bool) {
        guard event.type == .touches, let touches = event.allTouches else { return }
        for touch in touches {
            let tl = touchLabel(touch)
            if after {
                note("AFTER \(tl) \(TouchProbe.phaseName(touch.phase)) grs=[\(states(touch))]")
                if touch.phase == .ended || touch.phase == .cancelled { touchLabels.removeValue(forKey: ObjectIdentifier(touch)) }
                continue
            }
            if touch.phase == .began {
                for gr in touch.gestureRecognizers ?? [] { observe(gr) }
                var chain: [String] = []
                var v: UIView? = touch.view
                while let u = v, chain.count < 12 {
                    chain.append("\(TouchProbe.className(u))@\(String(UInt(bitPattern: ObjectIdentifier(u).hashValue), radix: 16))")
                    v = u.superview
                }
                note("CHAIN \(tl) " + chain.joined(separator: " < "))
            }
            let p = touch.location(in: window)
            let at = "\(Int(p.x)),\(Int(p.y))"
            let view = TouchProbe.className(touch.view)
            note("TOUCH \(tl) \(TouchProbe.phaseName(touch.phase)) ts=\(TouchProbe.fmt(touch.timestamp)) ev=\(TouchProbe.fmt(event.timestamp)) at=\(at) view=\(view) taps=\(touch.tapCount) type=\(touch.type.rawValue) grs=[\(states(touch))]")
            let id = ObjectIdentifier(touch)
            switch touch.phase {
            case .began:
                starts[id] = (touch.timestamp, at, view, tl)
                count("began")
            case .ended, .cancelled:
                let s = starts.removeValue(forKey: id)
                let ms = s.map { Int((touch.timestamp - $0.t) * 1000) } ?? -1
                let word = touch.phase == .ended ? "ended" : "CANCELLED"
                count(word)
                write("SUMMARY touch \(tl) \(word) after \(ms) ms at \(at) on \(view)")
                if touch.phase == .cancelled { anomaly("UIKit handed the window touch \(tl) as cancelled") }
            default:
                break
            }
        }
    }

    /// From the passive recognizer on the window.
    func passive(_ what: String, _ touches: Set<UITouch>) {
        for t in touches {
            note("PASSIVE \(touchLabel(t)) \(what) ts=\(TouchProbe.fmt(t.timestamp)) phase=\(TouchProbe.phaseName(t.phase))")
        }
        if what == "touchesCancelled" {
            count("passiveCancelled")
            write("SUMMARY passive recognizer got touchesCancelled for \(touches.map { touchLabel($0) }.joined(separator: ","))")
            anomaly("the passive recognizer got touchesCancelled")
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        let body = "\(message.body)"
        note("PAGE \(body)")
        if body.hasPrefix("pointerdown") { count("pageDown") }
        if body.hasPrefix("pointerup") { count("pageUp") }
        if body.hasPrefix("page start") { write("PAGE \(body)") }
        if body.hasPrefix("pointercancel") || body.hasPrefix("touchcancel") {
            count(body.hasPrefix("pointercancel") ? "pagePointerCancel" : "pageTouchCancel")
            write("SUMMARY page \(body)")
            anomaly("the page got \(body)")
        }
    }
}

/// TEST ONLY: a recognizer that never recognizes and stops nothing; it only tells the probe what UIKit sends it.
final class TouchProbeRecognizer: UIGestureRecognizer, UIGestureRecognizerDelegate {
    init() {
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        name = "TouchProbe passive"
        delegate = self
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        TouchProbe.shared.passive("touchesBegan", touches)
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
        TouchProbe.shared.passive("touchesMoved", touches)
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        TouchProbe.shared.passive("touchesEnded", touches)
        if !(event.allTouches ?? []).contains(where: { $0.phase == .began || $0.phase == .moved || $0.phase == .stationary }) { state = .failed }
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        TouchProbe.shared.passive("touchesCancelled", touches)
        state = .failed
    }

    override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool { false }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool { true }
}

/// TEST ONLY: the window tells the probe about every event, before and after handing it on.
final class TouchProbeWindow: UIWindow {
    override func sendEvent(_ event: UIEvent) {
        TouchProbe.shared.sawEvent(event, in: self, after: false)
        super.sendEvent(event)
        TouchProbe.shared.sawEvent(event, in: self, after: true)
    }
}
