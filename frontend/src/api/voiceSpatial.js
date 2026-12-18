import { authedRequest } from "./authedHttp";

/** 3D Ses yerleşimi (backend routes/voiceSpatial.js). Tablo yoksa GET `{ ready: false }`, PUT 503 not_ready. */
export const getVoiceSpatialLayout = () => authedRequest("/api/voice-spatial");
export const saveVoiceSpatialLayout = (layout) => authedRequest("/api/voice-spatial", { method: "PUT", body: { layout } });
