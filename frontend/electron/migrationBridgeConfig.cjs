'use strict';

/**
 * Electron -> Tauri migration bridge switch. ON since 4.5.0 (owner, 13 Dec 2026: the Rust
 * app is the main desktop app, Electron users move over by themselves). 4.5.0 is the last
 * Electron build: it is the bridge. With the flag on, main.cjs loads migrationBridge.cjs,
 * which acts only on a server plan signed with a key pinned below; the server decides who
 * moves (Yönetici Paneli > Operasyon > Masaüstü geçişi: kill switch, allowlist, percent).
 * With no key pinned the bridge never acts, even when the flag is on.
 */
module.exports = Object.freeze({
  MIGRATION_BRIDGE_ENABLED: true,
  // Owner's plan key, key id 07db6a323b895041 (20 Nov 2026). Private half: Render env
  // DESKTOP_MIGRATION_PLAN_KEY only. Inert until MIGRATION_BRIDGE_ENABLED is true.
  PLAN_PUBLIC_KEYS: Object.freeze(['MCowBQYDK2VwAyEArlOiXuRiUhopWEUzb7kROEFfT53k1zF5jUcsGE4VmLg=']),
  // The API origin the app itself uses (VITE_API_BASE_URL). api.descall.com has no DNS record.
  API_BASE: 'https://des-call.onrender.com',
});
