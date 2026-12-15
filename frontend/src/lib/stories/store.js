// TEMPORARY PLACEHOLDER (claude/stories-viewer): the stories core branch owns this file.
// Drop this commit at merge. Minimal feed store with the names of the build spec so the
// viewer / composer can be built and tested on their own.
import { useSyncExternalStore } from "react";
import { getStoryFeed, viewStory } from "../../api/stories.js";

const listeners = new Set();
let state = { ready: false, loading: false, me: { stories: [] }, people: [], upload: null };
const emit = () => { for (const fn of listeners) fn(); };
const set = (patch) => { state = { ...state, ...patch }; emit(); };

export function subscribeStories(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export const getStoriesState = () => state;

let inflight = null;
export function refreshStories() {
  if (inflight) return inflight;
  set({ loading: true });
  inflight = getStoryFeed()
    .then((out) => set({ ready: Boolean(out?.ready), me: out?.me || { stories: [] }, people: Array.isArray(out?.people) ? out.people : [], loading: false }))
    .catch(() => set({ loading: false }))
    .finally(() => { inflight = null; });
  return inflight;
}

export function markStorySeen(storyId) {
  if (!storyId) return;
  let changed = false;
  const people = state.people.map((p) => {
    if (!p?.stories?.some((s) => s.id === storyId && !s.seen)) return p;
    changed = true;
    const stories = p.stories.map((s) => (s.id === storyId ? { ...s, seen: true } : s));
    return { ...p, stories, allSeen: stories.every((s) => s.seen) };
  });
  if (changed) set({ people });
  viewStory(storyId).catch(() => {});
}

export function setUploadState(upload) {
  set({ upload: upload || null });
}

export function useStoryFeed() {
  return useSyncExternalStore(subscribeStories, getStoriesState, getStoriesState);
}
export function useStoryUpload() {
  return useSyncExternalStore(subscribeStories, () => state.upload, () => state.upload);
}

export function openStoryViewer(detail = {}) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("descall:story-view", { detail }));
}
export function openStoryComposer(detail = {}) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("descall:story-compose", { detail }));
}
