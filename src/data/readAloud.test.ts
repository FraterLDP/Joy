import { describe, expect, it } from "vitest";
import { speak, textToRead, type Speaker } from "./readAloud";

function fakeSpeaker(): Speaker & { spoken: string[]; cancelled: number } {
  const spoken: string[] = [];
  return {
    spoken,
    cancelled: 0,
    speak(text, onEnd) {
      spoken.push(text);
      onEnd();
    },
    cancel() {
      this.cancelled += 1;
    },
  };
}

describe("read aloud", () => {
  it("speaks the selection when there is one, otherwise the page", () => {
    expect(textToRead("The harbor was quiet.", "")).toBe("The harbor was quiet.");
    expect(textToRead("The harbor was quiet.", "quiet")).toBe("quiet");
  });

  it("cancels the previous speech and does not speak an empty page", () => {
    const speaker = fakeSpeaker();
    speak("The harbor.", speaker, () => undefined);
    expect(speaker.spoken).toEqual(["The harbor."]);
    expect(speaker.cancelled).toBe(1);
    speak("   ", speaker, () => undefined);
    expect(speaker.spoken).toEqual(["The harbor."]);
  });
});
