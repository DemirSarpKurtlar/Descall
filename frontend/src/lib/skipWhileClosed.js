/**
 * React.memo comparator for sheets and modals that stay mounted while closed
 * (NewCreateModal, GroupAddMemberSheet, the profile modal). They take the
 * friend list / online roster and inline callbacks as props, so every presence
 * or activity event re-rendered them while closed: the 300-friend rows of the
 * "Yeni" sheet and the add-member sheet were built and sorted on each event and
 * thrown away (~300 ms of main thread per 10 s in the iPhone profile).
 *
 * Equal (= skip the render) only while the sheet was closed and stays closed.
 * Opening, closing (the render that starts the exit animation; framer's
 * AnimatePresence keeps the exiting copy by itself) and every render while open
 * go through as before.
 */
export function skipWhileClosed(isOpen = (p) => Boolean(p?.open)) {
  return (prev, next) => !isOpen(prev) && !isOpen(next);
}
