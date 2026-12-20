/**
 * App-level host of Descall Yılın (lazy in App.jsx, like StoryHost). Opens the player on
 * `descall:year-open` (banner, ring, notice, a friend's "Senin Yılın da hazır" button) and on the
 * push / deep link `/?year=1`; the desktop notice card sits bottom right until the story was
 * seen or "Sonra" was pressed (this session). Opening marks the recap seen.
 */
import { useCallback, useEffect, useState } from "react";
import { isPhoneLayout } from "../../lib/stories/layout.js";
import { YEAR_OPEN_EVENT, markYear, refreshYear, takePendingYearOpen, takeYearDeepLink, useYearRecap } from "../../lib/yearRecap/store.js";
import YearPlayer from "./YearPlayer.jsx";
import { YearNotice } from "./YearEntry.jsx";

const LATER_KEY = "descall:year-notice-later";

export default function YearHost({ me }) {
  const { loaded, view } = useYearRecap();
  // The player keeps the view it was opened with (marking it seen must not restart the story).
  const [openView, setOpenView] = useState(null);
  const [wantOpen, setWantOpen] = useState(false);
  const [later, setLater] = useState(() => {
    try {
      return sessionStorage.getItem(LATER_KEY) === "1";
    } catch {
      return false;
    }
  });

  const request = useCallback(() => setWantOpen(true), []);

  useEffect(() => {
    window.addEventListener(YEAR_OPEN_EVENT, request);
    if (takePendingYearOpen()) request();
    if (takeYearDeepLink()) request();
    return () => window.removeEventListener(YEAR_OPEN_EVENT, request);
  }, [request]);

  useEffect(() => {
    if (!wantOpen) return;
    if (!loaded) {
      void refreshYear();
      return;
    }
    setWantOpen(false);
    if (view?.recap && view.available !== false) {
      setOpenView(view);
      if (!view.seen) void markYear("seen");
    }
  }, [wantOpen, loaded, view]);

  const close = useCallback(() => setOpenView(null), []);
  const onLater = () => {
    setLater(true);
    try {
      sessionStorage.setItem(LATER_KEY, "1");
    } catch {
      /* private mode */
    }
  };

  return (
    <>
      {!openView && !later && !isPhoneLayout() ? <YearNotice onLater={onLater} /> : null}
      {openView ? <YearPlayer view={openView} me={me} onClose={close} /> : null}
    </>
  );
}
