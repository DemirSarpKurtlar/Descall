/**
 * What a friend sees on someone's Descall Yılın story (draft A friendView): "<Ayşe>'nin
 * listesinde 1 numarasın" + "Bu yıl birlikte N dakika konuştunuz. Bunu yalnızca sen görüyorsun."
 * (GET /api/year/about/:ownerId, which answers 404 to anyone not on the owner's live top 3), and
 * "Senin Yılın da hazır · Aç" when the viewer's own recap is ready. Only the viewer's own line.
 */
import { memo, useEffect, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { getYearAbout } from "../../api/yearRecap.js";
import { trGenitive } from "../../lib/trSuffix.js";
import { fmtNum } from "../../lib/yearRecap/model.js";
import { entryState } from "../../lib/yearRecap/model.js";
import { openYearRecap, useYearRecap } from "../../lib/yearRecap/store.js";
import { av, ic } from "./yearEngine.js";
import "../../styles/descall-year.css";

const cache = new Map();

function YearYou({ ownerId, me, onOpenOwn }) {
  const { t, locale } = useLocale();
  const { view } = useYearRecap();
  const [about, setAbout] = useState(() => cache.get(String(ownerId)) ?? null);
  useEffect(() => {
    const id = String(ownerId || "");
    if (!id || cache.has(id)) return undefined;
    let off = false;
    getYearAbout(id)
      .then((r) => {
        const v = r && r.rank ? r : false;
        cache.set(id, v);
        if (!off) setAbout(v);
      })
      .catch(() => {
        cache.set(id, false);
        if (!off) setAbout(false);
      });
    return () => {
      off = true;
    };
  }, [ownerId]);
  const own = entryState(view).ring;
  if (!about && !own) return null;
  const ownerName = about?.owner?.name || about?.owner?.username || "";
  return (
    <div className="dyr dyr-you" data-testid="dyr-you">
      {about ? (
        <div className="gl">
          <span dangerouslySetInnerHTML={{ __html: av({ name: me?.displayName || me?.username || "?", url: me?.avatarUrl || null, hue: 228 }, 40) }} />
          <span className="yl">
            <b>{t("dyr.youRank", { owner: ownerName, ownerGen: trGenitive(ownerName), rank: about.rank })}</b>
            <br />
            <span>{t("dyr.youLine", { n: fmtNum(about.minutes, locale) })}</span>
          </span>
        </div>
      ) : null}
      {own ? (
        <div className="dyr dyr-cta">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpenOwn?.();
              openYearRecap({ from: "friend" });
            }}
            data-testid="dyr-you-cta"
          >
            <span dangerouslySetInnerHTML={{ __html: ic("Sparkle", 18) }} />
            {t("dyr.youCta")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default memo(YearYou);
