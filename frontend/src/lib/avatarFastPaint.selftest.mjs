// Avatars draw the photo, not initials, as soon as they can (Dec 2026 owner report:
// DM / group list showed initials first on every platform).
// Run: node src/lib/avatarFastPaint.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isImmutableAvatarUrl, resolveAvatarUrl } from "./userProfile.js";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");

// 1. One picture = one URL: unique uploads and Google photos get no cache-buster.
const supa = "https://abc.supabase.co/storage/v1/object/public/media/avatars/1796545103809-5s88j2u-av1.jpg";
const supaOld = "https://abc.supabase.co/storage/v1/object/public/media/avatars/1763900000000-abc1234.png";
const goog = "https://lh3.googleusercontent.com/a/ACg8ocJs=s96-c";
for (const url of [supa, supaOld, goog]) {
  assert.equal(isImmutableAvatarUrl(url), true, url);
  const a = resolveAvatarUrl({ avatarUrl: url, updated_at: "2026-12-01T10:00:00Z" });
  const b = resolveAvatarUrl({ avatarUrl: url, avatarVersion: "2026-12-06T18:00:00Z" });
  const c = resolveAvatarUrl({ avatarUrl: url });
  assert.equal(a, url);
  assert.equal(b, url);
  assert.equal(c, url);
}
// Other hosts keep the version so a replaced file still refreshes.
assert.equal(isImmutableAvatarUrl("https://cdn.example.com/u/1.png"), false);
assert.match(resolveAvatarUrl({ avatarUrl: "https://cdn.example.com/u/1.png", updated_at: "2026-12-01" }), /\?v=\d+$/);
assert.equal(isImmutableAvatarUrl("https://abc.supabase.co/storage/v1/object/public/media/avatars/me.png"), false);

// 2. Avatar.jsx: painted memory, checks before paint, eager by default.
const avatar = read("../components/ui/Avatar.jsx");
assert.match(avatar, /const painted = new Set\(\)/, "painted memory");
assert.match(avatar, /rememberPaintedAvatar\(src\)/, "a good load is remembered");
assert.match(avatar, /const visible = loaded \|\| \(showImage && knownPainted\)/, "known picture shows in the first frame");
assert.match(avatar, /!\(showImage && visible\)/, "letter only while nothing can be shown");
assert.ok((avatar.match(/useBeforePaint\(\(\) =>/g) || []).length >= 2, "identity reset + ready check run before paint");
assert.match(avatar, /const eager = loadingProp !== "lazy" && loadingProp !== false;/, "eager unless asked for lazy");
assert.doesNotMatch(avatar, /size >= 56/, "small avatars are no longer lazy");

// 3. Group photo: small AVIF copy with a fallback to the original.
const group = read("../components/groups/GroupIcon.jsx");
assert.match(group, /preferAvif\(original\)/);
assert.match(group, /setAvifFailedUrl\(original\)/);
assert.match(group, /loading="eager"/);

// 4. Public uploads carry a long cache lifetime (unique names never change).
const media = read("../../backend/routes/media.js");
assert.match(media, /const PUBLIC_CACHE_SECONDS = "31536000";/);
assert.ok((media.match(/cacheControl: PUBLIC_CACHE_SECONDS/g) || []).length >= 2, "original + AVIF sibling");

// 5. The long member list stays lazy.
assert.match(read("../components/servers/ServerMembersPanel.jsx"), /user=\{m\.user\} loading="lazy"/);

console.log("avatarFastPaint selftest OK");
