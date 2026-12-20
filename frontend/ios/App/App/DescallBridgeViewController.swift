import UIKit
import Capacitor
import WebKit
import AVFoundation
import ObjectiveC

class DescallBridgeViewController: CAPBridgeViewController {
    /// Native animated splash (DescallLaunchSplashView), kept over the WebView
    /// until the web app painted (see "Launch overlay" below).
    private var launchOverlay: UIView?
    /// True once index.html reports that the web boot splash (Aurora, same
    /// picture as the launch screen) has painted with its background decoded.
    private var webSplashPainted = false
    /// The web app painted (message or poll); the splash fades once its minimum passed.
    private var appPaintedReported = false
    private var launchOverlayShownAt: Date?
    /// Seconds the splash holds a painted app: the first-launch morph, else 0.
    private var launchOverlayMinimum: TimeInterval = 0
    /// Status-bar content colour. White by default (dark themes); the Liquid
    /// Glass light theme asks for black via DescallDisplay.setStatusBarStyle.
    private var statusBarDarkContent = false
    private var keyboardObservers: [NSObjectProtocol] = []
    /// Last keyboard report sent to the web app (overlap, web view height), so
    /// will/did pairs with the same end frame cost one JS call, not five.
    private var lastKeyboardReport: (px: Int, viewHeight: Int)?
    /// Set by the page (`descallKeyboard` message): overlay for the chat
    /// composer, resize for everything else (the default, every form fits).
    private var keyboardMode: DescallKeyboardLogic.Mode = .resize
    private var lastKeyboardGeometry: DescallKeyboardLogic.Geometry?
    private var keyboardUp = false
    private var keyboardHiddenAt: Date?
    /// Last keyboard notification of any kind (missed-hide check, DescallKeyboardLogic.keyboardUpIsStale).
    private var lastKeyboardEventAt: Date?
    private var webKitKeyboardDetached = false
    private var scrollOffsetObservation: NSKeyValueObservation?
    private var resettingScrollOffset = false
    static let keyboardHandler = "descallKeyboard"
    /// Spoiler (draft A): the composer reports a text selection (`{on, title}`), the system
    /// edit menu then gets a "Spoiler" item that wraps the selection (window.__descallSpoilerSelection).
    static let spoilerHandler = "descallSpoiler"
    fileprivate var spoilerMenuTitle: String?
    /// Frame the bridge gave the web view for the keyboard, with the container
    /// size it was planned for (a window layout pass may reset a root view).
    private var plannedWebViewFrame: (container: CGSize, frame: CGRect)?
    /// iOS 26 Liquid Glass tab bar over the WebView (DescallGlassTabBar).
    let glassTabBarPlugin = DescallGlassTabBarPlugin()
    /// The web view's UI delegate in front of Capacitor's (kept alive here: WKWebView
    /// holds its uiDelegate weakly). See DescallWebUIDelegate.
    private var webUIDelegate: DescallWebUIDelegate?

    override open func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        holdPlannedWebViewFrame()
        reportHeightIfHostChanged()
        glassTabBarPlugin.relayout()
        keepLaunchOverlayOnTop()
        #if DEBUG
        showGlassTabBarDemoIfAsked()
        DescallNotifyDemo.showIfAsked(in: view)
        DescallToastDemo.showIfAsked(in: view)
        #endif
    }

    #if DEBUG
    /// `-DescallGlassTabBarDemo` (Debug builds only): shows the native bar with
    /// the app's six tabs and sample badges, so CI can screenshot it on the
    /// iOS 26 simulator without signing in.
    private var glassTabBarDemoShown = false
    private func showGlassTabBarDemoIfAsked() {
        guard !glassTabBarDemoShown,
              ProcessInfo.processInfo.arguments.contains("-DescallGlassTabBarDemo"),
              view.window != nil else { return }
        glassTabBarDemoShown = true
        if #available(iOS 26.0, *) {
            let bar = DescallGlassTabBarView()
            bar.overrideUserInterfaceStyle = .dark
            bar.setItems([
                .init(id: "chat", title: "Sohbetler", symbol: "bubble.left.and.bubble.right.fill", badge: "3"),
                .init(id: "groups", title: "Gruplar", symbol: "person.3"),
                .init(id: "servers", title: "Sunucular", symbol: "server.rack"),
                .init(id: "friends", title: "Arkadaşlar", symbol: "person.badge.plus", badge: "1"),
                .init(id: "activity", title: "Aktivite", symbol: "bolt"),
                .init(id: "calls", title: "Aramalar", symbol: "phone"),
            ], selected: "chat")
            bar.attach(to: view)
        }
    }
    #endif

    override open func viewDidLoad() {
        super.viewDidLoad()
        installMediaCapturePolicy()
        // Back is the web app's own iOS edge swipe (useEdgeSwipeBack), which runs
        // the same back handler as each screen's ‹ button. WebKit's history swipe
        // would fire a second, unrelated back (history.back() / blank page) on the
        // same gesture — keep it off explicitly so only one mechanism exists.
        webView?.allowsBackForwardNavigationGestures = false
        // Link preview is a second long-press callout on top of the message menu.
        // Text selection itself is not a public WKWebView switch that can stay
        // off for chrome and on for the composer, so the web layer owns that
        // split (html.glass-ui user-select / touch-callout, plus selectstart).
        webView?.allowsLinkPreview = false
        // Keyboard.setAccessoryBarVisible({ isVisible: false }) — WKWebView has
        // no public switch, so the content view's inputAccessoryView (the
        // up/down arrows and checkmark) is cleared for every field.
        DescallFormAccessoryBar.hide()
        DispatchQueue.main.async { DescallFormAccessoryBar.hide() }
        observeKeyboardInset()
        showLaunchOverlay()
    }

    deinit {
        keyboardObservers.forEach { NotificationCenter.default.removeObserver($0) }
        scrollOffsetObservation?.invalidate()
    }

    /// Microphone / camera for getUserMedia: granted for the app's own page only,
    /// denied for any other origin or frame, never a WebKit prompt
    /// (DescallMediaCaptureLogic). Everything else still goes to Capacitor's
    /// delegate (alerts, confirm, prompt, new windows).
    private func installMediaCapturePolicy() {
        guard webUIDelegate == nil, let webView else { return }
        let apps = DescallMediaCaptureLogic.appOrigins(localURL: bridge?.config.localURL, serverURL: bridge?.config.serverURL)
        let proxy = DescallWebUIDelegate(base: webView.uiDelegate, appOrigins: apps)
        webUIDelegate = proxy
        webView.uiDelegate = proxy
    }

    // MARK: Spoiler item in the text edit menu (iOS 16+, responder chain buildMenu)

    override func buildMenu(with builder: UIMenuBuilder) {
        super.buildMenu(with: builder)
        guard #available(iOS 16.0, *), builder.system == .context, let title = spoilerMenuTitle else { return }
        let action = UIAction(title: title, image: UIImage(systemName: "eye.slash")) { [weak self] _ in
            self?.webView?.evaluateJavaScript("window.__descallSpoilerSelection && window.__descallSpoilerSelection()", completionHandler: nil)
        }
        builder.insertChild(UIMenu(title: "", options: .displayInline, children: [action]), atEndOfMenu: .standardEdit)
    }

    fileprivate func setSpoilerMenu(_ title: String?) {
        spoilerMenuTitle = title
    }

    // MARK: Keyboard (DescallKeyboardLogic)

    /// On iPhone WebKit never hears about the keyboard; the bridge is the one
    /// source (see DescallKeyboardLogic). iPad keeps WebKit's own handling
    /// (wide layouts, floating keyboards) and gets the same reports as before.
    private var detachesWebKitKeyboard: Bool { UIDevice.current.userInterfaceIdiom == .phone }

    private static let keyboardNotifications: [Notification.Name] = [
        UIResponder.keyboardWillChangeFrameNotification,
        UIResponder.keyboardDidChangeFrameNotification,
        UIResponder.keyboardWillShowNotification,
        UIResponder.keyboardDidShowNotification,
        UIResponder.keyboardWillHideNotification,
        UIResponder.keyboardDidHideNotification,
    ]

    private func observeKeyboardInset() {
        for name in Self.keyboardNotifications {
            let token = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] note in
                self?.keyboardChanged(note)
            }
            keyboardObservers.append(token)
        }
        if let controller = webView?.configuration.userContentController {
            controller.removeScriptMessageHandler(forName: Self.keyboardHandler)
            controller.add(DescallKeyboardMessageProxy(self), name: Self.keyboardHandler)
            controller.removeScriptMessageHandler(forName: Self.spoilerHandler)
            controller.add(DescallSpoilerMessageProxy(self), name: Self.spoilerHandler)
        }
        detachWebKitKeyboard()
        if let scrollView = webView?.scrollView {
            scrollOffsetObservation = scrollView.observe(\.contentOffset, options: [.new]) { [weak self] scrollView, _ in
                self?.holdScrollOffset(scrollView)
            }
        }
    }

    /// Removes WKWebView's own keyboard observers (public NotificationCenter
    /// API; Capacitor's Keyboard plugin does the same). Without them WebKit
    /// neither shrinks the layout viewport for the keys (which iOS 26 could
    /// leave short, WebKit 301857) nor pans the page to the caret.
    private func detachWebKitKeyboard() {
        guard detachesWebKitKeyboard, let webView else { return }
        for name in Self.keyboardNotifications {
            NotificationCenter.default.removeObserver(webView, name: name, object: nil)
        }
        webKitKeyboardDetached = true
    }

    /// The page picked how the next / current keyboard is handled.
    func setKeyboardMode(_ mode: DescallKeyboardLogic.Mode) {
        guard keyboardMode != mode else { return }
        keyboardMode = mode
        // Focus moved between the chat composer and a sheet while the keys
        // stay up: move the frame now, the keyboard sends nothing new.
        if keyboardUp { applyKeyboard(phase: .willChangeFrame, geometry: lastKeyboardGeometry, duration: 0.25, curve: 7) }
    }

    private func keyboardChanged(_ note: Notification) {
        let phase: DescallKeyboardLogic.Phase
        switch note.name {
        case UIResponder.keyboardWillShowNotification: phase = .willShow
        case UIResponder.keyboardDidShowNotification: phase = .didShow
        case UIResponder.keyboardWillHideNotification: phase = .willHide
        case UIResponder.keyboardDidHideNotification: phase = .didHide
        case UIResponder.keyboardDidChangeFrameNotification: phase = .didChangeFrame
        default: phase = .willChangeFrame
        }
        // Another app's keyboard (Split View, Slide Over) or one of a controller
        // presented over the web view is not the page's: no frame, no report.
        // Hides always go through. iPad keeps the reports it had before.
        if webKitKeyboardDetached {
            let isLocal = (note.userInfo?[UIResponder.keyboardIsLocalUserInfoKey] as? NSNumber)?.boolValue ?? true
            guard DescallKeyboardLogic.honours(phase, isLocal: isLocal, presenting: presentedViewController != nil) else { return }
        }
        lastKeyboardEventAt = Date()
        var geometry: DescallKeyboardLogic.Geometry?
        if let raw = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect, let host = keyboardHost {
            let frame = host.convert(raw, from: nil)
            geometry = DescallKeyboardLogic.Geometry(
                keyboardMinX: Double(frame.minX), keyboardMaxX: Double(frame.maxX),
                keyboardMinY: Double(frame.minY), keyboardMaxY: Double(frame.maxY),
                containerWidth: Double(host.bounds.width), containerHeight: Double(host.bounds.height)
            )
        }
        let duration = (note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double) ?? 0
        let curve = (note.userInfo?[UIResponder.keyboardAnimationCurveUserInfoKey] as? NSNumber)?.uintValue ?? 7
        applyKeyboard(phase: phase, geometry: geometry, duration: duration, curve: curve)
        if phase == .didHide {
            // Nothing may stay panned once the keys are gone.
            if let scrollView = webView?.scrollView, scrollView.contentOffset != .zero {
                scrollView.setContentOffset(.zero, animated: false)
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak self] in
                self?.restoreLayoutIfKeyboardLeftItShort()
            }
        }
    }

    /// The space the web view may fill: the window (the web view is the
    /// controller's root view, so its own frame is what changes).
    private var keyboardHost: UIView? { webView?.window ?? webView?.superview }

    private func applyKeyboard(phase: DescallKeyboardLogic.Phase, geometry: DescallKeyboardLogic.Geometry?, duration: Double, curve: UInt) {
        guard let webView else { return }
        if phase.isHide { lastKeyboardGeometry = nil } else if let geometry { lastKeyboardGeometry = geometry }
        let host = keyboardHost
        let containerHeight = Double(host?.bounds.height ?? webView.bounds.height)
        let overlap = DescallKeyboardLogic.overlap(phase.isHide ? nil : (geometry ?? lastKeyboardGeometry), phase: phase)
        let mode: DescallKeyboardLogic.Mode = webKitKeyboardDetached ? keyboardMode : .overlay
        let plan = DescallKeyboardLogic.plan(mode: mode, overlap: overlap, containerHeight: containerHeight)
        let wasUp = keyboardUp
        keyboardUp = plan.keyboardUp
        if wasUp && !keyboardUp { keyboardHiddenAt = Date() }

        if webKitKeyboardDetached, let host {
            let target = CGRect(x: host.bounds.minX, y: host.bounds.minY, width: host.bounds.width, height: CGFloat(plan.webViewHeight))
            plannedWebViewFrame = keyboardUp ? (host.bounds.size, target) : nil
            // The native glass tab bar rides on the web view's bottom edge: it steps
            // aside before a short frame carries it up over the keys, and comes back
            // once the frame is full again. The window shows under the translucent
            // keys in the space the frame gave up: paint it like the page.
            let covered = DescallKeyboardLogic.tabBarCovered(plan: plan, containerHeight: containerHeight)
            if covered { syncWindowBackground() }
            glassTabBarPlugin.setKeyboardCovering(covered, duration: duration)
            if webView.frame != target {
                if DescallKeyboardLogic.animates(phase), duration > 0 {
                    UIView.animate(withDuration: duration, delay: 0, options: [UIView.AnimationOptions(rawValue: curve << 16), .beginFromCurrentState]) {
                        webView.frame = target
                    }
                } else {
                    webView.frame = target
                }
            }
        }
        holdScrollOffset(webView.scrollView)

        let px = plan.reportedInset
        let viewHeight = plan.reportedViewHeight
        if let last = lastKeyboardReport, last.px == px, last.viewHeight == viewHeight { return }
        lastKeyboardReport = (px, viewHeight)
        // UIKit's slide length, so the composer moves with the keys, not ahead.
        let ms = max(0, Int((duration * 1000).rounded()))
        let js = DescallKeyboardLogic.reportScript(px: px, viewHeight: viewHeight, ms: ms, detached: webKitKeyboardDetached)
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    /// A layout pass of the window put the root view (the web view) back to
    /// full size while the keys are up in resize mode: keep the planned frame.
    private func holdPlannedWebViewFrame() {
        guard webKitKeyboardDetached, keyboardUp, let planned = plannedWebViewFrame,
              let webView, let host = keyboardHost else { return }
        guard host.bounds.size == planned.container, webView.frame != planned.frame else { return }
        webView.frame = planned.frame
    }

    /// The chat shell is fixed: while the keys are up (and just after) nothing
    /// may leave the web view's scroll view panned.
    private func holdScrollOffset(_ scrollView: UIScrollView) {
        // Both modes: WebKit no longer hears about the keys, so nothing in it has a
        // reason to pan the root scroll view (resize mode reveals the field by
        // scrolling the page's own scroller, useMobileKeyboard revealFocusedField).
        guard !resettingScrollOffset, webKitKeyboardDetached else { return }
        let recent = keyboardHiddenAt.map { Date().timeIntervalSince($0) < 0.8 } ?? false
        let offset = scrollView.contentOffset
        guard DescallKeyboardLogic.shouldResetOffset(x: Double(offset.x), y: Double(offset.y), keyboardUp: keyboardUp, recentlyHidden: recent) else { return }
        resettingScrollOffset = true
        scrollView.setContentOffset(.zero, animated: false)
        resettingScrollOffset = false
    }

    /// Safety net: a WebKit build that still kept a keyboard-short layout
    /// viewport (iPad, or a page message `{relayout: true}` from
    /// useMobileKeyboard). A one-point frame change makes WebKit lay the page
    /// out again at the web view's height.
    /// The page's `{relayout: true, editing: false}`: no text field has focus. When
    /// the bridge still believes the keys are up but nothing about them arrived for
    /// a second, a hide was missed: give the full frame back, then relayout.
    func pageRequestedRelayout(editing: Bool?) {
        if webKitKeyboardDetached, let editing {
            let since = lastKeyboardEventAt.map { Date().timeIntervalSince($0) } ?? .infinity
            if DescallKeyboardLogic.keyboardUpIsStale(keyboardUp: keyboardUp, pageEditing: editing, secondsSinceKeyboardEvent: since) {
                applyKeyboard(phase: .willHide, geometry: nil, duration: 0.25, curve: 7)
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
                    self?.restoreLayoutIfKeyboardLeftItShort()
                }
                return
            }
        }
        restoreLayoutIfKeyboardLeftItShort()
    }

    /// Rotation / split screen with the keys down: the page still has the old full
    /// height (portrait 932 kept in landscape 430 reads as a stuck keyboard).
    private func reportHeightIfHostChanged() {
        guard webKitKeyboardDetached, let host = keyboardHost else { return }
        guard DescallKeyboardLogic.needsHeightReport(lastReportedHeight: lastKeyboardReport?.viewHeight,
                                                     containerHeight: Double(host.bounds.height),
                                                     keyboardUp: keyboardUp) else { return }
        applyKeyboard(phase: .didHide, geometry: nil, duration: 0, curve: 7)
    }

    /// Window colour = the page's own background (WKWebView's under-page colour,
    /// iOS 15+), so the strip under the translucent keys is never black.
    func syncWindowBackground() {
        guard let webView, let window = webView.window else { return }
        let color = webView.underPageBackgroundColor
        if window.backgroundColor != color { window.backgroundColor = color }
    }

    func restoreLayoutIfKeyboardLeftItShort() {
        guard let webView, !keyboardUp else { return }
        webView.evaluateJavaScript("window.innerHeight") { [weak self] value, _ in
            guard let self, let webView = self.webView, !self.keyboardUp else { return }
            guard let inner = (value as? NSNumber)?.doubleValue else { return }
            guard DescallKeyboardLogic.layoutLeftShort(innerHeight: inner, webViewHeight: Double(webView.bounds.height)) else { return }
            let frame = webView.frame
            webView.frame = CGRect(x: frame.minX, y: frame.minY, width: frame.width, height: frame.height - 1)
            webView.layoutIfNeeded()
            webView.frame = frame
            webView.setNeedsLayout()
            webView.layoutIfNeeded()
            if webView.scrollView.contentOffset != .zero {
                webView.scrollView.setContentOffset(.zero, animated: false)
            }
        }
    }

    override open func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        // WKContentView can load after the first viewDidLoad attempt.
        DescallFormAccessoryBar.hide()
        detachWebKitKeyboard()
        syncWindowBackground()
    }

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(CallKeepAlivePlugin())
        bridge?.registerPluginInstance(AppleSignInPlugin())
        bridge?.registerPluginInstance(DescallCallKitPlugin())
        bridge?.registerPluginInstance(DescallDisplayPlugin())
        // Descall+ 2.0 in-app purchases (StoreKit 2): src/plus2/storeKit.js.
        bridge?.registerPluginInstance(DescallStorePlugin())
        bridge?.registerPluginInstance(glassTabBarPlugin)
        bridge?.registerPluginInstance(DescallKeychainPlugin())
        bridge?.registerPluginInstance(DescallNotifyPlugin())
        bridge?.registerPluginInstance(DescallToastPlugin())
        bridge?.registerPluginInstance(DescallDeepLinkPlugin())
        bridge?.registerPluginInstance(DescallScreenBroadcastPlugin())
        bridge?.registerPluginInstance(DescallWidgetsPlugin())
        bridge?.registerPluginInstance(DescallIntentsPlugin())
        bridge?.registerPluginInstance(DescallPasskeyPlugin())
        // "Google ile devam et" through descall.com in ASWebAuthenticationSession (Dec 2026).
        bridge?.registerPluginInstance(DescallGoogleSignInPlugin())
        // After Capacitor set its notification delegate (3.0.0, A4).
        DescallNotificationDelegateProxy.install()
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        statusBarDarkContent ? .darkContent : .lightContent
    }

    func setStatusBarContent(dark: Bool) {
        // The theme changed (the page sets the status bar style with it): the
        // window under the keys follows the page's background.
        DispatchQueue.main.async { [weak self] in self?.syncWindowBackground() }
        guard statusBarDarkContent != dark else { return }
        statusBarDarkContent = dark
        setNeedsStatusBarAppearanceUpdate()
    }

    /// Phone call pill "Ada" (DescallDisplay.setCallIsland): status bar hidden while
    /// its panel / event bubble covers it; scroll-to-top off while the pill is up.
    private var callIslandHidesStatusBar = false

    override var prefersStatusBarHidden: Bool {
        callIslandHidesStatusBar
    }

    override var preferredStatusBarUpdateAnimation: UIStatusBarAnimation {
        .fade
    }

    func setCallIsland(statusBarHidden: Bool, scrollsToTop: Bool) {
        webView?.scrollView.scrollsToTop = scrollsToTop
        guard callIslandHidesStatusBar != statusBarHidden else { return }
        callIslandHidesStatusBar = statusBarHidden
        UIView.animate(withDuration: 0.2) {
            self.setNeedsStatusBarAppearanceUpdate()
        }
    }
}

// MARK: - Media capture permission (4.2.1)

/// WKUIDelegate in front of Capacitor's WebViewDelegationHandler. It answers the
/// media capture question itself (DescallMediaCaptureLogic: the app's own origin
/// only, never `.prompt`) and forwards every other UIDelegate call to Capacitor's
/// handler. WebKit reads which delegate methods exist when uiDelegate is set, so
/// `responds(to:)` reports the base's methods too and `forwardingTarget(for:)`
/// sends those calls on.
final class DescallWebUIDelegate: NSObject, WKUIDelegate {
    private let base: WKUIDelegate?
    private let appOrigins: [DescallMediaCaptureLogic.Origin]

    init(base: WKUIDelegate?, appOrigins: [DescallMediaCaptureLogic.Origin]) {
        self.base = base
        self.appOrigins = appOrigins
        super.init()
    }

    override func responds(to aSelector: Selector!) -> Bool {
        if super.responds(to: aSelector) { return true }
        return base?.responds(to: aSelector) ?? false
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        if let base, base.responds(to: aSelector) { return base }
        return super.forwardingTarget(for: aSelector)
    }

    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        let request = DescallMediaCaptureLogic.Origin(scheme: origin.protocol, host: origin.host, port: origin.port)
        let fo = frame.securityOrigin
        let caller = DescallMediaCaptureLogic.Origin(scheme: fo.protocol, host: fo.host, port: fo.port)
        let decision = DescallMediaCaptureLogic.decision(request: request, frame: caller, allowed: appOrigins)
        decisionHandler(decision == .grant ? .grant : .deny)
    }
}

/// Weak proxy for the page's keyboard messages (src/hooks/useMobileKeyboard.js):
/// `{mode: "overlay" | "resize"}` and `{relayout: true}`.
final class DescallKeyboardMessageProxy: NSObject, WKScriptMessageHandler {
    weak var target: DescallBridgeViewController?
    init(_ target: DescallBridgeViewController) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let relayout = DescallKeyboardLogic.relayout(fromMessage: message.body)
        if relayout.relayout {
            target?.pageRequestedRelayout(editing: relayout.editing)
            return
        }
        if let mode = DescallKeyboardLogic.mode(fromMessage: message.body) {
            target?.setKeyboardMode(mode)
        }
    }
}

/// Weak proxy for the composer's selection reports (components/chat/spoiler/ComposerFormat.jsx):
/// `{on: true, title: "Spoiler"}` while the field has a selection, `{on: false}` after.
final class DescallSpoilerMessageProxy: NSObject, WKScriptMessageHandler {
    weak var target: DescallBridgeViewController?
    init(_ target: DescallBridgeViewController) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        let on = body["on"] as? Bool ?? false
        let raw = (body["title"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let title = raw.isEmpty ? "Spoiler" : String(raw.prefix(24))
        target?.setSpoilerMenu(on ? title : nil)
    }
}

// MARK: - Launch overlay (3.7.29: animated splash)

/// LaunchScreen.storyboard color (SplashBackground: light #F4F4F6, dark #1E2029),
/// the exact background of the splash videos, so launch → video is one picture.
let descallSplashBaseColor = UIColor(named: "SplashBackground")
    ?? UIColor(red: 30 / 255, green: 32 / 255, blue: 41 / 255, alpha: 1)

/// Weak proxy so WKUserContentController does not retain the view controller.
final class DescallSplashMessageProxy: NSObject, WKScriptMessageHandler {
    weak var target: DescallBridgeViewController?
    init(_ target: DescallBridgeViewController) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        // 1: index.html's Aurora splash painted. 2: the app painted and the web boot
        // splash is gone (AppBootSkeleton / index.html): the native splash may go now.
        if (message.body as? NSNumber)?.intValue == 2 {
            target?.webAppDidPaint()
        } else {
            target?.webSplashDidPaint()
        }
    }
}

/// The launch screen is a plain SplashBackground color. Over the WebView the
/// native splash shows the Konsept 2 logo and fades into the app as soon as
/// index.html removed its #boot-splash (the app painted). The one-shot logo
/// animation (light or dark MP4, same background, 2x speed) plays only on the
/// first launch of a build; every other launch shows its finished last frame
/// and leaves as soon as the app is up (DescallLaunchLogic). Reduce Motion:
/// the still frame. Fallback: 8 s. The video is silent and plays under the
/// .ambient category, so another app's audio or Picture in Picture video goes on.
extension DescallBridgeViewController {
    static let splashPaintedHandler = "descallSplashPainted"
    /// Build ("4.2.3 (412)") whose first launch already played the logo animation.
    static let splashAnimatedBuildKey = "DescallLaunchSplashAnimatedBuild"

    private func showLaunchOverlay() {
        view?.backgroundColor = descallSplashBaseColor
        webView?.backgroundColor = descallSplashBaseColor
        webView?.scrollView.backgroundColor = descallSplashBaseColor
        guard launchOverlay == nil, let host = view else { return }
        let dark = UIScreen.main.traitCollection.userInterfaceStyle != .light
        let splash = DescallLaunchSplashView(frame: host.bounds, dark: dark)
        splash.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        splash.layer.zPosition = 10_000
        host.addSubview(splash)
        launchOverlay = splash

        if let controller = webView?.configuration.userContentController {
            controller.removeScriptMessageHandler(forName: Self.splashPaintedHandler)
            controller.add(DescallSplashMessageProxy(self), name: Self.splashPaintedHandler)
        }
        let defaults = UserDefaults.standard
        let info = Bundle.main.infoDictionary
        let build = "\(info?["CFBundleShortVersionString"] as? String ?? "") (\(info?["CFBundleVersion"] as? String ?? ""))"
        let mode = DescallLaunchLogic.splashMode(
            reduceMotion: UIAccessibility.isReduceMotionEnabled,
            hasVideo: splash.hasVideo,
            build: build,
            lastAnimatedBuild: defaults.string(forKey: Self.splashAnimatedBuildKey)
        )
        if mode == .animated { defaults.set(build, forKey: Self.splashAnimatedBuildKey) }
        // Idle audio again right before the video (DescallLaunchLogic.idleAudio).
        AppDelegate.useIdleAudioSession()
        launchOverlayShownAt = Date()
        launchOverlayMinimum = splash.start(mode: mode)
        pollAppPainted()
        // Never leave the splash up if the page load stalls or fails.
        DispatchQueue.main.asyncAfter(deadline: .now() + DescallLaunchLogic.fallback) { [weak self] in
            self?.hideLaunchOverlay()
        }
    }

    func webAppDidPaint() {
        appPaintedReported = true
        maybeHideLaunchOverlay()
    }

    private func maybeHideLaunchOverlay() {
        guard launchOverlay != nil else { return }
        let elapsed = Date().timeIntervalSince(launchOverlayShownAt ?? Date())
        if DescallLaunchLogic.shouldHide(elapsed: elapsed, appPainted: appPaintedReported, minimum: launchOverlayMinimum) {
            hideLaunchOverlay()
        } else if appPaintedReported {
            // Painted during the first-launch animation: fade when the morph ends.
            let wait = max(0.02, launchOverlayMinimum - elapsed)
            DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in self?.maybeHideLaunchOverlay() }
        }
    }

    /// Re-raises the launch splash over anything added later (the Liquid
    /// Glass tab bar brings itself to front). Returns true while it is up.
    @discardableResult
    func keepLaunchOverlayOnTop() -> Bool {
        guard let overlay = launchOverlay else { return false }
        overlay.superview?.bringSubviewToFront(overlay)
        return true
    }

    func webSplashDidPaint() {
        webSplashPainted = true
    }

    /// Leave as soon as the web boot splash is gone (the page also posts
    /// descallSplashPainted(2) then; this poll is the fallback).
    private func pollAppPainted() {
        guard launchOverlay != nil else { return }
        let elapsed = Date().timeIntervalSince(launchOverlayShownAt ?? Date())
        if elapsed >= DescallLaunchLogic.fallback {
            hideLaunchOverlay()
            return
        }
        let js = "(function(){var r=document.getElementById('root');return document.getElementById('boot-splash')||!r||!r.firstElementChild?0:1})()"
        webView?.evaluateJavaScript(js) { [weak self] result, _ in
            guard let self = self, self.launchOverlay != nil else { return }
            if (result as? NSNumber)?.intValue == 1 {
                self.appPaintedReported = true
                self.maybeHideLaunchOverlay()
                if self.launchOverlay == nil { return }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + DescallLaunchLogic.pollInterval) { [weak self] in
                self?.pollAppPainted()
            }
        }
    }

    private func hideLaunchOverlay() {
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: Self.splashPaintedHandler)
        guard let overlay = launchOverlay else { return }
        launchOverlay = nil
        UIView.animate(
            withDuration: DescallLaunchLogic.fadeDuration,
            delay: 0,
            options: [.curveEaseInOut, .beginFromCurrentState],
            animations: { overlay.alpha = 0 },
            completion: { _ in
                (overlay as? DescallLaunchSplashView)?.stop()
                overlay.removeFromSuperview()
                self.glassTabBarPlugin.revealAfterLaunchSplash()
            }
        )
    }
}

/// Native splash: SplashBackground + the one-shot video, then the loop, or
/// (warm starts, Reduce Motion) the finished last frame, still.
/// Videos ship as data assets (Assets.xcassets/SplashVideo-*.dataset) and are
/// written once to the temporary directory, because AVPlayer needs a file URL.
/// The still frame is cut from the video once and cached as a PNG.
final class DescallLaunchSplashView: UIView {
    private let dark: Bool
    private let oneShotLayer = AVPlayerLayer()
    private let loopLayer = AVPlayerLayer()
    private var oneShotPlayer: AVPlayer?
    private var loopPlayer: AVQueuePlayer?
    private var looper: AVPlayerLooper?
    private var endObserver: NSObjectProtocol?
    private var finished = false
    private var stillLayer: CALayer?
    private lazy var oneShotURL: URL? = videoURL("oneshot")
    var hasVideo: Bool { oneShotURL != nil }

    init(frame: CGRect, dark: Bool) {
        self.dark = dark
        super.init(frame: frame)
        backgroundColor = descallSplashBaseColor
        isUserInteractionEnabled = false
        accessibilityElementsHidden = true
        for l in [loopLayer, oneShotLayer] {
            l.videoGravity = .resizeAspectFill
            l.frame = bounds
            layer.addSublayer(l)
        }
    }

    required init?(coder: NSCoder) { nil }

    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        oneShotLayer.frame = bounds
        loopLayer.frame = bounds
        stillLayer?.frame = bounds
        CATransaction.commit()
    }

    private func videoURL(_ kind: String) -> URL? {
        let name = "SplashVideo-\(kind)-\(dark ? "dark" : "light")"
        guard let asset = NSDataAsset(name: name) else { return nil }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("descall-\(name)-\(asset.data.count).mp4")
        if !FileManager.default.fileExists(atPath: url.path) {
            do { try asset.data.write(to: url, options: .atomic) } catch { return nil }
        }
        return url
    }

    /// Starts the splash; returns how long it holds a painted app (seconds).
    func start(mode: DescallLaunchLogic.SplashMode) -> TimeInterval {
        guard mode == .animated, let oneShot = oneShotURL else {
            showStill()
            return 0
        }
        // The loop waits, prerolled, under the one-shot so the switch has no gap.
        if let loop = videoURL("loop") {
            let player = AVQueuePlayer()
            player.isMuted = true
            player.preventsDisplaySleepDuringVideoPlayback = false
            looper = AVPlayerLooper(player: player, templateItem: AVPlayerItem(url: loop))
            loopLayer.player = player
            loopPlayer = player
        }
        let item = AVPlayerItem(url: oneShot)
        let player = AVPlayer(playerItem: item)
        player.isMuted = true
        player.preventsDisplaySleepDuringVideoPlayback = false
        player.actionAtItemEnd = .pause
        oneShotLayer.player = player
        oneShotPlayer = player
        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main
        ) { [weak self] _ in self?.finishOneShot() }
        player.playImmediately(atRate: DescallLaunchLogic.animationRate)
        return DescallLaunchLogic.animatedLength(oneShotSeconds: item.asset.duration.seconds)
    }

    private func finishOneShot() {
        guard !finished else { return }
        finished = true
        if let loop = loopPlayer {
            loop.play()
            // One loop frame later, drop the paused one-shot on top.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
                self?.oneShotLayer.isHidden = true
            }
        }
        // Next launches show the still: cut it now, off the main thread.
        let url = oneShotURL
        let cache = stillCacheURL
        DispatchQueue.global(qos: .utility).async {
            guard let url, let cache, !FileManager.default.fileExists(atPath: cache.path),
                  let image = Self.lastFrame(of: url) else { return }
            try? UIImage(cgImage: image).pngData()?.write(to: cache, options: .atomic)
        }
    }

    /// Caches/descall-splash-still-<dark|light>-<video bytes>.png
    private var stillCacheURL: URL? {
        guard let video = oneShotURL,
              let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return nil }
        let size = (try? video.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        return dir.appendingPathComponent("descall-splash-still-\(dark ? "dark" : "light")-\(size).png")
    }

    private static func lastFrame(of url: URL) -> CGImage? {
        let asset = AVURLAsset(url: url)
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        let time = CMTimeSubtract(asset.duration, CMTime(value: 1, timescale: 30))
        return try? generator.copyCGImage(at: time, actualTime: nil)
    }

    /// The last frame of the one-shot (the finished logo tile): the cached PNG,
    /// else cut from the video now.
    private func showStill() {
        var image: CGImage?
        if let cache = stillCacheURL, let png = UIImage(contentsOfFile: cache.path) {
            image = png.cgImage
        } else if let url = oneShotURL {
            image = Self.lastFrame(of: url)
            if let image, let cache = stillCacheURL {
                DispatchQueue.global(qos: .utility).async {
                    try? UIImage(cgImage: image).pngData()?.write(to: cache, options: .atomic)
                }
            }
        }
        guard let image else { return }
        let still = CALayer()
        still.frame = bounds
        still.contents = image
        still.contentsGravity = .resizeAspectFill
        still.masksToBounds = true
        layer.addSublayer(still)
        stillLayer = still
    }

    func stop() {
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        endObserver = nil
        oneShotPlayer?.pause()
        loopPlayer?.pause()
        looper?.disableLooping()
        oneShotLayer.player = nil
        loopLayer.player = nil
    }
}

/// Hides the iPhone form accessory bar (‹ › ✓) for the whole Capacitor shell.
enum DescallFormAccessoryBar {
    private static var swizzled = false
    private static var observing = false

    static func hide() {
        swizzleIfPossible()
        observeKeyboard()
        stripAccessory(passes: 4)
    }

    /// Replace WKContentView's own getter. An inherited UIView method must not
    /// count — that set a "done" flag before WebKit's real implementation loaded.
    private static func swizzleIfPossible() {
        if swizzled { return }
        let selector = NSSelectorFromString("inputAccessoryView")
        guard let cls: AnyClass = NSClassFromString("WKContentView"),
              implements(cls, selector),
              let method = class_getInstanceMethod(cls, selector)
        else { return }
        let block: @convention(block) (AnyObject) -> UIView? = { _ in nil }
        method_setImplementation(method, imp_implementationWithBlock(block))
        swizzled = true
    }

    private static func implements(_ cls: AnyClass, _ selector: Selector) -> Bool {
        var count: UInt32 = 0
        guard let methods = class_copyMethodList(cls, &count) else { return false }
        defer { free(UnsafeMutableRawPointer(methods)) }
        for index in 0..<Int(count) where method_getName(methods[index]) == selector {
            return true
        }
        return false
    }

    private static func observeKeyboard() {
        if observing { return }
        observing = true
        let names: [Notification.Name] = [
            UIResponder.keyboardWillShowNotification,
            UIResponder.keyboardDidShowNotification,
            UIResponder.keyboardWillChangeFrameNotification,
        ]
        for name in names {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in
                swizzleIfPossible()
                stripAccessory(passes: 8)
            }
        }
    }

    /// The bar is WKFormAccessoryView, drawn over the bottom of the web view
    /// even when the getter swizzle misses. Hide that view only.
    private static func stripAccessory(passes: Int) {
        for window in everyWindow() {
            hideFormAccessory(in: window, depth: 0)
        }
        guard passes > 0 else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.04) {
            stripAccessory(passes: passes - 1)
        }
    }

    private static func everyWindow() -> [UIWindow] {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }
    }

    private static func hideFormAccessory(in view: UIView, depth: Int) {
        if depth > 14 { return }
        let name = NSStringFromClass(type(of: view))
        if name.contains("FormAccessory") {
            view.isHidden = true
            view.alpha = 0
            view.isUserInteractionEnabled = false
        }
        for child in view.subviews {
            hideFormAccessory(in: child, depth: depth + 1)
        }
    }
}

/// Owns the single web bridge view controller.
///
/// Normally SceneDelegate creates it when the window scene connects. When a
/// VoIP push launches the app in the background and no scene is connected,
/// the bridge is loaded early so the web app (socket + WebRTC) can start
/// while CallKit rings; the scene adopts that same controller later.
enum DescallBridgeHost {
    private static var preloaded: DescallBridgeViewController?

    static func takeOrCreate() -> DescallBridgeViewController {
        if let vc = preloaded {
            preloaded = nil
            return vc
        }
        return DescallBridgeViewController()
    }

    static func preloadIfNoScene() {
        guard preloaded == nil, UIApplication.shared.connectedScenes.isEmpty else { return }
        let vc = DescallBridgeViewController()
        vc.loadViewIfNeeded()
        preloaded = vc
    }
}
