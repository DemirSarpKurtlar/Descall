import { forwardRef, useCallback, useLayoutEffect, useRef } from "react";
import { usePresence } from "framer-motion";
import { popRestStyle, readPopState, runPop } from "../../lib/fluid/popAnimation";

/**
 * A div that pops in / out on the compositor (lib/fluid/popAnimation.js)
 * instead of framer-motion's main-thread `scale`. Drop-in for the
 * `<motion.div initial animate exit transition>` menus: it still takes part
 * in the surrounding <AnimatePresence> (usePresence), so the parent keeps it
 * mounted until the exit has played.
 *
 *   <PopMotion initial={{ opacity: 0, scale: 0.6 }} animate={{}} exit={{ opacity: 0, scale: 0.85 }}
 *              timing={springTiming(SPRINGS.materialize)} style={{ transformOrigin }} />
 *
 * initial: state the enter starts from (false = appear at rest).
 * animate: resting state (default opacity 1, scale 1), also the inline style.
 * exit:    state the exit ends at (null = removed at once).
 * Interrupted (exit while entering, re-shown while exiting): the next
 * animation starts from what is on screen now.
 */
const PopMotion = forwardRef(function PopMotion(
  { initial = false, animate = null, exit = null, timing, exitTiming, style, ...rest },
  forwarded,
) {
  const [isPresent, safeToRemove] = usePresence();
  const elRef = useRef(null);
  const animRef = useRef(null);
  const exitTimer = useRef(0);
  const cfg = useRef(null);
  cfg.current = { initial, animate: animate || {}, exit, timing, exitTiming: exitTiming || timing };
  const removeRef = useRef(safeToRemove);
  removeRef.current = safeToRemove;

  const setRef = useCallback((node) => {
    elRef.current = node;
    if (typeof forwarded === "function") forwarded(node);
    else if (forwarded) forwarded.current = node;
  }, [forwarded]);

  useLayoutEffect(() => {
    const el = elRef.current;
    const c = cfg.current;
    if (exitTimer.current) {
      clearTimeout(exitTimer.current);
      exitTimer.current = 0;
    }
    if (isPresent) {
      const running = animRef.current;
      if (!running && !c.initial) return undefined;
      const from = running ? readPopState(el) : c.initial;
      running?.cancel();
      const a = runPop(el, from, c.animate, c.timing);
      animRef.current = a;
      if (a) a.onfinish = () => { if (animRef.current === a) animRef.current = null; };
      return undefined;
    }
    // Leaving: play the exit from the live frame, then let AnimatePresence remove it.
    const from = animRef.current ? readPopState(el) : { opacity: 1, scale: 1, ...c.animate };
    animRef.current?.cancel();
    animRef.current = null;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (exitTimer.current) clearTimeout(exitTimer.current);
      exitTimer.current = 0;
      removeRef.current?.();
    };
    const a = c.exit ? runPop(el, from, c.exit, c.exitTiming, "forwards") : null;
    if (!a) {
      finish();
      return undefined;
    }
    animRef.current = a;
    a.onfinish = () => { if (animRef.current === a) finish(); };
    // A hidden page may never finish the animation: never keep a dead menu mounted.
    exitTimer.current = setTimeout(() => { if (animRef.current === a) finish(); }, (c.exitTiming?.duration || 0) + 250);
    return undefined;
  }, [isPresent]);

  useLayoutEffect(() => () => {
    if (exitTimer.current) clearTimeout(exitTimer.current);
    animRef.current?.cancel();
  }, []);

  return <div ref={setRef} style={{ ...style, ...popRestStyle(animate || {}) }} {...rest} />;
});

export default PopMotion;
