// Every src/whatsNew/notes/<X.Y.Z>.json, bundled into the lazy whats-new chunk (Tauri only).
// The release rule (AGENTS.md "Tauri Yeni neler var"): each version bump adds its file here;
// lib/whatsNew.selftest.mjs fails when frontend/package.json's version has none.
import { sortNotes } from "../lib/whatsNew.js";

const files = import.meta.glob("./notes/*.json", { eager: true, import: "default" });

export const WHATS_NEW_NOTES = sortNotes(Object.values(files));
