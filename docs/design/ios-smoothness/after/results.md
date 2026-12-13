# iPhone smoothness run (8f4d812f, 2026-12-13T02:38)

Viewport 390x844@3x, CPU throttle 4x, keyboard 336 px, 3 reps (median, booleans = reps where true). glass-ui: true, fixtures: {"bubbles":50,"images":8,"voice":4,"skin":33}, composer at rest ends at y=832. Runtime 161 s.

## chatOpen

| metric | median | reps |
|---|---:|---|
| underlayStillPainted | 0 | no, no, no |
| motionStartMs | 452 | 465, 452, 438 |
| settledAfterMotionMs | 333 | 333, 333, 333 |
| splitAfterMotionMs | 317 | 317, 317, 317 |
| frames | 22 | 17, 22, 23 |
| longestFrameMs | 366.7 | 383.3, 366.7, 350 |
| p95FrameMs | 66.7 | 383.3, 66.7, 33.4 |
| framesOver50 | 2 | 2, 2, 1 |
| droppedPct | 55.3 | 66, 55.3, 52.2 |
| longTasks | 1 | 1, 1, 1 |
| longTaskMs | 348 | 365, 348, 323 |
| layoutShift | 0 | 0, 0, 0 |
| motionLongestFrameMs | 66.7 | 83.3, 66.7, 33.4 |
| motionFramesOver50 | 1 | 1, 1, 0 |
| motionDroppedPct | 25 | 45, 25, 20 |
| settledMs | 786 | 799, 786, 771 |
| notSettled | 0 | no, no, no |
| bothVisibleMs | 769 | 782, 769, 754 |
| bothVisibleAfter500 | 3 | yes, yes, yes |

## chatBack

| metric | median | reps |
|---|---:|---|
| underlayStillPainted | 3 | yes, yes, yes |
| motionStartMs | 58 | 58, 65, 58 |
| settledAfterMotionMs | 367 | 367, 383, 367 |
| splitAfterMotionMs | 333 | 333, 350, 333 |
| frames | 23 | 23, 23, 22 |
| longestFrameMs | 50.1 | 50.1, 50, 66.7 |
| p95FrameMs | 33.4 | 33.4, 49.9, 33.3 |
| framesOver50 | 1 | 1, 0, 1 |
| droppedPct | 15.4 | 12, 15.4, 16 |
| longTasks | 1 | 0, 1, 1 |
| longTaskMs | 55 | 0, 56, 55 |
| layoutShift | 0 | 0, 0, 0 |
| motionLongestFrameMs | 50.1 | 50.1, 50, 66.7 |
| motionFramesOver50 | 1 | 1, 0, 1 |
| motionDroppedPct | 17.4 | 13.6, 17.4, 18.2 |
| settledMs | 425 | 425, 449, 424 |
| notSettled | 0 | no, no, no |
| bothVisibleMs | 391 | 391, 415, 391 |
| bothVisibleAfter500 | 0 | no, no, no |

## tabs

| metric | median | reps |
|---|---:|---|
| frames | 27 | 27, 26, 50, 23, 22, 50, 84, 27, 27, 52, 25, 26, 58, 81, 26, 50, 25, 54 |
| longestFrameMs | 83.3 | 50, 66.7, 83.3, 116.7, 100, 83.3, 33.3, 33.3, 66.7, 100, 100, 66.7, 33.3, 33.4, 83.4, 83.4, 83.3, 100 |
| p95FrameMs | 16.8 | 16.8, 16.7, 16.8, 50, 50.1, 16.8, 16.7, 33.3, 16.8, 16.8, 33.3, 16.7, 16.8, 16.7, 16.8, 16.8, 33.3, 16.7 |
| framesOver50 | 1 | 0, 1, 1, 1, 2, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1 |
| droppedPct | 9.8 | 7.1, 10.7, 9.3, 29, 30, 9.3, 1.2, 7.1, 10.3, 10.5, 20, 10.7, 1.7, 2.4, 13.8, 9.3, 17.2, 8.6 |
| longTasks | 1 | 1, 1, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 1 |
| longTaskMs | 62 | 55, 76, 68, 124, 92, 59, 0, 0, 0, 99, 108, 57, 0, 0, 58, 82, 96, 65 |
| layoutShift | 0 | 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 |
| settledMs | 493 | 469, 476, 493, 526, 510, 493, 476, 476, 492, 526, 511, 476, 493, 476, 492, 494, 493, 526 |
| notSettled | 0 | no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no |
| twoPagesMs | 0 | 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 |
| twoPagesAfter500 | 0 | no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no, no |
| maxPages | 0 | 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 |

| tab | longest frame ms | frames > 50 ms | settled ms | max pages |
|---|---:|---:|---:|---:|
| Gruplar | 33.3 | 0 | 476 | 0 |
| Sunucular | 33.4 | 0 | 476 | 0 |
| Arkadaşlar | 83.3 | 1 | 492 | 0 |
| Aktivite | 100 | 1 | 526 | 0 |
| Aramalar | 100 | 1 | 510 | 0 |
| Sohbetler | 83.3 | 1 | 493 | 0 |

## keyboard_ios26

| metric | median | reps |
|---|---:|---|
| frames | 113 | 123, 108, 113 |
| longestFrameMs | 166.8 | 216.7, 166.7, 166.8 |
| p95FrameMs | 16.8 | 16.8, 33.3, 16.8 |
| framesOver50 | 3 | 3, 2, 3 |
| droppedPct | 17.1 | 17.6, 17.1, 16.4 |
| longTasks | 3 | 3, 4, 3 |
| longTaskMs | 252 | 280, 252, 205 |
| layoutShift | 0 | 0, 0, 0 |
| openCapsuleGapToKb | 8 | 8, 8, 8 |
| openCapsuleMaxOffKb | 0 | 0, 0, 0 |
| openCapsuleMinY | 448 | 448, 448, 448 |
| openBiggestJumpPx | 176 | 332, 176, 176 |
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
| closeBiggestJumpPx | 4 | 336, 4, 4 |

Painted at the bottom edge after close: div.messages-container

## keyboard_overlay

| metric | median | reps |
|---|---:|---|
| frames | 104 | 113, 104, 104 |
| longestFrameMs | 50 | 50.1, 50, 50 |
| p95FrameMs | 16.8 | 16.8, 16.8, 16.8 |
| framesOver50 | 0 | 1, 0, 0 |
| droppedPct | 5.5 | 5.9, 5.5, 4.6 |
| longTasks | 1 | 3, 1, 1 |
| longTaskMs | 57 | 175, 57, 53 |
| layoutShift | 0.1 | 0.116, 0.105, 0.105 |
| openCapsuleGapToKb | 8 | 8, 8, 8 |
| openCapsuleMaxOffKb | 0 | 0, 0, 0 |
| openCapsuleMinY | 448 | 448, 448, 448 |
| openBiggestJumpPx | 156 | 156, 156, 95 |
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
| closeBiggestJumpPx | 124 | 156, 124, 124 |

Painted at the bottom edge after close: div.messages-container

## keyboard_stuck

| metric | median | reps |
|---|---:|---|
| frames | 170 | 187, 170, 169 |
| longestFrameMs | 166.7 | 216.7, 166.7, 166.6 |
| p95FrameMs | 16.8 | 16.8, 16.8, 16.8 |
| framesOver50 | 3 | 3, 2, 4 |
| droppedPct | 13.3 | 12.3, 13.3, 13.4 |
| longTasks | 5 | 3, 5, 5 |
| longTaskMs | 302 | 215, 329, 302 |
| layoutShift | 0.1 | 0.058, 0.058, 0.058 |
| openCapsuleGapToKb | 8 | 8, 8, 8 |
| openCapsuleMaxOffKb | 0 | 0, 0, 0 |
| openCapsuleMinY | 448 | 448, 448, 448 |
| openBiggestJumpPx | 176 | 176, 176, 175 |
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
| closeBiggestJumpPx | 336 | 336, 336, 336 |
| stuckCapsuleVsRest | 0 | 0, 0, 0 |
| stuckBlankBelowPage | 336 | 336, 336, 336 |

Painted at the bottom edge after close: div.messages-container

## longPressKb

| metric | median | reps |
|---|---:|---|
| frames | 177 | 185, 176, 177 |
| longestFrameMs | 66.7 | 49.9, 100.1, 66.7 |
| p95FrameMs | 16.8 | 16.7, 16.8, 16.8 |
| framesOver50 | 1 | 0, 1, 1 |
| droppedPct | 3.3 | 2.1, 4.4, 3.3 |
| longTasks | 0 | 1, 0, 0 |
| longTaskMs | 0 | 50, 0, 0 |
| layoutShift | 0 | 0, 0, 0 |
| menuOpened | 3 | yes, yes, yes |
| menuBelowKbTopPx | -8 | -8, -8, -8 |
| menuTopY | 83 | 83, 83, 83 |
| keptFocusDuringMenu | 3 | yes, yes, yes |
| focusAfterClose | 3 | yes, yes, yes |
| capsuleOffAfterClose | 0 | 0, 0, 0 |
| gapBelowShellAfter | 0 | 0, 0, 0 |
| scrollYAfter | 0 | 0, 0, 0 |
| kbClassAfter | 3 | yes, yes, yes |
| kbClassMismatch | 0 | no, no, no |
| menuLeftovers | 0 | 0, 0, 0 |
| inertLeft | 0 | 0, 0, 0 |
| bodyStyleLeft | 0 | no, no, no |

## flingMessages

| metric | median | reps |
|---|---:|---|
| frames | 278 | 140, 278, 414 |
| longestFrameMs | 16.8 | 16.8, 16.8, 16.8 |
| p95FrameMs | 16.7 | 16.8, 16.7, 16.7 |
| framesOver50 | 0 | 0, 0, 0 |
| droppedPct | 0 | 0, 0, 0 |
| longTasks | 0 | 0, 0, 0 |
| longTaskMs | 0 | 0, 0, 0 |
| layoutShift | 0 | 0, 0, 0 |

## flingList

| metric | median | reps |
|---|---:|---|
| frames | 276 | 138, 276, 414 |
| longestFrameMs | 16.8 | 16.8, 16.8, 16.8 |
| p95FrameMs | 16.7 | 16.8, 16.7, 16.7 |
| framesOver50 | 0 | 0, 0, 0 |
| droppedPct | 0 | 0, 0, 0 |
| longTasks | 0 | 0, 0, 0 |
| longTaskMs | 0 | 0, 0, 0 |
| layoutShift | 0 | 0, 0, 0 |

## typing

| metric | median | reps |
|---|---:|---|
| frames | 127 | 133, 124, 127 |
| longestFrameMs | 16.8 | 16.8, 16.8, 16.8 |
| p95FrameMs | 16.7 | 16.7, 16.7, 16.7 |
| framesOver50 | 0 | 0, 0, 0 |
| droppedPct | 0 | 0, 0, 0 |
| longTasks | 0 | 0, 0, 0 |
| longTaskMs | 0 | 0, 0, 0 |
| layoutShift | 0 | 0, 0, 0 |
| keys | 20 | 20, 20, 20 |
| keyToFrameMedianMs | 12.3 | 13.7, 12.3, 11.7 |
| keyToFrameMaxMs | 23.5 | 29.3, 17.1, 23.5 |
| eventTimingMaxMs | 32 | 40, 24, 32 |
| slowKeyEvents | 0 | 0, 0, 0 |

## idleTouch

| metric | median | reps |
|---|---:|---|
| idleOnLongTaskMs | 0 | 0, 0, 0 |
| idleOnLongestFrameMs | 16.8 | 16.8, 16.8, 16.8 |
| first400LongTaskMs | 0 | 0, 0, 0 |
| first400LongestFrameMs | 16.8 | 16.8, 33.3, 16.7 |
| gestureLongTaskMs | 0 | 0, 0, 0 |
| gestureFramesOver50 | 0 | 0, 0, 0 |
| idleRightAfterGesture | 0 | no, no, no |
| idle1500msAfter | 0 | no, no, no |

## idle

| metric | median | reps |
|---|---:|---|
| scriptMsPerSec | 3.7 | 3.1, 3.7, 4.1 |
| taskMsPerSec | 28 | 21.6, 28, 33.9 |
| styleRecalcsPerSec | 0.1 | 0.1, 0.1, 0.1 |
| layoutsPerSec | 0 | 0, 0, 0 |
| runningAnimations | 2 | 2, 2, 2 |
| longTasks | 0 | 0, 0, 0 |

## Findings

- **chatOpen.list_and_chat_both_on_screen_split_later_than_50**: chat open: list and chat both on screen (split) later than 500 ms after the tap
- **chatOpen.frames_over_50_ms_during_the_push**: chat open: frames over 50 ms during the push
- **chatBack.frames_over_50_ms_during_the_pop**: chat back: frames over 50 ms during the pop
- **tabs.frames_over_50_ms**: tab switch: frames over 50 ms
- **chatOpen.the_push_starts_more_than_200_ms_after_the_tap**: chat open: the push starts more than 200 ms after the tap
- **longPressKb.frames_over_50_ms**: long press with keyboard: frames over 50 ms
- **idle.animations_still_running_at_rest**: idle chat: animations still running at rest
- **keyboard_ios26.capsule_jumped_more_than_120_px_in_one_frame_whi**: keyboard ios26: capsule jumped more than 120 px in one frame while opening
- **keyboard_ios26.frames_over_50_ms**: keyboard ios26: frames over 50 ms
- **keyboard_overlay.capsule_jumped_more_than_120_px_in_one_frame_whi**: keyboard overlay: capsule jumped more than 120 px in one frame while opening
- **keyboard_stuck.capsule_jumped_more_than_120_px_in_one_frame_whi**: keyboard stuck: capsule jumped more than 120 px in one frame while opening
- **keyboard_stuck.part_of_the_screen_is_outside_the_page_dark_bloc**: keyboard stuck: part of the screen is outside the page (dark block) while WebKit keeps the short viewport
- **keyboard_stuck.frames_over_50_ms**: keyboard stuck: frames over 50 ms