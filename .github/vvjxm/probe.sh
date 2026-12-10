#!/bin/bash
# probe.sh <dir>: TEST ONLY (test/ipad-window-controls-VvjXm-iphone, copied from the separate check's test/ipad-window-controls-U5w19; never for merging). Adds a probe to <dir>'s
# GameViewController.swift: every 2 s it writes to the system log what the window scene says (and whether it answers
# isFullScreen at all), UIKit's plain and corner-adapted safe areas, and what the page sees (data-windowed, the two
# CSS variables, the places of the map title, star count, home button, cards and first-play guide). At 20 s it opens
# level 1 by its address, at 30 s it presses "Let's go!" in the page. It calls nothing of the fix, so it builds on
# the branch without it too. Fails if the places aren't found.
set -euo pipefail
F="$1/apps/mobile/ios/App/App/GameViewController.swift"
perl -0pi -e 's/\n(\s+)coverUntilDrawn\(webView\)\n    \}\n/\n$1coverUntilDrawn(webView)\n$1u5w19Start()\n    }\n/' "$F"
cat > "$RUNNER_TEMP/u5w19.swift" <<'SWIFT'
    // TEST ONLY (test/ipad-window-controls-VvjXm-iphone, copied from the separate check's test/ipad-window-controls-U5w19; never for merging).
    private var u5w19Timer: Timer?
    private var u5w19Ticks = 0
    private func u5w19Start() {
        u5w19Timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.u5w19Tick() }
    }
    private func u5w19Tick() {
        guard let webView = webView else { return }
        u5w19Ticks += 1
        let t = u5w19Ticks * 2
        let r = { (f: CGRect) in "\(Int(f.minX)),\(Int(f.minY)),\(Int(f.width)),\(Int(f.height))" }
        var parts = ["t \(t)s", "ios \(UIDevice.current.systemVersion)", "idiom \(UIDevice.current.userInterfaceIdiom.rawValue)"]
        if let window = view.window, let scene = window.windowScene {
            parts.append("window \(r(window.bounds))")
            parts.append("screen \(r(scene.screen.bounds))")
            let answers = scene.responds(to: NSSelectorFromString("isFullScreen"))
            parts.append("answers isFullScreen \(answers)")
            if answers { parts.append("isFullScreen \(scene.isFullScreen)") }
        }
        parts.append("safe \(r(view.safeAreaLayoutGuide.layoutFrame))")
        if #available(iOS 26.0, *) {
            parts.append("beside \(r(view.layoutGuide(for: .safeArea(cornerAdaptation: .horizontal)).layoutFrame))")
            parts.append("below \(r(view.layoutGuide(for: .safeArea(cornerAdaptation: .vertical)).layoutFrame))")
        }
        NSLog("U5W19 native: %@", parts.joined(separator: "; "))
        if t == 20 { webView.evaluateJavaScript("location.hash='#/level/wolf-two-sheep'", completionHandler: nil) }
        if t == 30 { webView.evaluateJavaScript("(function(){var b=[].slice.call(document.querySelectorAll('button')).filter(function(b){return /Let.s go/.test(b.textContent||'')})[0];if(b)b.click();return !!b})()") { res, _ in NSLog("U5W19 pressed Let's go: %@", String(describing: res)) } }
        let js = "(function(){var d=document.documentElement;function b(e){if(!e)return null;var r=e.getBoundingClientRect();return [Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom)]}function q(s){return b(document.querySelector(s))}var h=document.querySelector('header h1');var g=document.querySelector('[data-testid=\"first-play-guide-say\"]');return JSON.stringify({w:innerWidth,h:innerHeight,hash:location.hash,windowed:d.hasAttribute('data-windowed'),left:d.style.getPropertyValue('--window-controls-left'),top:d.style.getPropertyValue('--window-controls-top'),grow:d.getAttribute('data-text-grow'),title:q('header h1'),titleFont:h?getComputedStyle(h).fontSize:null,stars:q('header [role=img]'),about:q('[aria-label=\"About and settings\"]'),home:q('[aria-label=\"Back to levels\"]'),dialog:q('[role=dialog]'),guide:g?b(g.parentElement):null})})()"
        webView.evaluateJavaScript(js) { res, err in
            let said = res.map { String(describing: $0) } ?? "error \(String(describing: err))"
            NSLog("U5W19 page: %@", "t \(t)s; \(said)")
        }
    }

SWIFT
perl -0pi -e 'BEGIN{local $/; open my $h, "<", "$ENV{RUNNER_TEMP}/u5w19.swift" or die; $s = <$h>} s/\n    private func uncover\(\) \{/\n$s    private func uncover() {/' "$F"
grep -c 'u5w19Start()' "$F" | grep -qx 2
grep -c 'private func u5w19Tick' "$F" | grep -qx 1
echo "probe added to $F"
