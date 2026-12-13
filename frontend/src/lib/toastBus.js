/**
 * Module-level door to the shared toast stack (ToastContext), for code that is
 * not a React component or lives in a module-level store (BadgeToast,
 * onboarding, shop). Calls made before the provider mounts are queued.
 *
 *   showToast("Görsel kopyalandı", "success")
 *   const id = showToast("Güncelleme indiriliyor", "progress", { progress: 0.2 })
 *   updateToast(id, { meta: { progress: 1 } })
 *   dismissToast(id)
 */

let handlers = null;
const pending = [];
let seq = 0;

function makeId() {
  seq += 1;
  return `tb-${Date.now().toString(36)}-${seq}`;
}

/** ToastContext registers itself here; returns the unregister function. */
export function registerToastHandlers(next) {
  handlers = next;
  while (handlers && pending.length) {
    const job = pending.shift();
    if (job.op === "show") handlers.show(job.message, job.type, { ...(job.meta || {}), id: job.id });
    else if (job.op === "update") handlers.update(job.id, job.patch);
    else if (job.op === "dismiss") handlers.dismiss(job.id);
  }
  return () => { if (handlers === next) handlers = null; };
}

export function showToast(message, type = "info", meta = null) {
  const id = meta?.id || makeId();
  if (handlers) return handlers.show(message, type, { ...(meta || {}), id }) || id;
  pending.push({ op: "show", id, message, type, meta });
  if (pending.length > 24) pending.shift();
  return id;
}

export function updateToast(id, patch) {
  if (!id) return;
  if (handlers) handlers.update(id, patch);
  else pending.push({ op: "update", id, patch });
}

export function dismissToast(id) {
  if (!id) return;
  if (handlers) handlers.dismiss(id);
  else pending.push({ op: "dismiss", id });
}
