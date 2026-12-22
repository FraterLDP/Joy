import { create } from "zustand";
import { browserSpeaker, speak, textToRead } from "@/data/readAloud";

const useReading = create<{ reading: boolean }>(() => ({ reading: false }));

/** Speaks the selection, or the open page, with the computer's own voice. */
function toggleReading(pageText: string) {
  const speaker = browserSpeaker();
  if (!speaker) return;
  if (useReading.getState().reading) {
    speaker.cancel();
    useReading.setState({ reading: false });
    return;
  }
  const text = textToRead(pageText, window.getSelection()?.toString() ?? "");
  if (!text) return;
  useReading.setState({ reading: true });
  speak(text, speaker, () => useReading.setState({ reading: false }));
}

/** In the View menu while quiet. Once reading, a Stop button stands in the bar. */
export function ReadAloudItem({ pageText, onDone }: { pageText: string; onDone: () => void }) {
  const reading = useReading((state) => state.reading);
  return (
    <button
      className="menu-item"
      type="button"
      onClick={() => {
        toggleReading(pageText);
        onDone();
      }}
    >
      {reading ? "Stop reading" : "Read aloud"}
    </button>
  );
}

export function StopReading() {
  const reading = useReading((state) => state.reading);
  if (!reading) return null;
  return (
    <button className="ghost" type="button" onClick={() => toggleReading("")}>
      Stop reading
    </button>
  );
}
