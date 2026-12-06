//! The app's own second check on plugin commands.
//!
//! App commands go through `main.rs` `guarded()` (per-window policy + an exact, portless
//! origin). Plugin commands never reach that handler: Tauri runs them after its capability
//! check only, and its "local origin" test ignores the port. [`Guarded`] wraps a plugin and
//! asks the same two questions before the plugin's own handler runs
//! (descall_shell::ipc_policy::plugin_allowed, origin_allows_ipc); everything else (setup,
//! init scripts, window / webview hooks, navigation, events) is passed through unchanged.
//! Tauri's core plugins (events, window buttons, dragging) are built in and cannot be wrapped;
//! the capabilities keep those to listen / drag / window buttons.

use serde_json::Value as JsonValue;
use tauri::ipc::Invoke;
use tauri::plugin::Plugin;
use tauri::webview::PageLoadPayload;
use tauri::{AppHandle, RunEvent, Runtime, Url, Webview, Window};
use tauri_runtime::webview::InitializationScript;

pub struct Guarded<P>(pub P);

impl<R: Runtime, P: Plugin<R>> Plugin<R> for Guarded<P> {
    fn name(&self) -> &'static str {
        self.0.name()
    }

    fn initialize(&mut self, app: &AppHandle<R>, config: JsonValue) -> Result<(), Box<dyn std::error::Error>> {
        self.0.initialize(app, config)
    }

    fn initialization_script(&self) -> Option<String> {
        self.0.initialization_script()
    }

    fn initialization_script_2(&self) -> Option<InitializationScript> {
        self.0.initialization_script_2()
    }

    fn window_created(&mut self, window: Window<R>) {
        self.0.window_created(window)
    }

    fn webview_created(&mut self, webview: Webview<R>) {
        self.0.webview_created(webview)
    }

    fn on_navigation(&mut self, webview: &Webview<R>, url: &Url) -> bool {
        self.0.on_navigation(webview, url)
    }

    fn on_page_load(&mut self, webview: &Webview<R>, payload: &PageLoadPayload<'_>) {
        self.0.on_page_load(webview, payload)
    }

    fn on_event(&mut self, app: &AppHandle<R>, event: &RunEvent) {
        self.0.on_event(app, event)
    }

    fn extend_api(&mut self, invoke: Invoke<R>) -> bool {
        let plugin = self.0.name();
        let label = invoke.message.webview_ref().label().to_string();
        let command = invoke.message.command().to_string();
        if !descall_shell::ipc_policy::plugin_allowed(&label, plugin, &command) {
            log::warn!("[ipc] {label} may not call plugin:{plugin}|{command}");
            invoke.resolver.reject("forbidden");
            return true;
        }
        if let Ok(url) = invoke.message.webview_ref().url() {
            if !descall_shell::ipc_policy::origin_allows_ipc(url.as_str(), crate::state::is_dev()) {
                log::warn!("[ipc] {label}: refused plugin:{plugin}|{command} from a page with a port");
                invoke.resolver.reject("forbidden");
                return true;
            }
        }
        self.0.extend_api(invoke)
    }
}
