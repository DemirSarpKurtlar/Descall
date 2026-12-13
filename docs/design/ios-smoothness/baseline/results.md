# iPhone smoothness run (f99d2591, 2026-12-13T01:26)

Viewport 390x844@3x, CPU throttle 4x, keyboard 336 px, 3 reps (median, booleans = reps where true). glass-ui: true, fixtures: {"bubbles":50,"images":8,"voice":4,"skin":33}, composer at rest ends at y=832. Runtime 170 s.

## chatOpen

| metric | median | reps |
|---|---:|---|
| underlayStillPainted | 0 | no, no, no |
| motionStartMs | 818 | 1147, 792, 818 |
| settledAfterMotionMs | 983 | 1283, 617, 983 |
| splitAfterMotionMs | 683 | 750, 467, 683 |
| frames | 15 | 13, 16, 15 |
| longestFrameMs | 683.3 | 866.6, 649.9, 683.3 |
| p95FrameMs | 683.3 | 866.6, 649.9, 683.3 |
| framesOver50 | 7 | 9, 5, 7 |
| droppedPct | 87 | 91.7, 81.9, 87 |
| longTasks | 5 | 9, 4, 5 |
| longTaskMs | 1235 | 1843, 928, 1235 |
| layoutShift | 0 | 0, 0, 0 |
| motionLongestFrameMs | 300 | 533.2, 166.7, 300 |
| motionFramesOver50 | 5 | 7, 3, 5 |
| motionDroppedPct | 86.4 | 90.9, 70.3, 86.4 |
| settledMs | 1801 | 2431, 1408, 1801 |
| notSettled | 0 | no, no, no |
| bothVisibleMs | 1501 | 1898, 1258, 1501 |
| bothVisibleAfter500 | 3 | yes, yes, yes |

## chatBack

| metric | median | reps |
|---|---:|---|
| underlayStillPainted | 2 | no, yes, yes |
| motionStartMs | 68 | 58, 68, 69 |
| settledAfterMotionMs | 517 | 833, 433, 517 |
| splitAfterMotionMs | 450 | 800, 383, 450 |
| frames | 16 | 11, 17, 16 |
| longestFrameMs | 116.7 | 200, 83.4, 116.7 |
| p95FrameMs | 116.7 | 200, 83.4, 116.7 |
| framesOver50 | 3 | 6, 2, 3 |
| droppedPct | 57.1 | 81.1, 46.7, 57.1 |
| longTasks | 2 | 6, 2, 2 |
| longTaskMs | 207 | 751, 142, 207 |
| layoutShift | 0 | 0, 0, 0 |
| motionLongestFrameMs | 116.7 | 200, 83.4, 116.7 |
| motionFramesOver50 | 3 | 6, 2, 3 |
| motionDroppedPct | 64.5 | 86, 53.8, 64.5 |
| settledMs | 586 | 892, 501, 586 |
| notSettled | 0 | no, no, no |
| bothVisibleMs | 519 | 858, 451, 519 |
| bothVisibleAfter500 | 2 | yes, no, yes |

## tabs

| metric | median | reps |
|---|---:|---|
| frames | 13 | 13, 18, 12, 44, 13, 11, 11, 10, 13, 19, 12, 11, 15, 15, 10, 15, 17, 18 |
| longestFrameMs | 258.3 | 333.3, 183.3, 266.6, 283.3, 300, 616.7, 133.3, 149.9, 200, 266.6, 333.3, 300, 116.8, 250, 366.5, 183.3, 199.9, 150 |
| p95FrameMs | 225 | 333.3, 183.3, 266.6, 50, 300, 616.7, 133.3, 149.9, 200, 266.6, 333.3, 300, 116.8, 250, 366.5, 183.3, 199.9, 150 |
| framesOver50 | 4 | 2, 3, 5, 1, 4, 5, 6, 4, 4, 2, 6, 6, 4, 4, 6, 2, 3, 2 |
| droppedPct | 73.3 | 73.9, 56.4, 78, 33.8, 82.1, 86.7, 74.4, 76.9, 72.7, 57.1, 82.5, 82.8, 64.1, 71.4, 83, 60, 59, 58.5 |
| longTasks | 3 | 2, 2, 3, 1, 7, 4, 4, 6, 4, 2, 6, 6, 2, 3, 6, 1, 2, 3 |
| longTaskMs | 375.5 | 372, 240, 432, 279, 811, 767, 360, 435, 394, 329, 740, 650, 125, 379, 665, 168, 256, 234 |
| layoutShift | 0 | 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 |
| settledMs | 741 | 786, 652, 834, 718, 1121, 1268, 657, 671, 764, 706, 1052, 979, 653, 821, 934, 592, 659, 692 |
| notSettled | 0 | no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no |
| twoPagesMs | 0 | 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 |
| twoPagesAfter500 | 0 | no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no |
| maxPages | 1 | 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1 |

| tab | longest frame ms | frames > 50 ms | settled ms | max pages |
|---|---:|---:|---:|---:|
| Gruplar | 133.3 | 4 | 657 | 1 |
| Sunucular | 183.3 | 4 | 671 | 1 |
| Arkadaşlar | 266.6 | 5 | 834 | 1 |
| Aktivite | 266.6 | 2 | 706 | 1 |
| Aramalar | 300 | 4 | 1052 | 1 |
| Sohbetler | 300 | 5 | 979 | 1 |

## keyboard_ios26

| metric | median | reps |
|---|---:|---|
| frames | 109 | 124, 109, 109 |
| longestFrameMs | 183.4 | 183.4, 216.7, 166.7 |
| p95FrameMs | 16.8 | 16.8, 33.2, 16.8 |
| framesOver50 | 4 | 4, 4, 3 |
| droppedPct | 17.4 | 17.4, 20.6, 16.3 |
| longTasks | 4 | 3, 4, 4 |
| longTaskMs | 253 | 222, 295, 253 |
| layoutShift | 0 | 0, 0, 0 |
| openCapsuleGapToKb | 8 | 8, 8, 8 |
| openCapsuleMaxOffKb | 0 | 0, 0, 0 |
| openCapsuleMinY | 225 | 181, 225, 225 |
| openBiggestJumpPx | 555 | 599, 555, 399 |
| openOvershootPx | 223 | 267, 223, 223 |
| openShellBottom | 508 | 508, 508, 508 |
| openScrollY | 0 | 0, 0, 0 |
| openVvOffset | 0 | 0, 0, 0 |
| openKbClass | 3 | yes, yes, yes |
| documentPannable | 0 | no, no, no |
| closedCapsuleVsRest | 0 | 0, 0, 0 |
| closedGapBelowShell | 0 | 0, 0, 0 |
| closedScrollY | 0 | 0, 0, 0 |
| closedKbClass | 0 | no, no, no |
| closeBiggestJumpPx | 335 | 335, 4, 336 |

Painted at the bottom edge after close: div.messages-container

## keyboard_overlay

| metric | median | reps |
|---|---:|---|
| frames | 105 | 118, 105, 100 |
| longestFrameMs | 50.1 | 50.1, 49.9, 50.1 |
| p95FrameMs | 16.8 | 16.8, 16.8, 33.4 |
| framesOver50 | 1 | 1, 0, 1 |
| droppedPct | 4.9 | 4.9, 4.6, 9.2 |
| longTasks | 2 | 2, 1, 3 |
| longTaskMs | 111 | 111, 59, 171 |
| layoutShift | 0.1 | 0.112, 0.102, 0.117 |
| openCapsuleGapToKb | 8 | 8, 8, 8 |
| openCapsuleMaxOffKb | 0 | 0, 0, 0 |
| openCapsuleMinY | 448 | 448, 448, 448 |
| openBiggestJumpPx | 157 | 157, 95, 157 |
| openOvershootPx | 0 | 0, 0, 0 |
| openShellBottom | 508 | 508, 508, 508 |
| openScrollY | 0 | 0, 0, 0 |
| openVvOffset | 0 | 0, 0, 0 |
| openKbClass | 3 | yes, yes, yes |
| documentPannable | 0 | no, no, no |
| closedCapsuleVsRest | 0 | 0, 0, 0 |
| closedGapBelowShell | 0 | 0, 0, 0 |
| closedScrollY | 0 | 0, 0, 0 |
| closedKbClass | 0 | no, no, no |
| closeBiggestJumpPx | 156 | 156, 107, 156 |

Painted at the bottom edge after close: div.messages-container

## keyboard_stuck

| metric | median | reps |
|---|---:|---|
| frames | 169 | 192, 167, 169 |
| longestFrameMs | 183.3 | 183.3, 166.7, 216.7 |
| p95FrameMs | 16.8 | 16.8, 16.8, 16.8 |
| framesOver50 | 3 | 2, 3, 3 |
| droppedPct | 12.2 | 9.9, 12.2, 13.8 |
| longTasks | 3 | 3, 3, 3 |
| longTaskMs | 193 | 189, 193, 214 |
| layoutShift | 0 | 0, 0.001, 0 |
| openCapsuleGapToKb | 8 | 8, 8, 8 |
| openCapsuleMaxOffKb | 0 | 0, 0, 0 |
| openCapsuleMinY | 181 | 181, 225, 181 |
| openBiggestJumpPx | 380 | 380, 399, 380 |
| openOvershootPx | 267 | 267, 223, 267 |
| openShellBottom | 508 | 508, 508, 508 |
| openScrollY | 0 | 0, 0, 0 |
| openVvOffset | 0 | 0, 0, 0 |
| openKbClass | 3 | yes, yes, yes |
| documentPannable | 0 | no, no, no |
| closedCapsuleVsRest | 0 | 0, 0, 0 |
| closedGapBelowShell | 0 | 0, 0, 0 |
| closedScrollY | 0 | 0, 0, 0 |
| closedKbClass | 0 | no, no, no |
| closeBiggestJumpPx | 336 | 336, 336, 336 |
| stuckCapsuleVsRest | -336 | -336, -336, -336 |
| stuckBlankBelowPage | 336 | 336, 336, 336 |

Painted at the bottom edge after close: div.messages-container

## longPressKb

| metric | median | reps |
|---|---:|---|
| frames | 141 | 133, 143, 141 |
| longestFrameMs | 300 | 333.4, 149.9, 300 |
| p95FrameMs | 66.7 | 133.3, 66.7, 66.7 |
| framesOver50 | 14 | 26, 14, 9 |
| droppedPct | 34 | 56.1, 30.4, 34 |
| longTasks | 9 | 18, 7, 9 |
| longTaskMs | 744 | 1792, 464, 744 |
| layoutShift | 0 | 0, 0, 0 |
| menuOpened | 3 | yes, yes, yes |
| menuBelowKbTopPx | -34 | -34, -34, -34 |
| menuTopY | 109 | 109, 109, 109 |
| keptFocusDuringMenu | 3 | yes, yes, yes |
| focusAfterClose | 0 | no, no, no |
| capsuleOffAfterClose | 0 | 0, 0, 0 |
| gapBelowShellAfter | 0 | 0, 0, 0 |
| scrollYAfter | 0 | 0, 0, 0 |
| kbClassAfter | 0 | no, no, no |
| kbClassMismatch | 0 | no, no, no |
| menuLeftovers | 0 | 0, 0, 0 |
| inertLeft | 0 | 0, 0, 0 |
| bodyStyleLeft | 0 | no, no, no |

## flingMessages

| metric | median | reps |
|---|---:|---|
| frames | 141 | 141, 141, 136 |
| longestFrameMs | 33.3 | 33.3, 16.8, 50.1 |
| p95FrameMs | 16.8 | 16.8, 16.8, 16.7 |
| framesOver50 | 0 | 0, 0, 1 |
| droppedPct | 0.7 | 0.7, 0, 1.5 |
| longTasks | 0 | 0, 0, 0 |
| longTaskMs | 0 | 0, 0, 0 |
| layoutShift | 0 | 0, 0, 0 |

## flingList

| metric | median | reps |
|---|---:|---|
| frames | 138 | 129, 138, 139 |
| longestFrameMs | 16.8 | 100.1, 16.8, 16.8 |
| p95FrameMs | 16.8 | 16.8, 16.7, 16.8 |
| framesOver50 | 0 | 1, 0, 0 |
| droppedPct | 0 | 7.2, 0, 0 |
| longTasks | 0 | 0, 0, 0 |
| longTaskMs | 0 | 0, 0, 0 |
| layoutShift | 0 | 0, 0, 0 |

## typing

| metric | median | reps |
|---|---:|---|
| frames | 146 | 146, 142, 146 |
| longestFrameMs | 50.1 | 50, 50.1, 133.4 |
| p95FrameMs | 33.3 | 16.8, 33.3, 50 |
| framesOver50 | 1 | 0, 1, 7 |
| droppedPct | 7.2 | 3.3, 7.2, 26.8 |
| longTasks | 1 | 1, 0, 8 |
| longTaskMs | 88 | 88, 0, 603 |
| layoutShift | 0 | 0, 0, 0 |
| keys | 20 | 20, 20, 20 |
| keyToFrameMedianMs | 22.8 | 22.3, 22.8, 49.2 |
| keyToFrameMaxMs | 85.1 | 85.1, 50.1, 97.4 |
| eventTimingMaxMs | 104 | 104, 80, 248 |
| slowKeyEvents | 8 | 6, 8, 50 |

## idle

| metric | median | reps |
|---|---:|---|
| scriptMsPerSec | 13 | 13, 6.6, 13.5 |
| taskMsPerSec | 68.8 | 88, 68.8, 66.2 |
| styleRecalcsPerSec | 0.1 | 0.1, 0.1, 0.1 |
| layoutsPerSec | 0 | 0, 0, 0 |
| runningAnimations | 1 | 1, 1, 1 |
| longTasks | 0 | 0, 1, 0 |

## Findings

- **chatOpen.list_and_chat_both_on_screen_split_later_than_50**: chat open: list and chat both on screen (split) later than 500 ms after the tap
- **chatBack.list_and_chat_both_on_screen_split_later_than_50**: chat back: list and chat both on screen (split) later than 500 ms after the tap
- **chatOpen.the_push_runs_longer_than_600_ms_once_it_starts**: chat open: the push runs longer than 600 ms once it starts
- **chatOpen.frames_over_50_ms_during_the_push**: chat open: frames over 50 ms during the push
- **chatBack.frames_over_50_ms_during_the_pop**: chat back: frames over 50 ms during the pop
- **tabs.frames_over_50_ms**: tab switch: frames over 50 ms
- **longPressKb.closing_the_menu_drops_the_composer_focus_the_ke**: long press with keyboard: closing the menu drops the composer focus (the keyboard goes away)
- **chatOpen.the_push_starts_more_than_200_ms_after_the_tap**: chat open: the push starts more than 200 ms after the tap
- **longPressKb.frames_over_50_ms**: long press with keyboard: frames over 50 ms
- **typing.a_keystroke_took_more_than_50_ms_to_reach_a_fram**: typing: a keystroke took more than 50 ms to reach a frame
- **idle.more_than_5_ms_of_script_per_second**: idle chat: more than 5 ms of script per second
- **idle.animations_still_running_at_rest**: idle chat: animations still running at rest
- **keyboard_ios26.capsule_shot_past_its_place_above_the_keyboard_w**: keyboard ios26: capsule shot past its place above the keyboard while opening (double lift)
- **keyboard_ios26.capsule_jumped_more_than_120_px_in_one_frame_whi**: keyboard ios26: capsule jumped more than 120 px in one frame while opening
- **keyboard_ios26.frames_over_50_ms**: keyboard ios26: frames over 50 ms
- **keyboard_overlay.capsule_jumped_more_than_120_px_in_one_frame_whi**: keyboard overlay: capsule jumped more than 120 px in one frame while opening
- **keyboard_overlay.frames_over_50_ms**: keyboard overlay: frames over 50 ms
- **keyboard_stuck.capsule_shot_past_its_place_above_the_keyboard_w**: keyboard stuck: capsule shot past its place above the keyboard while opening (double lift)
- **keyboard_stuck.capsule_jumped_more_than_120_px_in_one_frame_whi**: keyboard stuck: capsule jumped more than 120 px in one frame while opening
- **keyboard_stuck.part_of_the_screen_is_outside_the_page_dark_bloc**: keyboard stuck: part of the screen is outside the page (dark block) while WebKit keeps the short viewport
- **keyboard_stuck.capsule_hangs_at_the_keyboard_height_while_WebKi**: keyboard stuck: capsule hangs at the keyboard height while WebKit keeps the short viewport
- **keyboard_stuck.frames_over_50_ms**: keyboard stuck: frames over 50 ms