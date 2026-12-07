// Sürüm notları: built at build time from docs/release-notes (virtual:support-releases),
// loaded only when this page opens. The notes are Turkish; other languages get a line saying so.
import { useMemo, useState } from "react";
import Icon from "../Icon.jsx";
import { tx, activeLocale } from "../i18n.js";
import releases from "virtual:support-releases";

const PLATFORM_ICON = { windows: "WindowsLogo", iphone: "AppleLogo", android: "AndroidLogo", web: "Browser" };
const FILTERS = ["all", "windows", "iphone", "android", "web"];
const PAGE = 10;

/** Versions with only the sections for one platform ("all" = everything). Pure. */
export function filterReleases(list, platform) {
  if (platform === "all") return list;
  return list
    .map((v) => ({ ...v, sections: v.sections.filter((s) => s.platforms.includes(platform)) }))
    .filter((v) => v.sections.length);
}

export default function Releases() {
  const [platform, setPlatform] = useState("all");
  const [shown, setShown] = useState(PAGE);
  const list = useMemo(() => filterReleases(releases, platform), [platform]);
  const locale = activeLocale();
  return (
    <div className="sup-wrap sup-narrow">
      <div className="sup-ttl">
        <h1>{tx("rel.title")}</h1>
        <p className="sup-sub sup-sub-l">{tx("rel.sub")}</p>
        {locale !== "tr" ? (
          <p className="sup-call sup-info sup-call-inline">
            <Icon name="Globe" size={18} />
            <span>{tx("rel.turkish")}</span>
          </p>
        ) : null}
      </div>
      <div className="sup-filt" role="group" aria-label={tx("rel.title")}>
        {FILTERS.map((f) => (
          <button key={f} type="button" className={`sup-chip ${platform === f ? "on" : ""}`} aria-pressed={platform === f} onClick={() => { setPlatform(f); setShown(PAGE); }}>
            {f !== "all" ? <Icon name={PLATFORM_ICON[f]} size={16} /> : null}
            {tx(f === "all" ? "rel.all" : `rel.plat.${f}`)}
          </button>
        ))}
      </div>
      {!list.length ? <p className="sup-card sup-empty-line">{tx("rel.none")}</p> : null}
      <ol className="sup-tl">
        {list.slice(0, shown).map((v, i) => (
          <li key={v.version} className="sup-ver">
            <div className="sup-ver-l">
              <b>{v.version}</b>
              {i === 0 && platform === "all" ? <span className="sup-chip sup-chip-brand">{tx("rel.latest")}</span> : null}
            </div>
            <div className="sup-card sup-ver-c" lang="tr">
              {v.sections.map((s, j) => (
                <section key={j}>
                  <h3 lang={s.title ? "tr" : locale}>{s.title || (s.desktop ? tx("rel.desktop") : tx("rel.changes"))}</h3>
                  <ul>
                    {s.items.map((it, k) => (
                      <li key={k}>
                        <span className={`sup-tag sup-tag-${s.tag}`} lang={locale}>{tx(`rel.tag.${s.tag}`)}</span>
                        <span className="sup-rt">{it}</span>
                        <span className="sup-rp">
                          {s.platforms.map((p) => <Icon key={p} name={PLATFORM_ICON[p]} size={16} label={tx(`rel.plat.${p}`)} />)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </li>
        ))}
      </ol>
      {list.length > shown ? (
        <p className="sup-c">
          <button type="button" className="sup-ghost" onClick={() => setShown((n) => n + PAGE)}>
            <Icon name="CaretDown" size={16} />
            {tx("rel.more")}
          </button>
        </p>
      ) : null}
    </div>
  );
}
