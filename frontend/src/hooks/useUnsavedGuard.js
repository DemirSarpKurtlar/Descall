import { useEffect, useRef } from "react";
import { addLeaveGuard } from "../lib/unsavedGuard";

/**
 * While `dirty`, leaving the page through the Server Settings desk is blocked and
 * `onBlocked(reason)` runs (shake the bar). A second blocked attempt is still blocked: the
 * bar then offers "Değişiklikleri at", so nobody is ever stuck.
 */
export default function useUnsavedGuard(dirty, onBlocked) {
  const cb = useRef(onBlocked);
  cb.current = onBlocked;
  useEffect(() => {
    if (!dirty) return undefined;
    return addLeaveGuard((reason) => {
      cb.current?.(reason);
      return true;
    });
  }, [dirty]);
}
