/**
 * Permission names for the role editor and the channel overrides modal: one source with the
 * iPhone hub (svh.p_<KEY>, present in all 7 locales). The flat phrases had no "Timeout
 * members" / "Manage nicknames" and no CREATE_EVENTS / MANAGE_EVENTS / DEAFEN_MEMBERS entry,
 * so those showed in English or as raw keys (owner report, Dec 2026). `fallback` (English)
 * is used only for a key the catalog lacks.
 */
export function permLabel(t, key, fallback) {
  const hubKey = `svh.p_${key}`;
  const hub = t(hubKey);
  if (hub && hub !== hubKey) return hub;
  return t(fallback || key);
}
