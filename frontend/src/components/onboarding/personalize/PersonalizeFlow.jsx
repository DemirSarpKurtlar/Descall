/**
 * "Deneyimini kişiselleştir" (owner pick draft A, Dec 2026, docs/design/interest-servers/):
 * full-screen, one question per screen, then suggestions with reasons, switches and a preview,
 * then "Hazırsın". Every question screen has "Şimdilik geç". Desktop (web, Electron, Tauri,
 * iPad) and phone layouts; styles in styles/interest-servers.css (`isv-`), strings `isv.*`.
 *
 * The server scores and re-checks everything (routes/interestServers.js); this component
 * keeps the answers in memory until "Önerileri gör", then saves them once.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import OverlayPortal from "../../ui/OverlayPortal";
import useModalFocus from "../../../hooks/useModalFocus";
import { useT, useLocale } from "../../../context/LocaleContext";
import { ArrowLeft, ArrowRight, ChevronLeft, Loader2 } from "../../ui/Icon";
import { DescallMark } from "../../social/AdminBadge";
import { getPersonalize, savePersonalize, joinPersonalize } from "../../../api/interestServers";
import {
  initialSwitches,
  joinIds,
  normalizeAnswers,
  progressOf,
  questionSteps,
  selectedCount,
  setNoGames,
  setOther,
  toggleGame,
  togglePurpose,
  toggleTopic,
  nextStep,
  prevStep,
} from "../../../lib/interestServers";
import { DoneScreen, GamesScreen, Head, HelpScreen, PurposesScreen, ResultsScreen, TopicsScreen } from "./PersonalizeScreens";

const DEFAULT_API = { get: getPersonalize, save: savePersonalize, join: joinPersonalize };
const FIRST_WEEK_STEPS = 5;

/**
 * @param {object} props
 * @param {object} props.initial       GET /personalize?suggestions=0 answer
 * @param {boolean} props.isMobile
 * @param {(result: { joined: string[] }) => void} props.onClose
 * @param {(ids: string[]) => void} [props.onJoined]   refresh the server list
 * @param {() => void} [props.onHome]                 open the start board ("Başla panosu")
 * @param {boolean} [props.firstWeek]                 inside the first-week window: the done screen
 *                                                    offers the start board (older accounts: not)
 * @param {string} [props.startAt]                    test seam: a screen to open on
 * @param {object} [props.api]                        test seam
 */
export default function PersonalizeFlow({ initial, isMobile = false, firstWeek = true, onClose, onJoined, onHome, startAt = null, api = DEFAULT_API, initialSuggestions = null, initialSwitchState = null, initialJoined = null }) {
  const t = useT();
  const { locale } = useLocale();
  const questions = initial?.questions || null;
  const [answers, setAnswers] = useState(() => {
    const a = normalizeAnswers(initial?.answers);
    // New accounts: "Evet, Yardım sunucusunu ekle" comes ticked (README section 3).
    if (a.help == null && initial?.status !== "done") a.help = true;
    return a;
  });
  const [step, setStep] = useState(startAt || "purposes");
  const [suggestions, setSuggestions] = useState(initialSuggestions);
  const [switches, setSwitches] = useState(() => initialSwitchState || initialSwitches(initialSuggestions?.items));
  const [focusId, setFocusId] = useState(null);
  const [busy, setBusy] = useState(null); // "save" | "join" | "skip"
  const [error, setError] = useState("");
  const [joined, setJoined] = useState(initialJoined || { ids: [], failed: 0 });
  const rootRef = useRef(null);
  useModalFocus(true, rootRef, { allowTextFocus: false, initialFocus: () => rootRef.current?.querySelector(".isv-title") });

  const gameNames = useMemo(() => new Map((questions?.games || []).map((g) => [g.id, g.name])), [questions]);
  const serverNames = useMemo(() => new Map((initial?.servers || []).map((s) => [s.key, s.name])), [initial]);
  const communityName = initial?.community?.name || t("isv.topics.community");
  const help = (initial?.servers || []).find((s) => s.key === "help") || null;

  // Each new screen: its heading gets focus (screen readers hear the question), top of page.
  const scrollRef = useRef(null);
  useEffect(() => {
    scrollRef.current?.scrollTo?.({ top: 0 });
    const h = rootRef.current?.querySelector(".isv-title");
    h?.focus?.({ preventScroll: true });
  }, [step]);

  // Body scroll behind the page stays put.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const qSteps = questionSteps(answers);
  const qIndex = qSteps.indexOf(step);
  const progress = progressOf(step, answers);

  const goNext = useCallback(() => {
    setError("");
    setStep((s) => nextStep(s, answers) || s);
  }, [answers]);

  const goBack = useCallback(() => {
    setError("");
    setStep((s) => prevStep(s, answers) || s);
  }, [answers]);

  const errorText = (err) => (err?.status === 429 ? t("isv.error.rate") : t("isv.error.save"));

  const showSuggestions = useCallback(async () => {
    setBusy("save");
    setError("");
    try {
      const res = await api.save({ answers, step: "help" });
      const sug = res?.suggestions || { items: [], onCount: 0 };
      setSuggestions(sug);
      setSwitches(initialSwitches(sug.items));
      setFocusId(null);
      setStep("results");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, answers]);

  const skip = useCallback(async () => {
    if (step === "results" || step === "done") {
      onClose?.({ joined: joined.ids });
      return;
    }
    setBusy("skip");
    try {
      await api.save({ answers, skip: true, step });
    } catch {
      /* skipping never blocks: the server asks again only while it has no row */
    }
    setBusy(null);
    onClose?.({ joined: [] });
  }, [api, answers, joined.ids, onClose, step]);

  const join = useCallback(async () => {
    const ids = joinIds(suggestions?.items, switches);
    if (!ids.length) {
      setJoined({ ids: [], failed: 0 });
      setStep("done");
      return;
    }
    setBusy("join");
    setError("");
    try {
      const res = await api.join(ids);
      const done = Array.isArray(res?.joined) ? res.joined.map(String) : [];
      setJoined({ ids: done, failed: Math.max(0, (res?.refused || []).filter((r) => r.reason !== "rate_limited").length) });
      if (done.length) onJoined?.(done);
      setStep("done");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, suggestions, switches, onJoined]);

  const items = suggestions?.items || [];
  const selected = selectedCount(items, switches);
  const toJoin = joinIds(items, switches).length;
  const mainCount = items.filter((i) => i.section === "main").length;
  const joinedItems = useMemo(() => {
    const ids = new Set(joined.ids);
    // The orbit shows what the person is in now: the community and every new server.
    return items.filter((i) => ids.has(i.serverId) || i.key === "community" || i.joined);
  }, [items, joined.ids]);

  let hint = "";
  let primary = t("isv.next");
  let onPrimary = goNext;
  let primaryDisabled = false;
  if (step === "purposes") hint = t("isv.purposes.hint", { n: answers.purposes.length });
  else if (step === "games") hint = answers.noGames ? t("isv.games.noGames") : t("isv.games.hint", { n: answers.games.length + (answers.other ? 1 : 0) });
  else if (step === "topics") hint = t("isv.topics.hint", { n: answers.topics.length });
  else if (step === "help") {
    hint = t("isv.help.last");
    primary = t("isv.help.see");
    onPrimary = showSuggestions;
  } else if (step === "results") {
    hint = t("isv.results.hint", { n: selected });
    primary = toJoin ? t("isv.results.join", { n: toJoin }) : t("isv.next");
    onPrimary = join;
  } else if (step === "done") {
    primary = firstWeek ? t("isv.done.go") : t("isv.done.finish");
    onPrimary = () => {
      if (firstWeek) onHome?.();
      onClose?.({ joined: joined.ids });
    };
  }
  if (busy) primaryDisabled = true;

  const head = (() => {
    const eyebrow = qIndex >= 0 ? t("isv.question", { n: qIndex + 1, total: qSteps.length }) : null;
    switch (step) {
      case "purposes":
        return <Head id="isv-title" eyebrow={eyebrow} title={t("isv.purposes.title")} sub={isMobile ? t("isv.purposes.subPhone") : t("isv.purposes.sub")} />;
      case "games":
        return <Head id="isv-title" eyebrow={eyebrow} title={t("isv.games.title")} sub={isMobile ? null : t("isv.games.sub")} />;
      case "topics":
        return <Head id="isv-title" eyebrow={eyebrow} title={t("isv.topics.title")} sub={isMobile ? t("isv.topics.subPhone") : t("isv.topics.sub")} />;
      case "help":
        return <Head id="isv-title" eyebrow={eyebrow} title={t("isv.help.title")} sub={isMobile ? t("isv.help.subPhone") : t("isv.help.sub")} />;
      case "results":
        return (
          <Head
            id="isv-title"
            eyebrow={t("isv.results.eyebrow")}
            title={mainCount ? t("isv.results.title", { n: mainCount }) : t("isv.results.titleNone")}
            sub={isMobile ? t("isv.results.leadPhone") : t("isv.results.lead")}
          />
        );
      default:
        return null;
    }
  })();

  const screen = (() => {
    switch (step) {
      case "purposes":
        return <PurposesScreen t={t} questions={questions} answers={answers} onToggle={(id) => setAnswers((a) => togglePurpose(a, id))} />;
      case "games":
        return (
          <GamesScreen
            t={t}
            questions={questions}
            answers={answers}
            onToggle={(id) => setAnswers((a) => toggleGame(a, id))}
            onNoGames={(on) => setAnswers((a) => setNoGames(a, on))}
            onOther={(o) => setAnswers((a) => setOther(a, o))}
          />
        );
      case "topics":
        return (
          <TopicsScreen
            t={t}
            questions={questions}
            answers={answers}
            onToggle={(id) => setAnswers((a) => toggleTopic(a, id))}
            serverName={(key) => serverNames.get(key) || null}
            communityName={communityName}
          />
        );
      case "help":
        return <HelpScreen t={t} answers={answers} help={help} isMobile={isMobile} onPick={(v) => setAnswers((a) => ({ ...a, help: v }))} />;
      case "results":
        return items.length ? (
          <ResultsScreen
            t={t}
            locale={locale}
            isMobile={isMobile}
            suggestions={suggestions}
            switches={switches}
            onSwitch={(id, v) => setSwitches((s) => ({ ...s, [id]: v }))}
            focusId={focusId}
            onFocus={setFocusId}
            gameNames={gameNames}
          />
        ) : (
          <p className="isv-empty">{t("isv.results.empty")}</p>
        );
      case "done":
        return (
          <DoneScreen
            t={t}
            isMobile={isMobile}
            joinedItems={joinedItems}
            count={joined.ids.length}
            failed={joined.failed}
            steps={FIRST_WEEK_STEPS}
            firstWeek={firstWeek}
            onHome={onPrimary}
          />
        );
      default:
        return null;
    }
  })();

  const backAllowed = step !== "purposes" && step !== "done";
  const total = progress.total;

  return (
    <OverlayPortal>
      <div
        ref={rootRef}
        className={`isv-page${isMobile ? " is-phone" : " is-desk"} isv-step-${step}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="isv-title"
        data-testid="isv-flow"
      >
        <div className="isv-bg" aria-hidden="true" />
        {isMobile ? (
          <div className="isv-ptop">
            {backAllowed ? (
              <button type="button" className="isv-round" onClick={goBack} aria-label={t("isv.back")}>
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
            ) : (
              <span className="isv-round-gap" aria-hidden="true" />
            )}
            {step !== "done" ? <Progress total={total} done={progress.done} t={t} /> : <span className="isv-progress" />}
            {step !== "done" ? (
              <button type="button" className="isv-skip" onClick={skip} disabled={busy === "skip"}>
                {t("isv.skipShort")}
              </button>
            ) : (
              <span className="isv-round-gap" aria-hidden="true" />
            )}
          </div>
        ) : (
          <div className="isv-top">
            <span className="isv-brand">
              <span className="isv-brand-mark" aria-hidden="true">
                <DescallMark size={13} />
              </span>
              {t("isv.title")}
            </span>
            {step !== "done" ? <Progress total={total} done={progress.done} t={t} /> : <span className="isv-progress" />}
            {step !== "done" ? (
              <button type="button" className="isv-skip" onClick={skip} disabled={busy === "skip"}>
                {t("isv.skip")} <ArrowRight size={13} aria-hidden="true" />
              </button>
            ) : (
              <span />
            )}
          </div>
        )}
        <div className="isv-scroll" ref={scrollRef}>
          <main key={step} className={`isv-main isv-main-${step}`}>
            {head}
            {screen}
          </main>
        </div>
        <div className="isv-bottom">
          {!isMobile ? (
            backAllowed ? (
              <button type="button" className="isv-btn isv-btn-ghost" onClick={goBack}>
                <ArrowLeft size={14} aria-hidden="true" /> {t("isv.back")}
              </button>
            ) : (
              <span />
            )
          ) : null}
          <span className="isv-bottom-right">
            {error ? (
              <span className="isv-error" role="alert">
                {error}
              </span>
            ) : hint ? (
              <span className="isv-hint" aria-live="polite">
                {hint}
              </span>
            ) : null}
            <button type="button" className="isv-btn isv-btn-primary" onClick={onPrimary} disabled={primaryDisabled} data-testid="isv-primary">
              {busy === "save" || busy === "join" ? <Loader2 size={14} className="isv-spin" aria-hidden="true" /> : null}
              {busy === "join" ? t("isv.joining") : primary}
              {!isMobile && !busy ? <ArrowRight size={14} aria-hidden="true" /> : null}
            </button>
          </span>
        </div>
      </div>
    </OverlayPortal>
  );
}

function Progress({ total, done, t }) {
  return (
    <span className="isv-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done + 1} aria-label={t("isv.progressAria", { n: done + 1, total })}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`isv-seg${i < done ? " is-done" : i === done ? " is-now" : ""}`} />
      ))}
    </span>
  );
}

