// The optional age check: compiled only when AGE_CHECK = YES in apps/mobile/ios/AgeCheck.xcconfig. It is OFF, and then
// this whole file compiles to nothing, the app links no DeclaredAgeRange framework and asks for no entitlement.
#if AGE_CHECK
import UIKit
import Capacitor
import os
#if canImport(DeclaredAgeRange)
import DeclaredAgeRange
#endif

/// Asks iOS for the player's age range with Apple's Declared Age Range API, for the game's page
/// (apps/web/src/ageCheck.ts decides when: once per launch, after the first screen has drawn).
///
/// One method, `check`. It first asks iOS whether the player's region requires age assurance
/// (`isEligibleForAgeFeatures`, iOS 26.2 and later). Only if it does, it asks for the age range, with the age gates
/// 13, 16 and 18 (the bands Texas law names: under 13, 13 to 15, 16 to 17, 18 and over; iOS may use the region's own
/// gates instead). iOS shows its own sheet for that, or, in some regions, answers without one. Everywhere else, and
/// on iOS before 26.2, it asks nothing and shows nothing.
///
/// The answer goes back to the page and nowhere else: this file stores nothing, reads nothing else and sends nothing.
/// The age range is iOS's to give, from what the player or a parent told Apple. See docs/ios-app.md,
/// "The optional age check".
@objc(AgeRangePlugin)
class AgeRangePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "AgeRangePlugin"
    let jsName = "AgeRange"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "check", returnType: CAPPluginReturnPromise)
    ]

    private static let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "app", category: "age-check")

    @objc func check(_ call: CAPPluginCall) {
        #if canImport(DeclaredAgeRange)
        guard #available(iOS 26.2, *) else {
            AgeRangePlugin.log.notice("age check: not asked, iOS is older than 26.2")
            call.resolve(["status": "unavailable", "reason": "older-ios"])
            return
        }
        Task { @MainActor [weak self] in
            await self?.ask(call)
        }
        #else
        call.resolve(["status": "unavailable", "reason": "older-sdk"])
        #endif
    }

    #if canImport(DeclaredAgeRange)
    @available(iOS 26.2, *)
    @MainActor
    private func ask(_ call: CAPPluginCall) async {
        let service = AgeRangeService.shared
        do {
            guard try await service.isEligibleForAgeFeatures else {
                AgeRangePlugin.log.notice("age check: not asked, the region does not require it")
                call.resolve(["status": "not-required"])
                return
            }
            // Which duties apply (iOS 26.4 and later). Passed on for the page; the game acts on none of them yet.
            var features: [String] = []
            if #available(iOS 26.4, *), let required = try? await service.requiredRegulatoryFeatures {
                if required.contains(.declaredAgeRangeRequired) { features.append("age-range-required") }
                if required.contains(.significantAppChangeRequiresParentalConsent) { features.append("significant-change-parental-consent") }
                if required.contains(.significantAppChangeRequiresAdultNotification) { features.append("significant-change-adult-notification") }
            }
            guard let anchor = bridge?.viewController, anchor.view.window != nil else {
                AgeRangePlugin.log.notice("age check: not asked, the game is not on screen")
                call.resolve(["status": "unavailable", "reason": "not-on-screen"])
                return
            }
            AgeRangePlugin.log.notice("age check: asking iOS for the age range")
            let response = try await service.requestAgeRange(ageGates: 13, 16, 18, in: anchor)
            switch response {
            case .declinedSharing:
                call.resolve(["status": "declined", "features": features])
            case .sharing(let range):
                var answer: [String: Any] = ["status": "shared", "features": features]
                if let low = range.lowerBound { answer["lowerBound"] = low }
                if let high = range.upperBound { answer["upperBound"] = high }
                call.resolve(answer)
            @unknown default:
                call.resolve(["status": "unavailable", "reason": "unknown-answer", "features": features])
            }
        } catch let error as AgeRangeService.Error {
            AgeRangePlugin.log.notice("age check: iOS could not answer (\(String(describing: error), privacy: .public))")
            call.resolve(["status": "unavailable", "reason": AgeRangePlugin.reason(for: error)])
        } catch {
            AgeRangePlugin.log.notice("age check: iOS could not answer")
            call.resolve(["status": "unavailable", "reason": "error"])
        }
    }

    @available(iOS 26.2, *)
    private static func reason(for error: AgeRangeService.Error) -> String {
        switch error {
        case .notAvailable: return "not-available"
        case .invalidRequest: return "invalid-request"
        default: return "error"
        }
    }
    #endif
}
#endif
