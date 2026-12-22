import type { ReactNode } from "react";
import type { ProjectAi } from "@/data/types";
import { useProject } from "@/state/project";
import { useUi } from "@/state/ui";
import { withPrivacy } from "./ModelSetup";

export function openAiSettings() {
  useUi.getState().setSettingsPage("ai");
  useUi.getState().setSection("settings");
  requestAnimationFrame(() => {
    const section = document.getElementById("ai-settings");
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "start" });
  });
}

/** Asked the first time a writer reaches for AI in a book, never before. */
export function AiChoice({ ai }: { ai: ProjectAi }) {
  const updateAi = useProject((state) => state.updateAi);
  const choose = async (next: ProjectAi) => {
    await updateAi(next);
    openAiSettings();
  };
  const option = (name: string, detail: ReactNode, onClick: () => void) => (
    <button type="button" className="ai-choice-option" onClick={onClick}>
      <strong>{name}</strong>
      <span>{detail}</span>
    </button>
  );
  return (
    <section className="ai-choice" aria-label="Choose how to use AI">
      <h2>AI is off for this book</h2>
      <p className="quiet">You can turn it on, or leave it off. Joy works fully without it.</p>
      {option(
        "Use a model on this computer",
        "Free and private. Needs Ollama or LM Studio installed. Nothing leaves this computer.",
        () => void choose(withPrivacy(ai, "vault")),
      )}
      {option(
        "Use my own AI account",
        "ChatGPT, Claude or Gemini. The text you send goes to that company, and Joy shows it to you first.",
        () => void choose(withPrivacy(ai, "connected")),
      )}
      {option(
        "Never use AI on this book",
        "Locks AI out, including connected apps. You can change this in Settings.",
        () => void updateAi({ ...ai, sanctuary: true, privacy: "off" }),
      )}
    </section>
  );
}
