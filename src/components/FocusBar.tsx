import { useEffect, useState } from "react";
import { repeatedNewNames } from "@/data/extract";
import { focusComplete, type FocusEnd, type FocusMode } from "@/data/focus";
import { IconFocus } from "./Icons";
import { PopoverPanel } from "./Popover";
import { usePopover } from "./usePopover";
import { sessionWords, useProject } from "@/state/project";
import { useCanonFill } from "@/state/canonFill";
import { usePhone } from "@/mobile/platform";
import { useUi } from "@/state/ui";
import { useWorld } from "@/state/world";

let stopAmbience: (() => void) | null = null;

function playAmbience() {
  try {
    const context = new AudioContext();
    const gain = context.createGain();
    gain.gain.value = 0.03;
    gain.connect(context.destination);
    for (const frequency of [110, 164]) {
      const tone = context.createOscillator();
      tone.type = "sine";
      tone.frequency.value = frequency;
      tone.connect(gain);
      tone.start();
    }
    return () => {
      gain.gain.linearRampToValueAtTime(0, context.currentTime + 0.2);
      window.setTimeout(() => void context.close(), 250);
    };
  } catch {
    return () => undefined;
  }
}

/** The bar shown while a focus sitting runs: quick capture, ambience, and End focus. */
export function FocusBar() {
  const phone = usePhone();
  const focus = useUi((state) => state.focus);
  const endFocus = useUi((state) => state.endFocus);
  const requestCapture = useUi((state) => state.requestCapture);
  const ambience = useUi((state) => state.focusDraft.ambience);
  const setFocusDraft = useUi((state) => state.setFocusDraft);
  const opened = useProject((state) => state.opened);
  const scene = useProject((state) => state.scene);
  const baselines = useProject((state) => state.baselines);
  const liveWords = useProject((state) => state.liveWords);
  const entries = useWorld((state) => state.bundle.entries);
  const words = sessionWords({ baselines, opened, scene, liveWords });
  const [thought, setThought] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!focus || focus.end !== "timer") return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [focus]);

  useEffect(() => {
    return () => {
      stopAmbience?.();
      stopAmbience = null;
    };
  }, []);

  useEffect(() => {
    if (!focus || !focusComplete(focus, words, Date.now())) return;
    finish();
    // The sitting ends from the latest word count or the timer tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, words, tick]);

  function finish() {
    if (!focus) return;
    const names = repeatedNewNames(
      scene?.body ?? "",
      entries.map((entry) => ({ id: entry.id, name: entry.title, aliases: entry.aliases })),
      useCanonFill.getState().dismissed,
    );
    endFocus({ words: Math.max(0, words - focus.startedWords), names });
    stopAmbience?.();
    stopAmbience = null;
    setFocusDraft({ ambience: false });
  }

  if (!opened || !focus) return null;

  return (
    <div className="focus-bar" role="region" aria-label="Focus">
      <span className="focus-state">
        {focus.mode[0].toUpperCase() + focus.mode.slice(1)} ·{" "}
        {Math.max(0, words - focus.startedWords)} words
      </span>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!thought.trim()) return;
          requestCapture(thought.trim());
          setThought("");
        }}
      >
        <input
          aria-label="Quick capture"
          placeholder="A stray thought"
          value={thought}
          onChange={(event) => setThought(event.target.value)}
        />
      </form>
      {phone ? null : (
        <label className="quiet">
          <input
            type="checkbox"
            checked={ambience}
            onChange={(event) => {
              setFocusDraft({ ambience: event.target.checked });
              if (event.target.checked) stopAmbience = stopAmbience ?? playAmbience();
              else {
                stopAmbience?.();
                stopAmbience = null;
              }
            }}
          />
          Ambience
        </label>
      )}
      <button className="ghost" type="button" onClick={finish}>
        End focus
      </button>
    </div>
  );
}

/** The Focus button and its popover with the choices for the next sitting. */
export function FocusControl({
  variant = "primary",
  onBegin,
}: {
  variant?: "primary" | "ghost";
  onBegin?: () => void;
}) {
  const phone = usePhone();
  const focus = useUi((state) => state.focus);
  const startFocus = useUi((state) => state.startFocus);
  const draft = useUi((state) => state.focusDraft);
  const setFocusDraft = useUi((state) => state.setFocusDraft);
  const opened = useProject((state) => state.opened);
  const scene = useProject((state) => state.scene);
  const baselines = useProject((state) => state.baselines);
  const liveWords = useProject((state) => state.liveWords);
  const words = sessionWords({ baselines, opened, scene, liveWords });
  const { open, setOpen, anchor, trigger } = usePopover();
  if (!opened || focus) return null;
  return (
    <div className="pop-anchor" ref={anchor}>
      <button
        ref={trigger}
        className={variant}
        type="button"
        aria-expanded={open}
        aria-controls="focus-popover"
        onClick={() => setOpen(!open)}
      >
        <IconFocus />
        Focus
      </button>
      {open ? (
        <PopoverPanel
          id="focus-popover"
          label="Focus choices"
          className="padded focus-popover"
          autoFocus
        >
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              startFocus({
                mode: phone ? "drafting" : draft.mode,
                end: draft.end,
                target: draft.target,
                startedWords: words,
                startedAt: Date.now(),
              });
              if (!phone && draft.ambience) stopAmbience = playAmbience();
              setOpen(false);
              onBegin?.();
            }}
          >
            <label className="form-row">
              <span>Kind of work</span>
              <select
                aria-label="Focus mode"
                value={draft.mode}
                onChange={(event) => setFocusDraft({ mode: event.target.value as FocusMode })}
              >
                <option value="drafting">Drafting</option>
                {phone ? null : <option value="editing">Editing</option>}
                {phone ? null : <option value="worldbuilding">Worldbuilding</option>}
              </select>
            </label>
            <label className="form-row">
              <span>End by</span>
              <select
                aria-label="End focus by"
                value={draft.end}
                onChange={(event) => setFocusDraft({ end: event.target.value as FocusEnd })}
              >
                <option value="manual">End button</option>
                <option value="words">Word count</option>
                <option value="pages">Page count</option>
                <option value="timer">Timer</option>
              </select>
            </label>
            {draft.end !== "manual" ? (
              <label className="form-row">
                <span>
                  {draft.end === "words" ? "Words" : draft.end === "pages" ? "Pages" : "Minutes"}
                </span>
                <input
                  aria-label="Focus target"
                  type="number"
                  min={1}
                  value={draft.target}
                  onChange={(event) => setFocusDraft({ target: Number(event.target.value) || 1 })}
                />
              </label>
            ) : null}
            {phone ? null : (
              <label className="quiet">
                <input
                  type="checkbox"
                  checked={draft.ambience}
                  onChange={(event) => setFocusDraft({ ambience: event.target.checked })}
                />
                Ambience
              </label>
            )}
            <button className="primary" type="submit">
              Begin
            </button>
          </form>
        </PopoverPanel>
      ) : null}
    </div>
  );
}
