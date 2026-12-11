import UIKit
import WebKit
import Capacitor

/// The game's only screen: Capacitor's web view, set up to behave like a game and not like a web page.
class GameViewController: CAPBridgeViewController {

    /// The launch screen's picture, kept on top of the web view until the game has drawn.
    private var launchCover: UIImageView?
    private var loadingWatch: NSKeyValueObservation?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        // The app's own plugin, the request for an App Store rating (RatingPlugin.swift). Registered here,
        // before the page loads, so that the page finds it as it finds the installed plugins.
        bridge?.registerPluginInstance(RatingPlugin())
        #if AGE_CHECK
        // The optional age check (AgeRangePlugin.swift), only when AgeCheck.xcconfig turns it on. Off, this is not compiled.
        bridge?.registerPluginInstance(AgeRangePlugin())
        #endif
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
        // TEST ONLY (test/ipad26-window-dots-3Vc5D, never for merging): what the app sees of its window, every 2 s.
        probeTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.windowProbe("timer") }
    }

    // MARK: TEST ONLY (test/ipad26-window-dots-3Vc5D, never for merging)
    //
    // On iPadOS 26 an app with UIRequiresFullScreen is shown shrunk in a window ("Windowed Apps", Stage Manager), and
    // UIKit's corner-adapted safe area gives no room for the window's dots. This writes everything public the app can
    // read about its window, scene and screen on <html>: `data-window-check` (short facts), `data-window-more`
    // (descriptions) and `data-window-history` (each change, with its time and cause), and in the device log, so
    // that a run can compare full screen with the shrunk window.
    private var probeTimer: Timer?
    private var probeGeometryWatch: NSKeyValueObservation?
    private var probeLast = ""
    private var probeHistory: [String] = []
    private let probeStart = Date()

    private static func probeNumber(_ v: CGFloat) -> String {
        guard v.isFinite, abs(v) < 10_000_000 else { return "\(v)" }
        return v == v.rounded() ? String(Int(v)) : String(format: "%.2f", Double(v))
    }

    private static func probeJS(_ s: String) -> String {
        guard let d = try? JSONSerialization.data(withJSONObject: [s]), let a = String(data: d, encoding: .utf8) else { return "''" }
        return String(a.dropFirst().dropLast())
    }

    func windowProbe(_ why: String) {
        guard let webView = webView, let window = view.window, let scene = window.windowScene else { return }
        if probeGeometryWatch == nil {
            probeGeometryWatch = scene.observe(\.effectiveGeometry, options: [.new]) { [weak self] _, _ in
                DispatchQueue.main.async { self?.windowProbe("geometry") }
            }
        }
        let n = Self.probeNumber
        let r = { (f: CGRect) -> String in "\(n(f.minX)),\(n(f.minY)),\(n(f.width)),\(n(f.height))" }
        let pt = { (p: CGPoint) -> String in "\(n(p.x)),\(n(p.y))" }
        let sz = { (s: CGSize) -> String in "\(n(s.width))x\(n(s.height))" }
        let ins = { (e: UIEdgeInsets) -> String in "\(n(e.top)),\(n(e.left)),\(n(e.bottom)),\(n(e.right))" }
        var p: [String] = []
        p.append("os \(UIDevice.current.systemVersion) idiom \(traitCollection.userInterfaceIdiom.rawValue) style \(UserDefaults.standard.string(forKey: "RiddleWindowStyle") ?? "-")")
        p.append("state \(scene.activationState.rawValue) key \(window.isKeyWindow)")
        p.append("win \(r(window.bounds)) frame \(r(window.frame)) view \(r(view.frame))")
        let wt = window.transform, lt = window.layer.transform, st = window.layer.sublayerTransform
        p.append("tf \(n(wt.a)),\(n(wt.d)),\(n(wt.tx)),\(n(wt.ty)) layer \(n(lt.m11)),\(n(lt.m22)),\(n(lt.m41)),\(n(lt.m42)) sub \(n(st.m11)) cs \(n(window.contentScaleFactor)) ls \(n(window.layer.contentsScale))")
        let g = scene.effectiveGeometry
        p.append("gOrient \(g.interfaceOrientation.rawValue)")  // systemFrame, sizes and restrictions: Mac Catalyst only
        if #available(iOS 26.0, *) {
            p.append("gSpace \(r(g.coordinateSpace.bounds)) gLocked \(g.isInterfaceOrientationLocked) gResizing \(g.isInteractivelyResizing)")
        }
        p.append("sceneSpace \(r(scene.coordinateSpace.bounds))")
        let screen = scene.screen
        p.append("screen \(r(screen.bounds)) native \(r(screen.nativeBounds)) scale \(n(screen.scale))/\(n(screen.nativeScale)) mode \(sz(screen.currentMode?.size ?? .zero)) fps \(screen.maximumFramesPerSecond) main \(screen === UIScreen.main) mainBounds \(r(UIScreen.main.bounds)) screens \(UIScreen.screens.count)")
        p.append("toScreen \(pt(window.convert(CGPoint(x: 100, y: 100), to: screen.coordinateSpace))) toFixed \(pt(window.convert(CGPoint(x: 100, y: 100), to: screen.fixedCoordinateSpace)))")
        p.append("ax \(r(UIAccessibility.convertToScreenCoordinates(CGRect(x: 0, y: 0, width: 100, height: 100), in: view)))")
        p.append("safeWin \(ins(window.safeAreaInsets)) safeView \(ins(view.safeAreaInsets)) margins \(ins(view.layoutMargins))")
        if let sb = scene.statusBarManager { p.append("statusBar \(sb.isStatusBarHidden) \(r(sb.statusBarFrame))") }
        if let sr = scene.sizeRestrictions { p.append("sizeRestr \(sz(sr.minimumSize)) \(sz(sr.maximumSize))") } else { p.append("sizeRestr nil") }
        p.append("orient \(scene.interfaceOrientation.rawValue) fullScreen \(scene.isFullScreen) windows \(scene.windows.count) scenes \(UIApplication.shared.connectedScenes.count)")
        let t = scene.traitCollection
        p.append("traits h\(t.horizontalSizeClass.rawValue) v\(t.verticalSizeClass.rawValue) ds\(n(t.displayScale)) act\(t.activeAppearance.rawValue)")
        if #available(iOS 26.0, *) {
            p.append("beside \(r(view.layoutGuide(for: .safeArea(cornerAdaptation: .horizontal)).layoutFrame))")
            p.append("below \(r(view.layoutGuide(for: .safeArea(cornerAdaptation: .vertical)).layoutFrame))")
            p.append("mBeside \(r(view.layoutGuide(for: .margins(cornerAdaptation: .horizontal)).layoutFrame))")
        }
        let room = windowRoom()
        p.append("room \(room.windowed) \(room.left) \(room.top)")
        let text = p.joined(separator: "; ")
        let more = [String(describing: g), String(describing: screen), String(describing: scene), t.description]
            .map { String($0.prefix(900)) }.joined(separator: " | ")
        if text != probeLast {
            probeLast = text
            probeHistory.append("\(Int(Date().timeIntervalSince(probeStart)))s \(why): \(text)")
            if probeHistory.count > 10 { probeHistory.removeFirst(probeHistory.count - 10) }
            NSLog("RIDDLE window probe (%@): %@ | %@", why, text, more)
        }
        guard !webView.isLoading, webView.url != nil else { return }
        let js = "(function(r){r.setAttribute('data-window-check',\(Self.probeJS(text)));r.setAttribute('data-window-more',\(Self.probeJS(more)));r.setAttribute('data-window-history',\(Self.probeJS(probeHistory.joined(separator: "\n"))));})(document.documentElement)"
        webView.evaluateJavaScript(js, completionHandler: nil)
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
        // WebKit's own Objective-C method, called by its Swift name with two underscores, and not WebKit's
        // Swift wrapper callAsyncJavaScript(_:arguments:in:in:), which lives in libswiftWebKit.dylib. Using the
        // wrapper made the app load that library at launch, and an app that allows iOS older than 18.4 then
        // quits before its first screen in the iOS 18.4 and 18.5 simulators, which can't find it (WebKit bug
        // 293831). Same call and same wait; the answer is not used.
        webView.__callAsyncJavaScript(drawn, arguments: [:], inFrame: nil, in: .page) { [weak self] _, _ in
            self?.uncover()
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        launchCover?.frame = view.bounds
        tellPageAboutWindow()
        windowProbe("layout")
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        tellPageAboutWindow()
    }

    // A resized window: also once the resize has settled, when the window's controls have their new place.
    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.tellPageAboutWindow(); self?.windowProbe("transition \(Int(size.width))x\(Int(size.height))") }
    }

    // MARK: A resized window (iPadOS 26 and later)
    //
    // With the iOS 27 SDK an iPad lets the player resize the game's window, whatever Info.plist asks. The window's own
    // controls (the three dots at its top left) then sit over the page, and WebKit leaves them out of the CSS
    // safe-area insets. So the page is told here, on <html>: `data-windowed` while UIKit reports real room for those
    // controls, and where they end, as `--window-controls-left` (the x beside them) and `--window-controls-top` (the y
    // below them), in CSS pixels. On iPhone, before iPadOS 26 and with "Full Screen Apps" the page is told nothing and
    // stays as it was. index.css and the `windowed:` styles use them. See docs/ios-app.md.

    /// What the page was last told, so that it is told again only when that changes.
    private var toldPage = WindowRoom.unmarked
    private var pageWatch: NSKeyValueObservation?

    private struct WindowRoom: Equatable {
        var windowed: Bool
        var left: Int
        var top: Int
        static let unmarked = WindowRoom(windowed: false, left: 0, top: 0)
    }

    /// Less than this, in points, is a window's rounded corner, not its controls: with "Full Screen Apps" UIKit reports
    /// 6 by 6, in a window with the dots 66 by 43 past the plain safe area (iOS 27.2 simulator).
    private static let controlsRoom: CGFloat = 16

    private func windowRoom() -> WindowRoom {
        // Only an iPad's window has controls over its corner. Neither the scene's `isFullScreen` nor its screen's size
        // can tell: the first answers false on iPhones and with "Full Screen Apps" too, the second is the window's own
        // size in a resized window (both seen with the iOS 27 SDK). So the page is marked only where UIKit's
        // corner-adapted safe area, sideways or downwards, gives real room past the plain one.
        guard traitCollection.userInterfaceIdiom == .pad, #available(iOS 26.0, *) else { return .unmarked }
        let plain = view.safeAreaLayoutGuide.layoutFrame
        let beside = view.layoutGuide(for: .safeArea(cornerAdaptation: .horizontal)).layoutFrame
        let below = view.layoutGuide(for: .safeArea(cornerAdaptation: .vertical)).layoutFrame
        guard beside.minX - plain.minX >= Self.controlsRoom || below.minY - plain.minY >= Self.controlsRoom else {
            return .unmarked
        }
        var room = WindowRoom(windowed: true, left: 0, top: 0)
        if beside.minX > plain.minX + 0.5 { room.left = Int(beside.minX.rounded(.up)) }
        if below.minY > plain.minY + 0.5 { room.top = Int(below.minY.rounded(.up)) }
        return room
    }

    /// Tells the page about the window, when it has changed, or always with `again` (a page that has just loaded).
    private func tellPageAboutWindow(again: Bool = false) {
        guard let webView = webView else { return }
        if pageWatch == nil {
            // A page that loads again (after WebKit's process was ended, say) starts with a plain <html>.
            pageWatch = webView.observe(\.isLoading, options: [.new]) { [weak self] webView, _ in
                guard !webView.isLoading else { return }
                DispatchQueue.main.async { self?.tellPageAboutWindow(again: true) }
            }
        }
        let room = windowRoom()
        guard again || room != toldPage, !webView.isLoading, webView.url != nil else { return }
        toldPage = room
        let script: String
        if room.windowed {
            let left = room.left > 0 ? "s.setProperty('--window-controls-left','\(room.left)px');" : "s.removeProperty('--window-controls-left');"
            let top = room.top > 0 ? "s.setProperty('--window-controls-top','\(room.top)px');" : "s.removeProperty('--window-controls-top');"
            script = "(function(r){var s=r.style;r.setAttribute('data-windowed','');\(left)\(top)})(document.documentElement)"
        } else {
            script = "(function(r){var s=r.style;r.removeAttribute('data-windowed');s.removeProperty('--window-controls-left');s.removeProperty('--window-controls-top');})(document.documentElement)"
        }
        webView.evaluateJavaScript(script, completionHandler: nil)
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
    // TEST ONLY: launched with `-RiddleIpadTurns all`, an iPad may turn every way, to see what iPadOS 26 needs
    // before it gives the game real windows.
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        if traitCollection.userInterfaceIdiom == .pad, UserDefaults.standard.string(forKey: "RiddleIpadTurns") == "all" {
            return .all
        }
        return .landscape
    }
}
