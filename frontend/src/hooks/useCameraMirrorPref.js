import { useSyncExternalStore } from "react";
import { readMirrorPreference, subscribeMirrorPreference } from "../lib/cameraFacing";

const read = () => readMirrorPreference();

/** Live "Ayna görüntü" choice (Settings > Ses ve Görüntü), so an open call follows a change. */
export default function useCameraMirrorPref() {
  return useSyncExternalStore(subscribeMirrorPreference, read, read);
}
