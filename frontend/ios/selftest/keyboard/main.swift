import Foundation

// iPhone keyboard bridge: selftest for App/App/DescallKeyboardLogic.swift.
// swiftc -o /tmp/kb App/App/DescallKeyboardLogic.swift selftest/keyboard/main.swift && /tmp/kb

var failures = 0
func check(_ ok: Bool, _ what: String, line: Int = #line) {
    if !ok {
        failures += 1
        print("FAIL [\(line)] \(what)")
    }
}
func eq<T: Equatable>(_ a: T, _ b: T, _ what: String, line: Int = #line) {
    check(a == b, "\(what): \(a) != \(b)", line: line)
}

typealias L = DescallKeyboardLogic

// iPhone 16 Pro Max (430 x 932), keyboard with the suggestion row: 347 pt.
func kb(_ top: Double, width: Double = 430, height: Double = 932, bottom: Double? = nil) -> L.Geometry {
    L.Geometry(keyboardMinX: 0, keyboardMaxX: width, keyboardMinY: top, keyboardMaxY: bottom ?? height, containerWidth: width, containerHeight: height)
}

// Overlap
eq(L.overlap(kb(585), phase: .willShow), 347, "docked keyboard covers its height")
eq(L.overlap(kb(585), phase: .willHide), 0, "a hide always reports 0, whatever end frame it carries")
eq(L.overlap(kb(585), phase: .didHide), 0, "did hide: 0")
eq(L.overlap(nil, phase: .willShow), 0, "no frame: 0")
eq(L.overlap(kb(932, bottom: 1279), phase: .willChangeFrame), 0, "keys below the screen (interactive dismiss end): 0")
eq(L.overlap(kb(300, bottom: 600), phase: .willShow), 0, "iPad floating keyboard (not at the bottom edge): 0")
eq(L.overlap(kb(-50), phase: .willShow), 932, "never more than the container")
eq(L.overlap(L.Geometry(keyboardMinX: 500, keyboardMaxX: 900, keyboardMinY: 585, keyboardMaxY: 932, containerWidth: 430, containerHeight: 932), phase: .willShow), 0, "keyboard of another window beside this one: 0")
eq(L.overlap(L.Geometry(keyboardMinX: 0, keyboardMaxX: 430, keyboardMinY: 585, keyboardMaxY: 932, containerWidth: 430, containerHeight: 0), phase: .willShow), 0, "no container: 0")

// Plan: overlay (the chat composer)
let o = L.plan(mode: .overlay, overlap: 347, containerHeight: 932)
eq(o.webViewHeight, 932, "overlay: the web view keeps its full frame")
eq(o.reportedInset, 347, "overlay: the page gets the overlap")
eq(o.reportedViewHeight, 932, "overlay: with the full height")
check(o.keyboardUp, "overlay: keys up")

// Plan: resize (every other field)
let r = L.plan(mode: .resize, overlap: 347, containerHeight: 932)
eq(r.webViewHeight, 585, "resize: the frame ends at the keyboard top")
eq(r.reportedInset, 347, "resize: the page still hears the keyboard (tab bar, shell)")
eq(r.reportedViewHeight, 932, "resize: measured against the full height, so the page lifts 347 - (932 - 585) = 0")
check(r.keyboardUp, "resize: keys up")

// Closing restores the full frame in both modes: the page is laid out again
// at full height, so the keyboard-open height cannot stay behind.
for mode in [L.Mode.overlay, .resize] {
    let c = L.plan(mode: mode, overlap: 0, containerHeight: 932)
    eq(c.webViewHeight, 932, "\(mode) closed: full frame")
    eq(c.reportedInset, 0, "\(mode) closed: no overlap")
    eq(c.reportedViewHeight, 932, "\(mode) closed: full height")
    check(!c.keyboardUp, "\(mode) closed: keys down")
}

// Hardware keyboard shortcut bar (~55 pt): reported, the frame stays.
let bar = L.plan(mode: .resize, overlap: 55, containerHeight: 932)
eq(bar.webViewHeight, 932, "shortcut bar: frame unchanged")
eq(bar.reportedInset, 55, "shortcut bar: reported, the page decides")
eq(L.plan(mode: .resize, overlap: .nan, containerHeight: 932).webViewHeight, 932, "NaN overlap: nothing taken off")
eq(L.plan(mode: .resize, overlap: 5000, containerHeight: 932).webViewHeight, 1, "never a negative frame")

// Landscape: 932 x 430, keyboard 209.
eq(L.plan(mode: .resize, overlap: L.overlap(kb(221, width: 932, height: 430), phase: .willShow), containerHeight: 430).webViewHeight, 221, "landscape resize")

// Messages from the page
eq(L.mode(fromMessage: "overlay"), .overlay, "string message")
eq(L.mode(fromMessage: ["mode": "resize"]), .resize, "dict message")
eq(L.mode(fromMessage: ["mode": "zoom"]), nil, "unknown mode: nothing changes")
eq(L.mode(fromMessage: 3), nil, "number: nothing changes")
eq(L.mode(fromMessage: nil), nil, "nil: nothing changes")

// Scroll offset hold
check(L.shouldResetOffset(x: 0, y: 42, keyboardUp: true, recentlyHidden: false), "keys up, page panned 42: reset")
check(L.shouldResetOffset(x: 0, y: 42, keyboardUp: false, recentlyHidden: true), "just closed, still panned: reset")
check(!L.shouldResetOffset(x: 0, y: 42, keyboardUp: false, recentlyHidden: false), "keys down for a while: the page may scroll")
check(!L.shouldResetOffset(x: 0, y: 0.2, keyboardUp: true, recentlyHidden: false), "sub-pixel: left alone")

// Layout left short
check(L.layoutLeftShort(innerHeight: 585, webViewHeight: 932), "keyboard-short layout: lay out again")
check(!L.layoutLeftShort(innerHeight: 931, webViewHeight: 932), "within 2 pt: fine")
check(!L.layoutLeftShort(innerHeight: 0, webViewHeight: 932), "unknown: nothing")

// Which notifications animate the frame
// The report carries whether WebKit's keyboard handling was taken over (iPhone only):
// iPad pages must stay on WebKit's path (no settle loop, relayout or drop).
eq(L.reportScript(px: 347, viewHeight: 932, ms: 250, detached: true), "window.__descallNativeKeyboard && window.__descallNativeKeyboard(347, 932, 250, true)", "iPhone report: detached")
eq(L.reportScript(px: 0, viewHeight: 1180, ms: -5, detached: false), "window.__descallNativeKeyboard && window.__descallNativeKeyboard(0, 1180, 0, false)", "iPad report: not detached")
check(L.animates(.willShow) && L.animates(.willHide) && L.animates(.willChangeFrame), "will-notifications animate")
check(!L.animates(.didShow) && !L.animates(.didHide) && !L.animates(.didChangeFrame), "did-notifications only repair")

// Mode switch with the keys up (focus moves between the chat composer and a sheet):
// the same overlap gives the full frame in overlay and the short one in resize.
let up = L.overlap(kb(585), phase: .willChangeFrame)
eq(L.plan(mode: .overlay, overlap: up, containerHeight: 932).webViewHeight, 932, "switch to overlay with keys up: full frame")
eq(L.plan(mode: .resize, overlap: up, containerHeight: 932).webViewHeight, 585, "switch to resize with keys up: short frame")
check(L.tabBarCovered(plan: L.plan(mode: .resize, overlap: up, containerHeight: 932), containerHeight: 932), "short frame: native tab bar steps aside")
check(!L.tabBarCovered(plan: L.plan(mode: .overlay, overlap: up, containerHeight: 932), containerHeight: 932), "overlay: tab bar stays (the page hides it)")
check(!L.tabBarCovered(plan: L.plan(mode: .resize, overlap: 0, containerHeight: 932), containerHeight: 932), "closed: tab bar back")

// Foreign / presented keyboards
check(L.honours(.willShow, isLocal: true, presenting: false), "own keyboard: planned")
check(!L.honours(.willShow, isLocal: false, presenting: false), "another app's keyboard: ignored")
check(!L.honours(.willChangeFrame, isLocal: true, presenting: true), "keyboard of a presented controller: ignored")
check(L.honours(.willHide, isLocal: false, presenting: true), "a hide is always honoured")
check(L.honours(.didHide, isLocal: false, presenting: false), "did hide always honoured")

// Missed hide: stale keyboardUp cleared only when the page is not editing and
// nothing arrived for a second.
check(L.keyboardUpIsStale(keyboardUp: true, pageEditing: false, secondsSinceKeyboardEvent: 1.5), "no field, 1.5 s quiet: stale")
check(!L.keyboardUpIsStale(keyboardUp: true, pageEditing: false, secondsSinceKeyboardEvent: 0.4), "keys still moving: kept")
check(!L.keyboardUpIsStale(keyboardUp: true, pageEditing: true, secondsSinceKeyboardEvent: 5), "page still editing: kept")
check(!L.keyboardUpIsStale(keyboardUp: false, pageEditing: false, secondsSinceKeyboardEvent: 5), "keys already down: nothing")
check(!L.keyboardUpIsStale(keyboardUp: true, pageEditing: false, secondsSinceKeyboardEvent: .infinity), "never had an event: nothing")
let msg = L.relayout(fromMessage: ["relayout": true, "editing": false])
check(msg.relayout && msg.editing == false, "relayout message with editing false")
let old = L.relayout(fromMessage: ["relayout": true])
check(old.relayout && old.editing == nil, "older page: relayout only")
check(!L.relayout(fromMessage: ["mode": "resize"]).relayout, "mode message is not a relayout")

// Height report after rotation with the keys down
check(L.needsHeightReport(lastReportedHeight: 932, containerHeight: 430, keyboardUp: false), "portrait 932 -> landscape 430: re-send")
check(!L.needsHeightReport(lastReportedHeight: 932, containerHeight: 932, keyboardUp: false), "same height: nothing")
check(!L.needsHeightReport(lastReportedHeight: 932, containerHeight: 430, keyboardUp: true), "keys up: the keyboard notifications report it")
check(!L.needsHeightReport(lastReportedHeight: nil, containerHeight: 430, keyboardUp: false), "never reported: nothing")

if failures > 0 {
    print("keyboard logic selftest: \(failures) failure(s)")
    exit(1)
}
print("keyboard logic selftest: ok")
