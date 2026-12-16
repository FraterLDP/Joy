export interface Speaker {
  speak(text: string, onEnd: () => void): void;
  cancel(): void;
}

/** The words to speak: a selection if there is one, otherwise the page. */
export function textToRead(page: string, selection: string): string {
  const chosen = selection.trim() || page.trim();
  return chosen;
}

export function speak(text: string, speaker: Speaker, onEnd: () => void): void {
  const spoken = text.trim();
  speaker.cancel();
  if (!spoken) {
    onEnd();
    return;
  }
  speaker.speak(spoken, onEnd);
}

/** The operating system's speech. Null when this browser has none. It does not use the network. */
export function browserSpeaker(): Speaker | null {
  if (typeof window === "undefined" || !window.speechSynthesis) return null;
  const synth = window.speechSynthesis;
  return {
    speak(text, onEnd) {
      const utter = new SpeechSynthesisUtterance(text);
      utter.onend = () => onEnd();
      utter.onerror = () => onEnd();
      synth.speak(utter);
    },
    cancel() {
      synth.cancel();
    },
  };
}
