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
