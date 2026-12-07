import { useEffect, useState } from "react";
import Icon from "../Icon.jsx";
import { Link } from "../router.jsx";
import { tx, activeLocale, fmtDate } from "../i18n.js";
import { pathFor } from "../routes.mjs";
import { api } from "../api.js";
import { useSession } from "../session.jsx";
import { useApi } from "../useApi.js";
import { ErrorNote, Loading, StatusPill, CATEGORY_ICON } from "../ui.jsx";
import { SignInChoice } from "./Request.jsx";

const OPEN = new Set(["new", "in_progress"]);

function Gate({ children }) {
  const { me, checked, signIn } = useSession();
  if (!checked) return <Loading />;
  if (!me) {
    return (
      <>
        <p className="sup-mut sup-gate">{tx("mine.signIn")}</p>
        <SignInChoice onGuest={signIn} />
      </>
    );
  }
  return children;
}

function List() {
  const locale = activeLocale();
  const [tab, setTab] = useState("open");
  const { data, error, loading, reload } = useApi("/requests", { auth: true });
  const all = data?.items || [];
  const items = tab === "open" ? all.filter((i) => OPEN.has(i.status) || i.unread) : all;
  return (
    <section className="sup-card sup-tix">
      <div className="sup-row-h">
        <h2>{tx("mine.title")}</h2>
        <div className="sup-seg" role="group" aria-label={tx("mine.title")}>
          {["open", "all"].map((t) => (
            <button key={t} type="button" className={tab === t ? "on" : ""} aria-pressed={tab === t} onClick={() => setTab(t)}>
              {tx(`mine.${t}`)}
            </button>
          ))}
        </div>
      </div>
      {loading && !data ? <Loading /> : null}
      <ErrorNote error={error} onRetry={reload} />
      {data && !items.length ? (
        <div className="sup-empty-line">
          <p>{tab === "open" ? tx("mine.emptyOpen") : tx("mine.empty")}</p>
          <Link to={pathFor(locale, "request")} className="sup-btn sup-btn-sm">
            <Icon name="Plus" size={14} />
            {tx("nav.newRequest")}
          </Link>
        </div>
      ) : null}
      <ul>
        {items.map((i) => (
          <li key={i.id}>
            <Link to={pathFor(locale, "request-detail", i.id)} className="sup-tk">
              <span className="sup-li-ic"><Icon name={CATEGORY_ICON[i.topic] || "Ticket"} size={18} /></span>
              <span className="sup-tk-t">
                <span className="sup-tk-id">
                  {i.ref}
                  {i.source === "app" ? ` · ${tx("mine.fromApp")}` : ""}
                </span>
                <b>{i.subject}</b>
                <span className="sup-mut sup-sm">{tx("mine.updated", { date: fmtDate(i.updated_at || i.created_at, { day: "numeric", month: "short" }) })}</span>
              </span>
              {i.unread ? <span className="sup-chip sup-chip-brand">{tx("mine.unread", { n: i.unread })}</span> : null}
              <StatusPill status={i.status} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function RequestsPage() {
  const locale = activeLocale();
  return (
    <div className="sup-wrap sup-narrow">
      <div className="sup-ttl sup-ttl-row">
        <h1>{tx("mine.title")}</h1>
        <Link to={pathFor(locale, "request")} className="sup-btn">
          <Icon name="Plus" size={16} />
          {tx("nav.newRequest")}
        </Link>
      </div>
      <Gate>
        <List />
      </Gate>
    </div>
  );
}

function Thread({ item, onItem }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const send = async (e) => {
    e.preventDefault();
    if (!text.trim()) return setError({ code: "empty" });
    setBusy(true);
    setError(null);
    try {
      const out = await api(`/requests/${item.id}/reply`, { method: "POST", auth: true, body: { text: text.trim() } });
      setText("");
      onItem(out.item);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const msgs = [{ id: "first", type: "message", fromTeam: false, text: item.message, attachments: item.attachments, created_at: item.created_at }, ...(item.thread || [])];
  return (
    <>
      <ol className="sup-thread">
        {msgs.map((m) => (m.type === "status" ? (
          <li key={m.id} className="sup-thread-st">
            <Icon name="Info" size={14} />
            {tx("mine.statusChanged", { status: tx(`st.${m.status}`) })}
            {m.created_at ? <time dateTime={m.created_at}> · {fmtDate(m.created_at, { day: "numeric", month: "short" })}</time> : null}
          </li>
        ) : m.type === "message" ? (
          <li key={m.id} className={`sup-msg ${m.fromTeam ? "sup-msg-team" : "sup-msg-me"}`}>
            <div className="sup-msg-h">
              <b>{m.fromTeam ? tx("mine.team") : tx("mine.you")}</b>
              {m.created_at ? <time dateTime={m.created_at}>{fmtDate(m.created_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time> : null}
            </div>
            <p>{m.text}</p>
            {m.attachments?.length ? (
              <div className="sup-msg-shots">
                {m.attachments.map((u) => (
                  <a key={u} href={u} target="_blank" rel="noopener noreferrer">
                    <img src={u} alt="" loading="lazy" />
                  </a>
                ))}
              </div>
            ) : null}
          </li>
        ) : null))}
      </ol>
      {item.canReply ? (
        <form className="sup-reply" onSubmit={send}>
          <label className="sup-vh" htmlFor="sup-reply">{tx("mine.reply")}</label>
          <textarea id="sup-reply" className="sup-inp sup-ta" rows={3} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder={tx("mine.replyPh")} />
          <ErrorNote error={error} />
          <button type="submit" className="sup-btn" disabled={busy}>
            {busy ? <Icon name="CircleNotch" size={16} className="sup-spin" /> : <Icon name="PaperPlaneRight" size={16} />}
            {tx("mine.send")}
          </button>
        </form>
      ) : (
        <p className="sup-call sup-info"><Icon name="Info" size={18} /><span>{tx("mine.closed")}</span></p>
      )}
    </>
  );
}

function Detail({ id }) {
  const { data, error, loading, reload } = useApi(`/requests/${id}`, { auth: true });
  const [item, setItem] = useState(null);
  useEffect(() => setItem(data?.item || null), [data]);
  if (loading && !item) return <Loading />;
  if (error?.status === 404) return <p className="sup-card sup-empty-line">{tx("mine.notFound")}</p>;
  if (error) return <ErrorNote error={error} onRetry={reload} />;
  if (!item) return null;
  return (
    <section className="sup-card sup-detail">
      <div className="sup-detail-h">
        <span className="sup-tk-id">{item.ref}</span>
        <StatusPill status={item.status} />
      </div>
      <h2>{item.subject}</h2>
      <p className="sup-mut sup-sm">
        {item.topic ? `${tx(`cat.${item.topic}`)} · ` : ""}
        {tx("mine.created", { date: fmtDate(item.created_at) })}
        {item.device ? ` · ${item.device}` : ""}
      </p>
      <Thread item={item} onItem={setItem} />
    </section>
  );
}

export function RequestDetail({ id }) {
  const locale = activeLocale();
  return (
    <div className="sup-wrap sup-narrow">
      <p className="sup-back sup-back-top">
        <Link to={pathFor(locale, "requests")} className="sup-lnk">
          <Icon name="ArrowLeft" size={14} />
          {tx("mine.back")}
        </Link>
      </p>
      <Gate>
        <Detail id={id} />
      </Gate>
    </div>
  );
}
