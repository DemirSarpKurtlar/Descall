import Foundation

/// The iPhone keyboard vs the web app (Dec 2026, owner report: the message
/// capsule floated in the middle of the screen with the keys up, and after the
/// keys went away the app stayed at the keyboard-open height over a dark block).
///
/// Before: two systems moved the page for one keyboard. WKWebView's own
/// keyboard handling (interactive-widget=resizes-content in index.html) shrank
/// the layout viewport some time after keyboardWillShow, panned the page to the
/// caret, and on some iOS 26 builds never gave the height back (WebKit 301857;
/// content past the short layout viewport is not painted, so no CSS can fill
/// it). At the same time the bridge reported the keyboard overlap to the page,
/// which lifted the capsule by it. Whichever arrived second decided the frame:
/// lifted twice (capsule mid screen), not at all (behind the keys), or shifted
/// down by a stale pan.
///
/// Now, on iPhone, WebKit never hears about the keyboard (its observers are
/// removed: public NotificationCenter API, the same thing Capacitor's Keyboard
/// plugin does). The bridge is the one source, in one of two modes the page
/// picks (`descallKeyboard` message, src/hooks/useMobileKeyboard.js):
///  - overlay: the web view keeps its full frame; the page gets the overlap and
///    slides the glass composer on UIKit's own duration (the chat).
///  - resize: the web view's frame ends at the keyboard top, animated with the
///    keys; every sheet and form simply fits (the page still hears the
///    overlap, measured against the full height, so it lifts nothing twice).
///    A frame change always lays the page out again, so the height always
///    comes back when the frame is restored.
/// The scroll view never keeps an offset while the keys are up: the page is a
/// fixed shell and has nothing to scroll to.
///
/// Foundation only, so it runs in `swiftc` selftests (selftest/keyboard/main.swift).
enum DescallKeyboardLogic {
    enum Mode: String, Equatable {
        case overlay
        case resize
    }

    enum Phase: Equatable {
        case willShow, didShow, willChangeFrame, didChangeFrame, willHide, didHide

        var isHide: Bool { self == .willHide || self == .didHide }
    }

    /// Keyboard end frame and the web view's container, both in the container's
    /// coordinates (points). `minY` / `maxY` of the keyboard, `height` / `width`
    /// of the container.
    struct Geometry: Equatable {
        var keyboardMinX: Double
        var keyboardMaxX: Double
        var keyboardMinY: Double
        var keyboardMaxY: Double
        var containerWidth: Double
        var containerHeight: Double
    }

    /// Points of the container the keyboard covers from the bottom. 0 for a
    /// hide, an off-screen frame, or an iPad floating / undocked / split
    /// keyboard (it does not reach the bottom edge, so it pushes nothing up).
    static func overlap(_ g: Geometry?, phase: Phase) -> Double {
        guard !phase.isHide, let g, g.containerHeight > 0 else { return 0 }
        if g.keyboardMaxY < g.containerHeight - 1 { return 0 }
        if g.keyboardMaxX <= 0 || g.keyboardMinX >= g.containerWidth { return 0 }
        let top = max(0, g.keyboardMinY)
        let covered = g.containerHeight - top
        guard covered.isFinite, covered > 0 else { return 0 }
        return min(covered, g.containerHeight)
    }

    /// What the bridge does for one keyboard report.
    struct Plan: Equatable {
        /// Height the web view's frame should have (the container's height
        /// when nothing is taken off).
        var webViewHeight: Double
        /// Overlap sent to the page (`__descallNativeKeyboard(px, viewHeight, ms)`).
        var reportedInset: Int
        /// The full (container) height sent with it, in both modes: the page
        /// subtracts only the part of the overlap still inside its layout.
        var reportedViewHeight: Int
        /// Whether the keys are (going to be) up.
        var keyboardUp: Bool
    }

    /// Below this a "keyboard" is the hardware-keyboard shortcut bar or the
    /// predictive strip alone: nothing is resized, the overlap still goes to the
    /// page (it decides, src/lib/mobileViewport.js GAP_EDITING).
    static let minResizeOverlap: Double = 120

    static func plan(mode: Mode, overlap rawOverlap: Double, containerHeight: Double) -> Plan {
        let full = max(0, containerHeight)
        let overlap = min(max(0, rawOverlap.isFinite ? rawOverlap : 0), full)
        let up = overlap >= 1
        let inset = Int(overlap.rounded())
        let fullPx = Int(full.rounded())
        if mode == .resize && overlap >= minResizeOverlap {
            // The page still hears the overlap (it hides the tab bar, keeps
            // the shell height); measured against the full height, the part
            // the shorter frame already took off is never lifted again.
            return Plan(webViewHeight: max(1, full - overlap), reportedInset: inset, reportedViewHeight: fullPx, keyboardUp: up)
        }
        return Plan(webViewHeight: full, reportedInset: inset, reportedViewHeight: fullPx, keyboardUp: up)
    }

    /// The report the page gets (`window.__descallNativeKeyboard`, src/hooks/useMobileKeyboard.js):
    /// overlap, full height, UIKit's slide length and whether the bridge took the keyboard over
    /// from WebKit (iPhone). Only a detached report turns on the page's bridge paths (per-frame
    /// settle, relayout requests, the closed-keyboard drop, revealing the field in resize
    /// mode); iPad keeps WebKit's own handling and the page behaves as before the bridge.
    static func reportScript(px: Int, viewHeight: Int, ms: Int, detached: Bool) -> String {
        "window.__descallNativeKeyboard && window.__descallNativeKeyboard(\(px), \(viewHeight), \(max(0, ms)), \(detached ? "true" : "false"))"
    }

    /// The page's message (`webkit.messageHandlers.descallKeyboard.postMessage`).
    /// Unknown shapes change nothing.
    static func mode(fromMessage body: Any?) -> Mode? {
        if let s = body as? String { return Mode(rawValue: s) }
        if let d = body as? [String: Any], let s = d["mode"] as? String { return Mode(rawValue: s) }
        return nil
    }

    /// A scroll offset to put back to zero: the shell is fixed and WebKit,
    /// which does not know about the keys any more, has no reason to pan.
    static func shouldResetOffset(x: Double, y: Double, keyboardUp: Bool, recentlyHidden: Bool) -> Bool {
        guard keyboardUp || recentlyHidden else { return false }
        return abs(x) > 0.5 || abs(y) > 0.5
    }

    /// The layout viewport is still shorter than the web view (a WebKit build
    /// that kept its keyboard height): lay the page out again.
    static func layoutLeftShort(innerHeight: Double, webViewHeight: Double) -> Bool {
        guard innerHeight > 0, webViewHeight > 0 else { return false }
        return innerHeight < webViewHeight - 2
    }

    /// Whether a keyboard notification may plan the web view's frame. A keyboard
    /// of another app (`UIKeyboardIsLocalUserInfoKey` false: Split View, Slide
    /// Over) or of a controller presented over the web view (share sheet, mail
    /// composer) is not the page's: the frame stays and the page hears nothing.
    /// A hide is always honoured, so a frame can never stay short.
    static func honours(_ phase: Phase, isLocal: Bool, presenting: Bool) -> Bool {
        if phase.isHide { return true }
        return isLocal && !presenting
    }

    /// The page says no text field has focus (`{relayout: true, editing: false}`)
    /// while the bridge still believes the keys are up: a hide was missed and the
    /// short frame would stay. Dropped only after a second without any keyboard
    /// notification, so a keyboard on its way up is never taken down.
    static let staleKeyboardAfter: Double = 1.0

    static func keyboardUpIsStale(keyboardUp: Bool, pageEditing: Bool, secondsSinceKeyboardEvent: Double) -> Bool {
        guard keyboardUp, !pageEditing else { return false }
        return secondsSinceKeyboardEvent.isFinite && secondsSinceKeyboardEvent >= staleKeyboardAfter
    }

    /// The page's relayout message: `{relayout: true, editing: Bool}`. `editing`
    /// is nil for older pages (only `{relayout: true}`), which never clear a keyboard.
    static func relayout(fromMessage body: Any?) -> (relayout: Bool, editing: Bool?) {
        guard let d = body as? [String: Any], (d["relayout"] as? Bool) == true else { return (false, nil) }
        return (true, d["editing"] as? Bool)
    }

    /// The host changed height (rotation, split screen) while the keys are down:
    /// the page still has the old full height, which would read as a stuck
    /// keyboard (portrait 932 kept in landscape 430). Send the new one.
    static func needsHeightReport(lastReportedHeight: Int?, containerHeight: Double, keyboardUp: Bool) -> Bool {
        guard !keyboardUp, let last = lastReportedHeight, containerHeight > 0 else { return false }
        return Int(containerHeight.rounded()) != last
    }

    /// The native glass tab bar is a subview of the web view pinned to its bottom
    /// (flexibleTopMargin): a resize-mode frame would carry it up above the keys.
    /// It steps aside while the frame is short.
    static func tabBarCovered(plan: Plan, containerHeight: Double) -> Bool {
        plan.webViewHeight < max(0, containerHeight) - 0.5
    }

    /// Notifications that move the frame: the will-notifications carry the
    /// animation; a did-notification only repairs a frame that missed one.
    static func animates(_ phase: Phase) -> Bool {
        phase == .willShow || phase == .willChangeFrame || phase == .willHide
    }
}
