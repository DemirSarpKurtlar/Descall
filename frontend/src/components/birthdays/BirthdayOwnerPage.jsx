/**
 * The birthday person's page (draft B screen 2): the profile card in its celebration look (banner
 * with confetti and balloons, gold ring, "DOĞUM GÜNÜ" ribbon, "Bugün senin günün" summary,
 * Hakkında) next to "Gelen kutlamalar": gifts (Kuşan opens Market 2.0 gifts / inventory), cards
 * (Yanıtla opens the chat), typed wishes grouped in one row. Desktop main area (ChatPanel) or a
 * full-screen layer on phones (BirthdayHost). Only on the day, only with visibility "Arkadaşlar".
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLocale } from "../../context/LocaleContext";
import { Avatar } from "../ui/Avatar";
import { Cake, ChevronLeft, ChevronRight, Confetti as ConfettiIcon } from "../ui/Icon.jsx";
import { getMyBirthday } from "../../api/birthdays.js";
import { directPath } from "../../lib/appRoutes.js";
import { celebratedLine, GIFT_CAT_KEYS, groupIncoming } from "../../lib/birthdays/model.js";
import { requestShop2Focus } from "../../lib/shop2Look.js";
import { resolveDisplayName } from "../../lib/userProfile";
import { subscribeBirthdays } from "../../lib/birthdays/store.js";
import { formatTime } from "../../i18n/format.js";
import { Balloons, Confetti, GoldRing, Sparkles } from "./BirthdayArt.jsx";
import { useItemName } from "../shop2/Shop2Art.jsx";
import "../../styles/birthday.css";

const STARS = [
  [0.27, 0.06, 0.6], [0.07, 0.22, 0.45], [0.45, 0.13, 0.5], [0.04, 0.5, 0.5], [0.03, 0.62, 0.7],
  [0.95, 0.36, 0.45], [0.73, 0.6, 0.6], [0.88, 0.62, 0.8], [0.54, 0.66, 0.7], [0.83, 0.85, 0.5],
  [0.43, 0.88, 0.6], [0.65, 0.86, 0.8], [0.25, 0.9, 0.5], [0.78, 0.73, 0.45], [0.58, 0.78, 0.6],
];

function useMine() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    const load = () => getMyBirthday().then((d) => live && setData(d)).catch(() => live && setData((v) => v || { ready: false }));
    load();
    const off = subscribeBirthdays(load);
    return () => {
      live = false;
      off();
    };
  }, []);
  return data;
}

function useStars() {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const ref = (el) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (Math.abs(r.width - size.w) > 2 || Math.abs(r.height - size.h) > 2) setSize({ w: r.width, h: r.height });
  };
  return [ref, size];
}

export default function BirthdayOwnerPage({ me, onClose, phone = false }) {
  const { t, locale } = useLocale();
  const navigate = useNavigate();
  const itemName = useItemName();
  const data = useMine();
  const [boxRef, box] = useStars();
  const name = resolveDisplayName(me) || me?.username || "";
  if (data && data.ready && !data.today) {
    // The day is over (or the visibility changed): nothing to show.
    return null;
  }
  const rows = groupIncoming(data?.items || []);
  const [whoKey, whoVars] = celebratedLine(data?.names || [], data?.celebrated || 0);
  const firstGift = rows.findIndex((r) => r.kind === "gift");
  const openChat = (u) => u?.username && navigate(directPath(u.username));
  const equip = () => {
    requestShop2Focus({ kind: "tab", ref: "gifts" });
    navigate("/settings/shop");
  };
  const bio = String(me?.bio || "").trim();

  return (
    <div className={`bday-owner${phone ? " is-phone" : ""}`} ref={boxRef} data-testid="bday-owner-page">
      {box.w ? <Sparkles points={STARS.map(([x, y, s]) => [x * box.w, y * box.h, s])} /> : null}
      {phone ? (
        <button type="button" className="bday-owner-back" onClick={onClose} aria-label={t("bday.owner.back")}>
          <ChevronLeft size={20} weight="bold" aria-hidden="true" />
        </button>
      ) : null}
      <div className="bday-owner-in">
        <section className="bday-festive" aria-label={name}>
          <div className="bday-bn">
            <Confetti width={420} height={150} count={70} seed={23} className="bday-cf bday-cf-bn" />
            <Balloons at="banner" />
          </div>
          <div className="bday-bo">
            <span className="bday-avw">
              <GoldRing outer={122} stroke={5}>
                <Avatar name={name} size={104} user={me} />
              </GoldRing>
              <span className="bday-ribbon">
                <Cake size={12} aria-hidden="true" />
                {t("bday.owner.ribbon")}
              </span>
            </span>
            <h2>{name}</h2>
            <div className="bday-hn">{me?.username ? `@${me.username}` : ""}</div>
            <div className="bday-wish">
              <span className="bday-tile is-gold" aria-hidden="true">
                <ConfettiIcon size={19} />
              </span>
              <span className="bday-t">
                <b>{t("bday.owner.row")}</b>
                <small>{t("bday.owner.wishSub", { who: t(whoKey, whoVars), g: data?.gifts || 0 })}</small>
              </span>
              {rows.length ? (
                <a className="bday-btn is-ghost is-sm" href="#bday-recv">
                  {t("bday.owner.see")}
                </a>
              ) : null}
            </div>
            {bio ? (
              <div className="bday-bx">
                <div className="bday-sect">{t("bday.owner.about")}</div>
                <p>{bio}</p>
              </div>
            ) : null}
          </div>
        </section>
        <section className="bday-recv" id="bday-recv" aria-labelledby="bday-recv-title">
          <div className="bday-sect" id="bday-recv-title">{t("bday.owner.recv")}</div>
          {data && !rows.length ? <p className="bday-recv-empty">{t("bday.owner.empty")}</p> : null}
          {rows.map((r, i) => {
            if (r.kind === "messages") {
              const people = r.people;
              const [k, v] = celebratedLine(people.slice(0, 2).map((p) => p.displayName), people.length);
              return (
                <button key="messages" type="button" className="bday-it is-row" onClick={() => openChat(people[0])}>
                  <Avatar name={people[0].displayName} size={40} user={people[0]} />
                  <span className="bday-t">
                    <b>{t(k, v)}</b>
                    <small>{t("bday.recv.messages")}</small>
                  </span>
                  <ChevronRight size={16} weight="bold" className="bday-caret" aria-hidden="true" />
                </button>
              );
            }
            const it = r.item;
            const from = it.from;
            const fromName = from.displayName || from.username;
            if (r.kind === "gift") {
              const giftName = itemName(it.item);
              const cat = it.item?.category ? (GIFT_CAT_KEYS[it.item.category] ? t(GIFT_CAT_KEYS[it.item.category]) : t(`shop2.cat.${it.item.category}`)) : "";
              return (
                <div key={it.id} className="bday-it">
                  <Avatar name={fromName} size={40} user={from} />
                  <span className="bday-t">
                    <b>{t("bday.recv.gift", { name: fromName, item: giftName })}</b>
                    <small>{i === firstGift ? t("bday.recv.giftNew") : t("bday.recv.giftSub", { cat })}</small>
                  </span>
                  <button type="button" className={`bday-btn is-sm ${i === firstGift ? "is-gold" : "is-ghost"}`} onClick={equip}>
                    {t("bday.recv.equip")}
                  </button>
                </div>
              );
            }
            return (
              <div key={it.id} className="bday-it">
                <Avatar name={fromName} size={40} user={from} />
                <span className="bday-t">
                  <b>{t("bday.recv.card", { name: fromName })}</b>
                  <small>{it.note ? `"${it.note}"` : formatTime(it.createdAt, locale)}</small>
                </span>
                <button type="button" className="bday-btn is-ghost is-sm" onClick={() => openChat(from)}>
                  {t("bday.recv.reply")}
                </button>
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}
