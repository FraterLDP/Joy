import { useEffect, useState } from "react";
import { focusComplete, repeatedNewNames, type FocusEnd, type FocusMode } from "@/data/focus";
import { sessionWords, useProject } from "@/state/project";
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

export function FocusBar() {
  const focus = useUi((state) => state.focus);
  const startFocus = useUi((state) => state.startFocus);
  const endFocus = useUi((state) => state.endFocus);
  const requestCapture = useUi((state) => state.requestCapture);
  const opened = useProject((state) => state.opened);
  const scene = useProject((state) => state.scene);
  const baselines = useProject((state) => state.baselines);
  const liveWords = useProject((state) => state.liveWords);
  const entries = useWorld((state) => state.bundle.entries);
  const words = sessionWords({ baselines, opened, scene, liveWords });
  const [mode, setMode] = useState<FocusMode>("drafting");
  const [end, setEnd] = useState<FocusEnd>("manual");
  const [target, setTarget] = useState(500);
  const [ambience, setAmbience] = useState(false);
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
    );
    endFocus({ words: Math.max(0, words - focus.startedWords), names });
    stopAmbience?.();
    stopAmbience = null;
    setAmbience(false);
  }

  if (!opened) return null;
  if (!focus) {
    return (
      <form
        className="focus-bar"
        onSubmit={(event) => {
          event.preventDefault();
          startFocus({ mode, end, target, startedWords: words, startedAt: Date.now() });
          if (ambience) stopAmbience = playAmbience();
        }}
      >
        <span className="kind">Focus</span>
        <select
          aria-label="Focus mode"
          value={mode}
          onChange={(event) => setMode(event.target.value as FocusMode)}
        >
          <option value="drafting">Drafting</option>
          <option value="editing">Editing</option>
          <option value="worldbuilding">Worldbuilding</option>
        </select>
        <select
          aria-label="End focus by"
          value={end}
          onChange={(event) => setEnd(event.target.value as FocusEnd)}
        >
          <option value="manual">End button</option>
          <option value="words">Word count</option>
          <option value="pages">Page count</option>
          <option value="timer">Timer</option>
        </select>
        {end !== "manual" ? (
          <input
            aria-label="Focus target"
            type="number"
            min={1}
            value={target}
            onChange={(event) => setTarget(Number(event.target.value) || 1)}
          />
        ) : null}
        <label className="quiet">
          <input
            type="checkbox"
            checked={ambience}
            onChange={(event) => setAmbience(event.target.checked)}
          />{" "}
          Ambience
        </label>
        <button className="primary" type="submit">
          Begin
        </button>
      </form>
    );
  }

  return (
    <div className="focus-bar">
      <span>
        {focus.mode}. {Math.max(0, words - focus.startedWords)} words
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
      <label className="quiet">
        <input
          type="checkbox"
          checked={ambience}
          onChange={(event) => {
            setAmbience(event.target.checked);
            if (event.target.checked) stopAmbience = stopAmbience ?? playAmbience();
            else {
              stopAmbience?.();
              stopAmbience = null;
            }
          }}
        />{" "}
        Ambience
      </label>
      <button className="ghost" type="button" onClick={finish}>
        End focus
      </button>
    </div>
  );
}
