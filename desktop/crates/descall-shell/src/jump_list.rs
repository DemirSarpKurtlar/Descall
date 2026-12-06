//! Windows taskbar jump list: port of frontend/electron/jumpList.cjs (4.2).
//!
//!   Tasks:          Yeni mesaj, Arkadaşlar, status (Çevrimiçi / Boşta / Rahatsız etme / Görünmez)
//!   Son sohbetler:  up to 5 recent DMs
//!
//! The page sends its state (src/lib/jumpList.js jumpListPayload, electronAPI.setJumpList);
//! [`normalize`] validates it and [`build`] lays out the list the shell writes with
//! ICustomDestinationList (app/src-tauri/src/jump_list.rs). A task starts Descall.exe with one
//! `--descall-task=...` argument; the single-instance plugin hands it to the running app, or
//! the new instance keeps it until the page takes it ([`parse_task`]).

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const STATUSES: [&str; 4] = ["online", "idle", "dnd", "invisible"];
pub const MAX_RECENT: usize = 5;
pub const ARG_PREFIX: &str = "--descall-task=";
pub const LABEL_KEYS: [&str; 10] = ["newMessage", "friends", "online", "idle", "dnd", "invisible", "recent", "tasks", "status", "openChat"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Recent {
    pub username: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct State {
    pub signed_in: bool,
    pub recent: Vec<Recent>,
    /// LABEL_KEYS order.
    pub labels: Vec<(String, String)>,
}

impl State {
    pub fn label<'a>(&'a self, key: &'a str) -> &'a str {
        self.labels.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str()).unwrap_or(key)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Item {
    Task { title: String, description: String, args: String },
    Separator,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct List {
    pub tasks: Vec<Item>,
    /// (category name, items): "Son sohbetler", only with recent chats.
    pub custom: Option<(String, Vec<Item>)>,
}

/// One line, no control characters, at most `max` characters (cleanText).
pub fn clean_text(v: &str, max: usize) -> String {
    let mut out = String::with_capacity(v.len());
    let mut in_ctrl = false;
    for c in v.chars() {
        if (c as u32) < 0x20 || c as u32 == 0x7f {
            if !in_ctrl {
                out.push(' ');
            }
            in_ctrl = true;
        } else {
            out.push(c);
            in_ctrl = false;
        }
    }
    out.trim().chars().take(max).collect()
}

/// USERNAME_RE `^[\p{L}\p{N}_.-]{1,64}$`.
pub fn valid_username(u: &str) -> bool {
    let n = u.chars().count();
    (1..=64).contains(&n) && u.chars().all(|c| c.is_alphabetic() || c.is_numeric() || matches!(c, '_' | '.' | '-'))
}

fn text(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        _ => String::new(),
    }
}

/// normalizeJumpListState.
pub fn normalize(raw: &Value) -> State {
    let empty = serde_json::Map::new();
    let src = raw.as_object().unwrap_or(&empty);
    let given = src.get("labels").and_then(Value::as_object).unwrap_or(&empty);
    let labels = LABEL_KEYS
        .iter()
        .map(|k| {
            let v = clean_text(&text(given.get(*k)), 80);
            (k.to_string(), if v.is_empty() { k.to_string() } else { v })
        })
        .collect();
    let mut recent: Vec<Recent> = Vec::new();
    if let Some(list) = src.get("recent").and_then(Value::as_array) {
        for r in list {
            let username = clean_text(&text(r.get("username")), 64);
            if !valid_username(&username) || recent.iter().any(|x| x.username == username) {
                continue;
            }
            let name = clean_text(&text(r.get("name")), 60);
            recent.push(Recent { name: if name.is_empty() { username.clone() } else { name }, username });
            if recent.len() >= MAX_RECENT {
                break;
            }
        }
    }
    let signed_in = match src.get("signedIn") {
        Some(Value::Bool(b)) => *b,
        Some(Value::Null) | None => false,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    };
    State { signed_in, recent, labels }
}

/// encodeURIComponent.
pub fn encode_uri_component(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// decodeURIComponent (None where it would throw).
pub fn decode_uri_component(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = s.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// buildJumpList: None = Windows' own list (signed out).
pub fn build(state: &State) -> Option<List> {
    if !state.signed_in {
        return None;
    }
    let task = |title: String, arg: String, description: Option<String>| Item::Task { description: description.unwrap_or_else(|| title.clone()), title, args: format!("{ARG_PREFIX}{arg}") };
    let mut tasks = vec![task(state.label("newMessage").into(), "newMessage".into(), None), task(state.label("friends").into(), "friends".into(), None), Item::Separator];
    for s in STATUSES {
        tasks.push(task(format!("{}: {}", state.label("status"), state.label(s)), format!("status:{s}"), None));
    }
    let custom = (!state.recent.is_empty()).then(|| {
        let items = state
            .recent
            .iter()
            .map(|r| task(r.name.clone(), format!("dm:{}", encode_uri_component(&r.username)), Some(state.label("openChat").split("{name}").collect::<Vec<_>>().join(&r.name))))
            .collect();
        (state.label("recent").to_string(), items)
    });
    Some(List { tasks, custom })
}

/// What the page receives (jumplist:action / takeJumpListAction), parseJumpTask's shapes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Task {
    NewMessage,
    Friends,
    Status { arg: String },
    Open { path: String },
}

/// The task in a command line, or None. Only the exact shapes [`build`] writes are accepted
/// (any local process can start Descall.exe with arguments).
pub fn parse_task(argv: &[String]) -> Option<Task> {
    let value = argv.iter().find_map(|a| a.strip_prefix(ARG_PREFIX))?;
    match value {
        "newMessage" => return Some(Task::NewMessage),
        "friends" => return Some(Task::Friends),
        _ => {}
    }
    if let Some(s) = value.strip_prefix("status:") {
        return STATUSES.contains(&s).then(|| Task::Status { arg: s.to_string() });
    }
    if let Some(u) = value.strip_prefix("dm:") {
        let username = decode_uri_component(u)?;
        return valid_username(&username).then(|| Task::Open { path: format!("/direct/{}", encode_uri_component(&username)) });
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn labels() -> Value {
        json!({ "newMessage": "Yeni mesaj", "friends": "Arkadaşlar", "online": "Çevrimiçi", "idle": "Boşta", "dnd": "Rahatsız etme", "invisible": "Görünmez", "recent": "Son sohbetler", "tasks": "Görevler", "status": "Durum", "openChat": "{name} ile sohbeti aç" })
    }

    // jumpList.selftest.mjs, case by case.
    #[test]
    fn normalize_like_electron() {
        let s = normalize(&json!({ "signedIn": true, "recent": [
            { "username": "ayse", "name": "Ayşe" },
            { "username": "ayse", "name": "dup" },
            { "username": "bad name", "name": "x" },
            { "username": "mert.k", "name": "Mert\u{0007}\nK" },
            { "username": "z_1", "name": "" },
            { "username": "a1" }, { "username": "a2" }, { "username": "a3" }
        ], "labels": labels() }));
        assert!(s.signed_in);
        let names: Vec<_> = s.recent.iter().map(|r| (r.username.as_str(), r.name.as_str())).collect();
        assert_eq!(names, vec![("ayse", "Ayşe"), ("mert.k", "Mert K"), ("z_1", "z_1"), ("a1", "a1"), ("a2", "a2")]);
        assert_eq!(s.label("dnd"), "Rahatsız etme");
        let empty = normalize(&json!(null));
        assert!(!empty.signed_in && empty.recent.is_empty());
        assert_eq!(empty.label("newMessage"), "newMessage", "a missing label shows its key");
        assert_eq!(clean_text(&"x".repeat(100), 80).len(), 80);
    }

    #[test]
    fn build_like_electron() {
        assert_eq!(build(&normalize(&json!({ "signedIn": false, "labels": labels() }))), None, "signed out = Windows' own list");
        let l = build(&normalize(&json!({ "signedIn": true, "labels": labels(), "recent": [{ "username": "ayşe", "name": "Ayşe" }] }))).unwrap();
        assert_eq!(l.tasks.len(), 7);
        assert_eq!(l.tasks[0], Item::Task { title: "Yeni mesaj".into(), description: "Yeni mesaj".into(), args: "--descall-task=newMessage".into() });
        assert_eq!(l.tasks[2], Item::Separator);
        assert_eq!(l.tasks[5], Item::Task { title: "Durum: Rahatsız etme".into(), description: "Durum: Rahatsız etme".into(), args: "--descall-task=status:dnd".into() });
        let (name, items) = l.custom.unwrap();
        assert_eq!(name, "Son sohbetler");
        assert_eq!(items, vec![Item::Task { title: "Ayşe".into(), description: "Ayşe ile sohbeti aç".into(), args: "--descall-task=dm:ay%C5%9Fe".into() }]);
        let none = build(&normalize(&json!({ "signedIn": true, "labels": labels() }))).unwrap();
        assert!(none.custom.is_none(), "no recent chats, no category");
    }

    #[test]
    fn parse_only_what_build_writes() {
        let a = |s: &str| vec!["Descall.exe".to_string(), s.to_string()];
        assert_eq!(parse_task(&a("--descall-task=newMessage")), Some(Task::NewMessage));
        assert_eq!(parse_task(&a("--descall-task=friends")), Some(Task::Friends));
        assert_eq!(parse_task(&a("--descall-task=status:idle")), Some(Task::Status { arg: "idle".into() }));
        assert_eq!(parse_task(&a("--descall-task=status:away")), None);
        assert_eq!(parse_task(&a("--descall-task=dm:ay%C5%9Fe")), Some(Task::Open { path: "/direct/ay%C5%9Fe".into() }));
        assert_eq!(parse_task(&a("--descall-task=dm:a%2Fb")), None, "no path tricks");
        assert_eq!(parse_task(&a("--descall-task=dm:%E0%A4%A")), None);
        assert_eq!(parse_task(&a("--descall-task=open:/settings")), None);
        assert_eq!(parse_task(&a("--hidden")), None);
        assert_eq!(serde_json::to_value(Task::Status { arg: "dnd".into() }).unwrap(), json!({ "action": "status", "arg": "dnd" }));
        assert_eq!(serde_json::to_value(Task::NewMessage).unwrap(), json!({ "action": "newMessage" }));
        assert_eq!(serde_json::to_value(Task::Open { path: "/direct/x".into() }).unwrap(), json!({ "action": "open", "path": "/direct/x" }));
    }

    #[test]
    fn same_rules_as_the_electron_module() {
        let js = include_str!("../../../../frontend/electron/jumpList.cjs");
        assert!(js.contains("const MAX_RECENT = 5;"));
        assert!(js.contains("const ARG_PREFIX = '--descall-task=';"));
        assert!(js.contains("const STATUSES = ['online', 'idle', 'dnd', 'invisible'];"));
        assert!(js.contains("const LABEL_KEYS = ['newMessage', 'friends', 'online', 'idle', 'dnd', 'invisible', 'recent', 'tasks', 'status', 'openChat'];"));
    }
}
