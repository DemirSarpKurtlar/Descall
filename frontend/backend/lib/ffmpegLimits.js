"use strict";

/**
 * Memory limits for the bundled ffmpeg. Render runs the API in 512 MB, and ffmpeg starts one
 * decoder thread per HOST core (not per CPU share), each with its own frames: one 4K iPhone
 * clip peaked at ~750 MB with 16 threads and the whole server was killed (out of memory,
 * 20 and 25 Dec 2026). With one thread the same clip needs ~215 MB, and on half a CPU more
 * threads never made it faster.
 *
 * Every ffmpeg call that reads a video or GIF starts with `INPUT` (before its `-i`), an
 * encode also has `OUTPUT` before its output file, and encodes go through `oneEncode` so two
 * uploads at the same time never add up.
 */
const INPUT = Object.freeze(["-filter_threads", "1", "-filter_complex_threads", "1", "-threads", "1"]);
const OUTPUT = Object.freeze(["-threads", "1"]);

let tail = Promise.resolve();

/** Runs `job` after every earlier encode ended (its own time limit starts only then). */
function oneEncode(job) {
  const run = tail.then(job, job);
  tail = run.catch(() => {});
  return run;
}

module.exports = { INPUT, OUTPUT, oneEncode };
