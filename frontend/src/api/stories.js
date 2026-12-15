// TEMPORARY PLACEHOLDER (claude/stories-viewer): the stories core branch owns this file.
// Drop this commit at merge; the viewer / composer reach these calls through
// src/lib/stories/client.js, which falls back to the REST paths of the build spec.
import { authedRequest } from "./authedHttp";

const enc = encodeURIComponent;
export const getStoryFeed = () => authedRequest("/api/stories/feed");
export const getUserStories = (userId) => authedRequest(`/api/stories/user/${enc(userId)}`);
export const deleteStory = (id) => authedRequest(`/api/stories/${enc(id)}`, { method: "DELETE" });
export const viewStory = (id) => authedRequest(`/api/stories/${enc(id)}/view`, { method: "POST", body: {} });
export const reactStory = (id, reaction) => authedRequest(`/api/stories/${enc(id)}/react`, { method: "POST", body: { reaction } });
export const replyStory = (id, text) => authedRequest(`/api/stories/${enc(id)}/reply`, { method: "POST", body: { text } });
export const getStoryViewers = (id) => authedRequest(`/api/stories/${enc(id)}/viewers`);
export const muteStoryUser = (userId) => authedRequest(`/api/stories/mutes/${enc(userId)}`, { method: "PUT", body: {} });
export const unmuteStoryUser = (userId) => authedRequest(`/api/stories/mutes/${enc(userId)}`, { method: "DELETE" });
