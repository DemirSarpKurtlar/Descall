'use strict';

/**
 * Is a game or another full-screen app in front? (Dec 2026, owner report
 * "otomatik güncelleme oyunda da yapıyo".) Windows answers that itself with
 * SHQueryUserNotificationState, the same call Focus Assist uses to hold
 * notifications while a game runs:
 *   QUNS_BUSY (2)                  a full-screen app (borderless included) or presentation settings
 *   QUNS_RUNNING_D3D_FULL_SCREEN (3) an exclusive full-screen Direct3D app
 *   QUNS_PRESENTATION_MODE (4)     presentation mode
 * Electron has no binding for it, so main asks Windows PowerShell 5.1 (on every
 * Windows 10 / 11) once, through a P/Invoke built with reflection emit: no
 * Add-Type, so no C# compiler runs. It is only asked while a staged update would
 * otherwise install (updateDeferral.cjs), at most once per TTL_MS, hidden, at
 * below-normal priority. A failure is "unknown" (the renderer's game detection
 * still holds the update); after MAX_FAILURES in a row it rests for REST_MS.
 */

const TTL_MS = 60 * 1000;
const TIMEOUT_MS = 8000;
const MAX_FAILURES = 3;
const REST_MS = 30 * 60 * 1000;
const BUSY_STATES = new Set([2, 3, 4]);

const PROBE_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$n = New-Object System.Reflection.AssemblyName('DescallQuns')",
  '$a = [System.Reflection.Emit.AssemblyBuilder]::DefineDynamicAssembly($n, [System.Reflection.Emit.AssemblyBuilderAccess]::Run)',
  "$m = $a.DefineDynamicModule('DescallQuns')",
  "$t = $m.DefineType('DescallQuns', 'Public,Class')",
  "$p = $t.DefinePInvokeMethod('SHQueryUserNotificationState', 'shell32.dll', [System.Reflection.MethodAttributes]'Public,Static,PinvokeImpl', [System.Reflection.CallingConventions]::Standard, [int], [Type[]]@([int].MakeByRefType()), [System.Runtime.InteropServices.CallingConvention]::Winapi, [System.Runtime.InteropServices.CharSet]::Unicode)",
  '$p.SetImplementationFlags([System.Reflection.MethodImplAttributes]::PreserveSig)',
  '$q = $t.CreateType()',
  '$s = 0',
  '$hr = $q::SHQueryUserNotificationState([ref]$s)',
  "'QUNS:{0}:{1}' -f $hr, $s",
].join('\n');

function isFullscreenState(state) {
  return BUSY_STATES.has(Number(state));
}

/** @returns {{ ok: boolean, state: number|null }} */
function parseProbeOutput(stdout) {
  const m = String(stdout || '').match(/QUNS:(-?\d+):(-?\d+)/);
  if (!m) return { ok: false, state: null };
  if (Number(m[1]) !== 0) return { ok: false, state: null };
  return { ok: true, state: Number(m[2]) };
}

function encodedCommand(script = PROBE_SCRIPT) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function powershellPath(env = process.env) {
  const root = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  return `${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
}

function probeArgs() {
  return ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedCommand()];
}

/**
 * @param {object} deps
 * @param {string} [deps.platform]
 * @param {Function} deps.execFile child_process.execFile
 * @param {Function} [deps.lowerPriority] (pid) => void
 * @param {object} [deps.log]
 * @param {Function} [deps.now]
 */
function createFullscreenProbe({ platform = process.platform, execFile, lowerPriority, log, now = Date.now, env = process.env } = {}) {
  const enabled = platform === 'win32' && typeof execFile === 'function';
  let checkedAt = 0;
  let busy = false;
  let lastState = null;
  let failures = 0;
  let restUntil = 0;
  let inflight = null;

  function peek(at = now()) {
    return { enabled, busy, state: lastState, fresh: checkedAt > 0 && at - checkedAt < TTL_MS, resting: at < restUntil };
  }

  /** Whether a refresh would run now (enabled, not resting, cache stale, none in flight). */
  function due(at = now()) {
    if (!enabled || inflight) return false;
    if (at < restUntil) return false;
    return !(checkedAt > 0 && at - checkedAt < TTL_MS);
  }

  function refresh() {
    if (!enabled) return Promise.resolve(false);
    if (inflight) return inflight;
    inflight = new Promise((resolve) => {
      let child = null;
      const done = (ok, state) => {
        const at = now();
        checkedAt = at;
        if (ok) {
          failures = 0;
          lastState = state;
          busy = isFullscreenState(state);
        } else {
          failures += 1;
          // Unknown: let go of an earlier "busy" so a broken probe cannot hold updates forever.
          busy = false;
          lastState = null;
          if (failures >= MAX_FAILURES) {
            restUntil = at + REST_MS;
            failures = 0;
            log?.warn?.('[updater] full-screen probe failed repeatedly; resting 30 min');
          }
        }
        inflight = null;
        resolve(busy);
      };
      try {
        child = execFile(
          powershellPath(env),
          probeArgs(),
          { timeout: TIMEOUT_MS, windowsHide: true },
          (err, stdout) => {
            if (err) return done(false, null);
            const parsed = parseProbeOutput(stdout);
            done(parsed.ok, parsed.state);
          },
        );
        if (child?.pid && typeof lowerPriority === 'function') {
          try { lowerPriority(child.pid); } catch (_) { /* priority is a courtesy */ }
        }
      } catch (_) {
        done(false, null);
      }
    });
    return inflight;
  }

  return { enabled, peek, due, refresh };
}

module.exports = {
  TTL_MS,
  REST_MS,
  MAX_FAILURES,
  PROBE_SCRIPT,
  isFullscreenState,
  parseProbeOutput,
  encodedCommand,
  powershellPath,
  probeArgs,
  createFullscreenProbe,
};
