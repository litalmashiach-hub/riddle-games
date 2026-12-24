import UIKit
import StoreKit
import Capacitor
import os

/// Apple's own request for an App Store rating, for the game's page (apps/web/src/rating.ts decides when).
///
/// One method, `requestReview`, which hands the request to StoreKit (`AppStore.requestReview(in:)`, iOS 16 and later,
/// the call that replaces SKStoreReviewController's). iOS alone decides whether the system's rating card is shown:
/// at most three times in 365 days, never in a TestFlight build, and every time in a build run from Xcode or a
/// simulator. So the page can never know whether it was shown, and nothing here tells it.
///
/// It stores nothing, reads nothing and sends nothing itself: the rating, if the player gives one, goes from iOS to
/// Apple. StoreKit's request is none of Apple's "required reason" APIs, so the privacy manifest is unchanged by it.
/// Registered by GameViewController, the app's own code: no plugin package, nothing for the Credits page.
/// See docs/ios-app.md, "Asking for a rating".
@objc(RatingPlugin)
class RatingPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RatingPlugin"
    let jsName = "Rating"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise)
    ]

    private static let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "app", category: "rating")

    @objc func requestReview(_ call: CAPPluginCall) {
        Task { @MainActor [weak self] in
            // Only into the game's own window, and only while it is in front: never over another app or the home screen.
            guard let scene = self?.bridge?.viewController?.view.window?.windowScene,
                  scene.activationState == .foregroundActive else {
                RatingPlugin.log.notice("rating request not made: the game is not in front")
                call.resolve(["requested": false])
                return
            }
            RatingPlugin.log.notice("rating request handed to StoreKit")
            AppStore.requestReview(in: scene)
            call.resolve(["requested": true])
        }
    }
}
