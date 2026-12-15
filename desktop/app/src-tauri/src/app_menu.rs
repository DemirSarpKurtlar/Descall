//! macOS app menu (the menu bar's Descall / Edit / View / Window menus).
//!
//! Without it the system shortcuts do nothing in a WKWebView: Cmd+C / Cmd+V / Cmd+A / Cmd+Z
//! reach the page only through the Edit menu's items, Cmd+H / Cmd+Q / Cmd+M / Cmd+W through
//! the app and window menus. Labels follow the shell language (`macMenu.*` in
//! frontend/electron/i18n/<id>.json) and are rebuilt when the page changes it. Settings and
//! Quit go through the shell's own paths (Settings in the page, the tray Quit with its
//! update / call rules); ids and keys live in descall_shell::macos.

use descall_shell::macos::{self, MenuAction};
use tauri::menu::{AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Runtime};

use crate::state::{self, et};

const APP_NAME: &str = descall_shell::channel::CURRENT.product_name;

fn label<R: Runtime>(app: &AppHandle<R>, key: &str) -> String {
    et(app, &format!("macMenu.{key}"), &[("app", APP_NAME)])
}

fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let l = |k: &str| label(app, k);
    let sep = || PredefinedMenuItem::separator(app);
    let about = AboutMetadata { name: Some(APP_NAME.into()), version: Some(app.package_info().version.to_string()), copyright: Some("Descall".into()), ..Default::default() };
    let app_menu = Submenu::with_items(
        app,
        APP_NAME,
        true,
        &[
            &PredefinedMenuItem::about(app, Some(&l("about")), Some(about))?,
            &sep()?,
            &MenuItem::with_id(app, macos::MENU_SETTINGS, l("settings"), true, Some("CmdOrCtrl+,"))?,
            &sep()?,
            &PredefinedMenuItem::services(app, Some(&l("services")))?,
            &sep()?,
            &PredefinedMenuItem::hide(app, Some(&l("hide")))?,
            &PredefinedMenuItem::hide_others(app, Some(&l("hideOthers")))?,
            &PredefinedMenuItem::show_all(app, Some(&l("showAll")))?,
            &sep()?,
            // Not the predefined Quit (NSApp terminate): the tray path lets the pages unload
            // and holds a staged update install during a call.
            &MenuItem::with_id(app, macos::MENU_QUIT, l("quit"), true, Some("CmdOrCtrl+Q"))?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        l("edit"),
        true,
        &[
            &PredefinedMenuItem::undo(app, Some(&l("undo")))?,
            &PredefinedMenuItem::redo(app, Some(&l("redo")))?,
            &sep()?,
            &PredefinedMenuItem::cut(app, Some(&l("cut")))?,
            &PredefinedMenuItem::copy(app, Some(&l("copy")))?,
            &PredefinedMenuItem::paste(app, Some(&l("paste")))?,
            &PredefinedMenuItem::select_all(app, Some(&l("selectAll")))?,
        ],
    )?;
    let view = Submenu::with_items(app, l("view"), true, &[&PredefinedMenuItem::fullscreen(app, Some(&l("fullscreen")))?])?;
    let window = Submenu::with_items(
        app,
        l("window"),
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some(&l("minimize")))?,
            &PredefinedMenuItem::maximize(app, Some(&l("zoom")))?,
            &sep()?,
            &PredefinedMenuItem::close_window(app, Some(&l("close")))?,
            &sep()?,
            &MenuItem::with_id(app, macos::MENU_OPEN, l("open"), true, None::<&str>)?,
        ],
    )?;
    Menu::with_items(app, &[&app_menu, &edit, &view, &window])
}

/// Sets (or replaces, after a language change) the app menu. UI thread.
pub fn install<R: Runtime>(app: &AppHandle<R>) {
    match build(app) {
        Ok(menu) => {
            if let Err(e) = app.set_menu(menu) {
                log::warn!("[menu] app menu: {e}");
            }
        }
        Err(e) => log::warn!("[menu] app menu: {e}"),
    }
}

/// The page changed the UI language: same menu, new labels.
pub fn rebuild<R: Runtime>(app: &AppHandle<R>) {
    let h = app.clone();
    let _ = app.run_on_main_thread(move || install(&h));
}

/// Global menu events (Builder::on_menu_event): only the shell's own app menu ids act here;
/// the tray menu has its own handler.
pub fn on_menu<R: Runtime>(app: &AppHandle<R>, e: MenuEvent) {
    match macos::menu_action(e.id().as_ref()) {
        Some(MenuAction::Settings) => {
            state::show_main(app);
            state::to_main(app, "tray:action", serde_json::json!({ "action": "openSettings", "arg": null }));
        }
        Some(MenuAction::Quit) => crate::tray::quit(app),
        Some(MenuAction::Open) => state::show_main(app),
        None => {}
    }
}
