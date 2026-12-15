import { useState } from "react";
import { browserSpeaker, speak, textToRead } from "@/data/readAloud";

/** Speaks the selection, or the open page, with the computer's own voice. */
export function ReadAloudButton({ pageText }: { pageText: string }) {
  const [reading, setReading] = useState(false);
  return (
    <button
      className="ghost"
      type="button"
      onClick={() => {
        const speaker = browserSpeaker();
        if (!speaker) return;
        if (reading) {
          speaker.cancel();
          setReading(false);
          return;
        }
        const selected = window.getSelection()?.toString() ?? "";
        const text = textToRead(pageText, selected);
        if (!text) return;
        setReading(true);
        speak(text, speaker, () => setReading(false));
      }}
    >
      {reading ? "Stop reading" : "Read aloud"}
    </button>
  );
}
