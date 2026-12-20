/**
 * Descall Yılın entry gates (eager). The banner and the story-strip ring are drawn by the lazy
 * YearEntry.jsx (deck numbers, art, descall-year.css); these gates read only the store and
 * mount it once a recap is ready, which is also when the chunk is fetched. Before that nothing
 * is drawn, exactly as before (the recap itself arrives after boot).
 */
import { Suspense, useEffect } from "react";
import { entryState } from "../../lib/yearRecap/entry.js";
import { dismissedLocally, useYearRecap } from "../../lib/yearRecap/store.js";
import { preloadableLazy } from "../../lib/preloadableLazy";

const load = () => import("./YearEntry.jsx");
const BannerChunk = preloadableLazy(() => load().then((m) => ({ default: m.YearBanner })));
const RingChunk = preloadableLazy(() => load().then((m) => ({ default: m.YearRingCell })));

export function preloadYearEntry() {
  return Promise.all([BannerChunk.preload(), RingChunk.preload()]).catch(() => {});
}

function useGate() {
  const { view } = useYearRecap();
  const st = entryState(view, { dismissedLocal: dismissedLocally() });
  const ready = Boolean(st.ring);
  useEffect(() => {
    if (ready) void preloadYearEntry();
  }, [ready]);
  return st;
}

export function YearBanner(props) {
  const st = useGate();
  if (!st.banner) return null;
  return (
    <Suspense fallback={null}>
      <BannerChunk {...props} />
    </Suspense>
  );
}

export function YearRingCell(props) {
  const st = useGate();
  if (!st.ring) return null;
  return (
    <Suspense fallback={null}>
      <RingChunk {...props} />
    </Suspense>
  );
}
