import Foundation
import Capacitor
import AuthenticationServices

/// "Google ile devam et" in the iPhone app (Dec 2026), exposed to JS as `DescallGoogleSignIn`
/// (src/lib/googleAppHandoff.js). Google sign-in cannot run in the WKWebView
/// (capacitor://localhost is not a Google origin, and Google refuses embedded web views), so the
/// sign-in runs on https://descall.com/app/google-signin in an ASWebAuthenticationSession. That
/// page ends at descall://auth/google?code=… (or ?error=…); the session hands that address to
/// its completion only, the app trades the code (with its PKCE verifier) for the Google
/// credential (backend lib/googleHandoff.js).
///
///   start({ url }) -> { url }   url must be https://descall.com/app/google-signin…;
///                               resolves with the descall://auth/google… callback address
///   cancel()
///
/// Rejects with codes: canceled (the person closed the sheet), busy, invalid_url, failed.
@objc(DescallGoogleSignInPlugin)
public class DescallGoogleSignInPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "DescallGoogleSignInPlugin"
    public let jsName = "DescallGoogleSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
    ]

    private static let callbackScheme = "descall"
    private var pendingCall: CAPPluginCall?
    private var session: ASWebAuthenticationSession?

    /// Only Descall's own sign-in page opens here: this is not a general browser.
    static func isAllowedStartURL(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", let host = url.host?.lowercased() else { return false }
        guard host == "descall.com" || host == "www.descall.com" else { return false }
        return url.path == "/app/google-signin" || url.path == "/app/google-signin/"
    }

    @objc func start(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw), Self.isAllowedStartURL(url) else {
            call.reject("Unexpected sign-in address.", "invalid_url")
            return
        }
        DispatchQueue.main.async {
            if self.pendingCall != nil {
                call.reject("Google sign-in is already open.", "busy")
                return
            }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: Self.callbackScheme) { [weak self] callbackURL, error in
                DispatchQueue.main.async {
                    self?.finish(callbackURL: callbackURL, error: error)
                }
            }
            session.presentationContextProvider = self
            // Safari's own Google sign-in is reused (no password typed again when the person
            // is already signed in to Google in Safari).
            session.prefersEphemeralWebBrowserSession = false
            self.pendingCall = call
            self.session = session
            if !session.start() {
                self.pendingCall = nil
                self.session = nil
                call.reject("Google sign-in could not open.", "failed")
            }
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.session?.cancel()
            if let pending = self.pendingCall {
                self.pendingCall = nil
                pending.reject("Google sign-in was canceled.", "canceled")
            }
            self.session = nil
            call.resolve()
        }
    }

    private func finish(callbackURL: URL?, error: Error?) {
        guard let call = pendingCall else { return }
        pendingCall = nil
        session = nil
        if let error = error {
            if let authError = error as? ASWebAuthenticationSessionError, authError.code == .canceledLogin {
                call.reject("Google sign-in was canceled.", "canceled")
                return
            }
            call.reject(error.localizedDescription, "failed")
            return
        }
        guard let callbackURL = callbackURL, callbackURL.scheme?.lowercased() == Self.callbackScheme else {
            call.reject("Google sign-in did not finish.", "failed")
            return
        }
        call.resolve(["url": callbackURL.absoluteString])
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return self.bridge?.webView?.window ?? ASPresentationAnchor()
    }
}
