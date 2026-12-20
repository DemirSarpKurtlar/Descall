import UIKit
import Capacitor
import UserNotifications
import Intents
import AVFoundation

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Idle audio first: nothing at launch may interrupt another app's audio or a
        // Picture in Picture video (the splash video starts right after this).
        Self.useIdleAudioSession()
        // 4.3 share extension: finish shares it left behind (offline queue, closed sheet), now
        // and every time the app comes to the front.
        ShareTransport.shared.resumeAll()
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            ShareTransport.shared.resumeAll()
        }
        Self.registerNotificationCategories()
        // PushKit + CallKit must exist before the first VoIP push is delivered,
        // which can be right after a background launch, before any web JS runs.
        DescallCallManager.shared.start()
        // 3.7.17: the Apple Watch app asks the API through this phone's session.
        DescallWatchBridge.shared.start()
        // 4.2: Siri / Shortcuts and the extensions read the session from the shared Keychain group.
        DescallSharedSessionSync.migrateIfNeeded()
        return true
    }

    /// .ambient (mixable, no activation) while Descall has no call: see
    /// DescallLaunchLogic.idleAudio. Calls and voice channels switch to
    /// .playAndRecord themselves when they start.
    static func useIdleAudioSession() {
        let session = AVAudioSession.sharedInstance()
        allowHapticsWhileRecording(session)
        let callActive = DescallCallManager.shared.hasActiveCall
        guard DescallLaunchLogic.idleAudio(currentCategory: session.category.rawValue, callActive: callActive) == .ambient else { return }
        do {
            try session.setCategory(.ambient, mode: .default, options: [])
        } catch {
            NSLog("[DescallAudio] idle category failed: \(error.localizedDescription)")
        }
    }

    /// By default iOS mutes every UIFeedbackGenerator while the audio session
    /// records (a call, a voice channel, a voice note), so every tap in a call went
    /// silent. The property is not a category change: it never touches WebKit's
    /// capture unit. Set at launch and again wherever the category is set.
    static func allowHapticsWhileRecording(_ session: AVAudioSession = AVAudioSession.sharedInstance()) {
        guard !session.allowHapticsAndSystemSoundsDuringRecording else { return }
        try? session.setAllowHapticsAndSystemSoundsDuringRecording(true)
    }

    /// INCOMING_CALL: Accept / Decline match the action ids handled by nativePush.js.
    /// MESSAGE (3.0.0, A4): rich message notifications. The content extension
    /// draws the thread, reactions and reply field; these are the menu actions
    /// under it. Lock-screen previews follow the iOS setting only.
    /// Titles follow the UI language (DescallNotifyLang.current); DescallNotifyPlugin.setUiLocale
    /// registers them again when it changes.
    static func registerNotificationCategories() {
        let strings = DescallNotifyStrings(lang: DescallNotifyLang.current())
        let accept = UNNotificationAction(identifier: "accept", title: strings.text("call.accept"), options: [.foreground])
        let decline = UNNotificationAction(identifier: "decline", title: strings.text("call.decline"), options: [.destructive, .foreground])
        let call = UNNotificationCategory(
            identifier: DescallNotify.callCategory,
            actions: [accept, decline],
            intentIdentifiers: [],
            options: []
        )
        let actions: [UNNotificationAction]
        if #available(iOS 15.0, *) {
            actions = [
                UNNotificationAction(identifier: DescallNotify.Action.read, title: strings.markRead, options: [],
                                     icon: UNNotificationActionIcon(templateImageName: "NotifyRead")),
                UNNotificationAction(identifier: DescallNotify.Action.mute, title: strings.mute, options: [],
                                     icon: UNNotificationActionIcon(systemImageName: "bell.slash")),
                UNNotificationAction(identifier: DescallNotify.Action.open, title: strings.openChat, options: [.foreground],
                                     icon: UNNotificationActionIcon(systemImageName: "message")),
            ]
        } else {
            actions = [
                UNNotificationAction(identifier: DescallNotify.Action.read, title: strings.markRead, options: []),
                UNNotificationAction(identifier: DescallNotify.Action.mute, title: strings.mute, options: []),
                UNNotificationAction(identifier: DescallNotify.Action.open, title: strings.openChat, options: [.foreground]),
            ]
        }
        let message = UNNotificationCategory(
            identifier: DescallNotify.messageCategory,
            actions: actions,
            intentIdentifiers: [INSendMessageIntentIdentifier],
            hiddenPreviewsBodyPlaceholder: strings.hiddenPreview,
            categorySummaryFormat: strings.summaryFormat,
            options: []
        )
        // Growth 3B people notifications: the friend's face comes from the Notification Service
        // Extension (Communication Notification); these are the buttons under it. All open the app.
        let join = UNNotificationAction(identifier: DescallNotify.Action.join, title: strings.text("people.join"), options: [.foreground])
        let quietJoin = UNNotificationAction(identifier: DescallNotify.Action.quietJoin, title: strings.text("people.quietJoin"), options: [.foreground])
        let reply = UNNotificationAction(identifier: DescallNotify.Action.reply, title: strings.text("people.reply"), options: [.foreground])
        let come = UNNotificationAction(identifier: DescallNotify.Action.come, title: strings.text("people.come"), options: [.foreground])
        let people = UNNotificationCategory(
            identifier: DescallNotify.peopleCategory,
            actions: [join, quietJoin, reply],
            intentIdentifiers: [INSendMessageIntentIdentifier],
            options: []
        )
        let peopleCall = UNNotificationCategory(
            identifier: DescallNotify.peopleCallCategory,
            actions: [come, reply],
            intentIdentifiers: [INSendMessageIntentIdentifier],
            options: []
        )
        let peopleNudge = UNNotificationCategory(
            identifier: DescallNotify.peopleNudgeCategory,
            actions: [reply],
            intentIdentifiers: [INSendMessageIntentIdentifier],
            options: []
        )
        // Server event reminders: both open the app, which goes to the channel or skips this
        // occurrence's reminders (PUT .../interest { skipThisTime: true }).
        let eventGo = UNNotificationAction(identifier: DescallNotify.Action.eventGo, title: strings.text("event.go"), options: [.foreground])
        let eventMute = UNNotificationAction(identifier: DescallNotify.Action.eventMute, title: strings.text("event.mute"), options: [.foreground])
        let serverEvent = UNNotificationCategory(
            identifier: DescallNotify.serverEventCategory,
            actions: [eventGo, eventMute],
            intentIdentifiers: [],
            options: []
        )
        // Aramayı devret: "Burada sürdür" opens the app, which takes the call with the push's
        // ticket; "Vazgeç" only dismisses (the other device's 30 s ask then keeps the call there).
        let handoffTake = UNNotificationAction(identifier: DescallNotify.Action.handoffTake, title: strings.text("handoff.take"), options: [.foreground])
        let handoffDecline = UNNotificationAction(identifier: DescallNotify.Action.handoffDecline, title: strings.text("handoff.decline"), options: [])
        let callHandoff = UNNotificationCategory(
            identifier: DescallNotify.callHandoffCategory,
            actions: [handoffTake, handoffDecline],
            intentIdentifiers: [],
            options: []
        )
        UNUserNotificationCenter.current().setNotificationCategories([call, message, people, peopleCall, peopleNudge, serverEvent, callHandoff])
    }

    /// 4.3 "Paylaş > Descall": the share extension's background transfers finished while the
    /// extension was gone. ShareTransport (compiled into the app too) takes the events, sends
    /// to the chats whose uploads are done, then calls the completion handler.
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
        guard identifier == ShareTransport.sessionId else { return completionHandler() }
        ShareTransport.shared.backgroundCompletion = completionHandler
        ShareTransport.shared.resumeAll()
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    /// iPhone runs portrait-only (the phone glass shell has no landscape layout)
    /// except while a call is on screen: DescallDisplay.setLandscapeAllowed lets
    /// a call or a shared screen turn sideways. iPad keeps every orientation
    /// (and Split View, which needs all four).
    static var allowPhoneLandscape = false

    func application(_ application: UIApplication,
                     supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        if UIDevice.current.userInterfaceIdiom == .pad { return .all }
        return Self.allowPhoneLandscape ? .allButUpsideDown : .portrait
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}
