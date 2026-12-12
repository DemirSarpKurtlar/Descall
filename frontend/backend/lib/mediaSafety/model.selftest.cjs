"use strict";

/* node backend/lib/mediaSafety/model.selftest.cjs */

const assert = require("assert");
const m = require("./model");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log("ok -", name);
}

test("normalizeVerdict drops unknown names, clamps, keeps the strongest per category", () => {
  const v = m.normalizeVerdict({
    categories: [
      { category: "gore", confidence: 0.4 },
      { category: "GORE", confidence: 0.6 },
      { category: "weapons", confidence: 0.9 },
      { category: "self_harm", confidence: 7 },
      { category: "none", confidence: "x" },
    ],
  });
  assert.deepStrictEqual(v, [
    { category: "self_harm", confidence: 1 },
    { category: "gore", confidence: 0.6 },
    { category: "none", confidence: 0 },
  ]);
  assert.deepStrictEqual(m.normalizeVerdict(null), []);
  assert.deepStrictEqual(m.normalizeVerdict([{ category: "none", confidence: 0.99 }]), [{ category: "none", confidence: 0.99 }]);
});

test("clean image is allowed", () => {
  const d = m.decide([{ category: "none", confidence: 0.98 }]);
  assert.strictEqual(d.action, "allow");
  assert.strictEqual(d.quarantine, false);
  assert.strictEqual(d.top, "none");
  assert.strictEqual(m.decide([]).action, "allow");
});

test("sexual_minors at a reasonable confidence blocks, quarantines, urgent + critical", () => {
  for (const c of [0.3, 0.55, 1]) {
    const d = m.decide([{ category: "sexual_minors", confidence: c }]);
    assert.strictEqual(d.action, "block", `conf ${c}`);
    assert.strictEqual(d.quarantine, true);
    assert.strictEqual(d.urgent, true);
    assert.strictEqual(d.critical, true);
    assert.strictEqual(d.top, "sexual_minors");
  }
  const low = m.decide([{ category: "sexual_minors", confidence: 0.15 }]);
  assert.strictEqual(low.action, "queue");
  assert.strictEqual(low.urgent, true);
  assert.strictEqual(low.quarantine, false);
  assert.strictEqual(low.critical, false);
  assert.strictEqual(m.decide([{ category: "sexual_minors", confidence: 0.05 }]).action, "allow");
});

test("explicit / gore: high blocks, medium queues, low allows", () => {
  for (const cat of ["sexual_explicit", "gore"]) {
    const high = m.decide([{ category: cat, confidence: 0.9 }]);
    assert.strictEqual(high.action, "block");
    assert.strictEqual(high.quarantine, false);
    assert.strictEqual(high.critical, false);
    assert.strictEqual(m.decide([{ category: cat, confidence: 0.6 }]).action, "queue");
    assert.strictEqual(m.decide([{ category: cat, confidence: 0.2 }]).action, "allow");
  }
});

test("self_harm / hate_symbol queue at medium, never block", () => {
  for (const cat of ["self_harm", "hate_symbol"]) {
    assert.strictEqual(m.decide([{ category: cat, confidence: 0.99 }]).action, "queue");
    assert.strictEqual(m.decide([{ category: cat, confidence: 0.3 }]).action, "allow");
  }
});

test("the strongest rule wins, sexual_minors leads the reasons", () => {
  const d = m.decide([
    { category: "self_harm", confidence: 0.9 },
    { category: "sexual_minors", confidence: 0.4 },
    { category: "sexual_explicit", confidence: 0.95 },
  ]);
  assert.strictEqual(d.action, "block");
  assert.strictEqual(d.top, "sexual_minors");
  assert.deepStrictEqual(d.reasons, ["sexual_minors", "sexual_explicit", "self_harm"]);
  assert.ok(m.isBlocked(d));
});

test("kindOf and purposes", () => {
  assert.strictEqual(m.kindOf("image/png"), "image");
  assert.strictEqual(m.kindOf("image/gif"), "animated");
  assert.strictEqual(m.kindOf("image/webp", { animated: true }), "animated");
  assert.strictEqual(m.kindOf("video/mp4"), "video");
  assert.strictEqual(m.kindOf("audio/webm"), null);
  assert.strictEqual(m.kindOf("application/pdf"), null);
  assert.strictEqual(m.cleanPurpose("avatar"), "avatar");
  assert.strictEqual(m.cleanPurpose("whatever"), "public");
});

test("frame plans", () => {
  assert.deepStrictEqual(m.videoFramePlan(100), [10, 35, 60, 85]);
  assert.deepStrictEqual(m.videoFramePlan(null), [0, 1, 3, 6]);
  assert.deepStrictEqual(m.videoFramePlan(0.5), [0]);
  assert.strictEqual(m.parseFfmpegDuration("  Duration: 00:01:02.50, start: 0"), 62.5);
  assert.strictEqual(m.parseFfmpegDuration("Duration: N/A"), null);
  assert.deepStrictEqual(m.animatedFramePlan(1), [0]);
  assert.deepStrictEqual(m.animatedFramePlan(9), [0, 4]);
});

test("LRU: ttl, eviction, recency", () => {
  let t = 0;
  const lru = m.createLru({ max: 2, ttlMs: 100, now: () => t });
  lru.set("a", 1);
  lru.set("b", 2);
  assert.strictEqual(lru.get("a"), 1); // a is now most recent
  lru.set("c", 3); // evicts b
  assert.strictEqual(lru.get("b"), null);
  assert.strictEqual(lru.get("a"), 1);
  t = 200;
  assert.strictEqual(lru.get("a"), null);
  assert.strictEqual(lru.size, 1);
});

test("re-scan queue: bounded, dedupes, retries then gives up", () => {
  let t = 0;
  const q = m.createRescanQueue({ max: 2, now: () => t });
  assert.strictEqual(q.add({ sha256: "1", path: "p1" }).added, true);
  assert.strictEqual(q.add({ sha256: "1", path: "p1" }).added, false);
  q.add({ sha256: "2", path: "p2" });
  const r = q.add({ sha256: "3", path: "p3" });
  assert.strictEqual(r.dropped.sha256, "1");
  assert.strictEqual(q.size, 2);
  assert.strictEqual(q.due().length, 0);
  t = m.RETRY_DELAYS_MS[0];
  const due = q.due(5);
  assert.strictEqual(due.length, 2);
  const it = due[0];
  q.start(it);
  assert.strictEqual(q.due(5).length, 1, "a running item is not handed out twice");
  for (let i = 1; i < m.MAX_ATTEMPTS; i += 1) assert.strictEqual(q.failed(it), true);
  assert.strictEqual(q.failed(it), false);
  assert.strictEqual(q.size, 1);
});

test("quarantine path stays inside the allowed private folder", () => {
  assert.strictEqual(m.quarantinePath("messages/2026/abc.png", "image/png"), "quarantine/images/abc.png");
  assert.strictEqual(m.quarantinePath("x/../../evil name.mp4", "video/mp4"), "quarantine/files/evilname.mp4");
});

test("sha256 is hex", () => {
  assert.match(m.sha256(Buffer.from("x")), /^[0-9a-f]{64}$/);
});

console.log(`mediaSafety model selftest: ${passed} passed`);
