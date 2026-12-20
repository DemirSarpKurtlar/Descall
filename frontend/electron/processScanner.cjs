'use strict';

const { execFile } = require('child_process');
const { ipcMain } = require('electron');

// Inlined minimal blocklist for main process (renderer has full version)
const BLOCKLIST = new Set([
  'svchost.exe','runtimebroker.exe','system','registry','smss.exe','csrss.exe',
  'wininit.exe','winlogon.exe','services.exe','lsass.exe','dwm.exe','explorer.exe',
  'taskhostw.exe','sihost.exe','fontdrvhost.exe','searchhost.exe','searchindexer.exe',
  'searchapp.exe','ctfmon.exe','audiodg.exe','wuauclt.exe','msiexec.exe','spoolsv.exe',
  'dllhost.exe','conhost.exe','backgroundtaskhost.exe','msmpeng.exe','nissrv.exe',
  'igfxcuiservice.exe','igfxem.exe','nvdisplay.container.exe','nvcontainer.exe',
  'textinputhost.exe','sppsvc.exe','usocoreworker.exe','startmenuexperiencehost.exe',
  'shellexperiencehost.exe','applicationframehost.exe','systemsettings.exe',
  'lockapp.exe','logonui.exe','werfault.exe','wermgr.exe','ngen.exe','ngentask.exe',
  'microsoftedgeupdate.exe','googleupdate.exe','crashreporter.exe','updater.exe',
  'setup.exe','unins000.exe','uninstall.exe','installer.exe','compattelrunner.exe',
  'cmd.exe','powershell.exe','pwsh.exe','windowsterminal.exe','windows terminal.exe',
  'wt.exe','openconsole.exe','notepad.exe','calc.exe','calculator.exe','calculatorapp.exe',
  'snippingtool.exe','screensketch.exe','mmc.exe','control.exe','regedit.exe',
  'bash.exe','wsl.exe','wslhost.exe','widgets.exe','widgetservice.exe',
  'msedgewebview2.exe','securityhealthhost.exe','smartscreen.exe','searchui.exe',
  'gamebar.exe','gamebarftw.exe',
]);

/**
 * Running process names, deduplicated case-insensitively, filtered against the system
 * blocklist, in tasklist order (roughly oldest first). `keepCase` keeps each process's own
 * casing ("MyGame-Win64-Shipping.exe"); otherwise lowercase.
 */
function getRawProcessList({ keepCase = false } = {}) {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((resolve) => {
    // execFile, not exec: no cmd.exe shell and no pipe to find.exe.
    // A shell pipe such as `tasklist | find /I "Descall.exe"` opens a
    // visible Windows Terminal window. windowsHide covers tasklist itself.
    execFile(
      'tasklist.exe',
      ['/FO', 'CSV', '/NH'],
      { timeout: 8000, windowsHide: true },
      (err, stdout) => resolve(err || !stdout ? [] : parseTasklist(stdout, { keepCase })),
    );
  });
}

/** tasklist /FO CSV /NH output -> names (see getRawProcessList). */
function parseTasklist(stdout, { keepCase = false } = {}) {
  const names = new Map();
  for (const line of String(stdout).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // CSV format: "process.exe","pid","session","num","mem"
    const match = trimmed.match(/^"([^"]+)"/);
    if (!match) continue;
    const name = match[1].toLowerCase();
    if (BLOCKLIST.has(name) || names.has(name)) continue;
    names.set(name, keepCase ? match[1] : name);
  }
  return [...names.values()];
}

/**
 * scanProcessDetails: `{ names, foreground }` with the names newest first. tasklist lists
 * processes roughly in start order, so the reverse puts the most recently started game first
 * (src/lib/activityPick.js). Main has no cheap foreground-window read, so `foreground` is null.
 */
function detailsFromList(list) {
  return { names: [...list].reverse(), foreground: null };
}

/** assertSender(event, channel) throws for an untrusted sender (main.cjs passes assertTrustedSender). */
function registerProcessScannerIPC({ assertSender } = {}) {
  ipcMain.handle('scan-processes', async (event, opts) => {
    if (typeof assertSender === 'function') assertSender(event, 'scan-processes');
    const detail = Boolean(opts && opts.detail);
    try {
      const list = await getRawProcessList({ keepCase: detail });
      return detail ? detailsFromList(list) : list;
    } catch {
      return detail ? { names: [], foreground: null } : [];
    }
  });
}

module.exports = { registerProcessScannerIPC, getRawProcessList, parseTasklist, detailsFromList };
