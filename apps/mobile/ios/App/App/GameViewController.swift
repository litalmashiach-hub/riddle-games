import UIKit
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
        tellPageAboutBoldText()
        boldTextWatch = NotificationCenter.default.addObserver(
            forName: UIAccessibility.boldTextStatusDidChangeNotification, object: nil, queue: .main
        ) { [weak self] _ in self?.tellPageAboutBoldText() }
        watchPageProcess(webView)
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

    // MARK: Bold Text
    //
    // iOS boldens its own system font when the player turns on Bold Text, but the game's words are in its own
    // fonts, which the setting does not reach. So the page is told, on <html>: `data-bold-text` while the setting is
    // on, and index.css steps up the weight of the shell's words. A script that WebKit runs at the start of every
    // page sets it before anything is drawn, also when the page loads again; a change while the game is open is
    // passed to the page that is up. On the website nothing sets it. See docs/bold-text.md.

    private var boldTextScript: WKUserScript?
    private var boldTextWatch: NSObjectProtocol?

    /// The script that marks <html> for the Bold Text setting as it is now. Apple has a script at the start of a page
    /// run once <html> exists; should it not exist yet, the script waits for it. e2e/boldText.ts runs the same.
    static func boldTextSource(_ on: Bool) -> String {
        let mark = on ? "r.setAttribute('data-bold-text','')" : "r.removeAttribute('data-bold-text')"
        return "(function(){var m=function(){var r=document.documentElement;if(!r)return false;\(mark);return true};"
            + "if(!m())new MutationObserver(function(_,o){if(m())o.disconnect()}).observe(document,{childList:true})})()"
    }

    private func tellPageAboutBoldText() {
        guard let webView = webView else { return }
        let source = Self.boldTextSource(UIAccessibility.isBoldTextEnabled)
        // The script for pages to come: the one for the old setting is taken out, Capacitor's own scripts are kept.
        let controller = webView.configuration.userContentController
        let others = controller.userScripts.filter { $0 !== boldTextScript }
        controller.removeAllUserScripts()
        others.forEach { controller.addUserScript($0) }
        let script = WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        controller.addUserScript(script)
        boldTextScript = script
        // And the page that is up now, if there is one.
        if webView.url != nil { webView.evaluateJavaScript(source, completionHandler: nil) }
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
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        tellPageAboutWindow()
    }

    // A resized window: also once the resize has settled, when the window's controls have their new place.
    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.tellPageAboutWindow() }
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
    /// Tells the page about the window again whenever it has loaded (again).
    private var windowLoadWatch: NSKeyValueObservation?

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
        if windowLoadWatch == nil {
            // A page that loads again (after WebKit's process was ended, say) starts with a plain <html>.
            windowLoadWatch = webView.observe(\.isLoading, options: [.new]) { [weak self] webView, _ in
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
