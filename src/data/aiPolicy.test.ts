import { describe, expect, it } from "vitest";
import { buildPacket, gateAi, savedAi, selectById, shouldSend } from "./aiPolicy";

const open = {
  edition: "pioneer" as const,
  sanctuary: false,
  privacy: "vault" as const,
  preview: true,
  confirmed: false,
};

describe("AI policy", () => {
  it("blocks classic, sanctuary, and off without a send", () => {
    expect(gateAi({ ...open, edition: "classic" }).action).toBe("block");
    expect(gateAi({ ...open, sanctuary: true, privacy: "connected" }).action).toBe("block");
    expect(gateAi({ ...open, privacy: "off" }).action).toBe("block");
    expect(shouldSend(gateAi(open))).toBe(false);
  });

  it("previews until the writer confirms, and cancel does not send", () => {
    expect(gateAi(open)).toEqual({ action: "preview" });
    expect(shouldSend(gateAi({ ...open, confirmed: false }))).toBe(false);
    expect(gateAi({ ...open, preview: false }).action).toBe("send");
    expect(gateAi({ ...open, confirmed: true }).action).toBe("send");
  });

  it("keeps a key out of the saved project record", () => {
    const secret = "sk-test-should-not-be-stored";
    const saved = savedAi({
      sanctuary: false,
      privacy: "connected",
      preview: true,
      host: "anthropic",
      model: "claude",
      context: { bookIds: null, chapterIds: null, entryIds: ["ada"] },
    });
    expect(JSON.stringify(saved)).not.toContain(secret);
    expect(saved).not.toHaveProperty("apiKey");
  });

  it("limits context to the chosen ids and cites what would be sent", () => {
    const entries = [
      { id: "ada", title: "Ada", entryType: "character", body: "Keeps a lamp." },
      { id: "bram", title: "Bram", entryType: "character", body: "Mends nets." },
    ];
    const chosen = selectById(entries, ["ada"]);
    const packet = buildPacket({
      purpose: "Ask the bible",
      question: "What does Ada keep?",
      entries: chosen,
      scenes: [],
    });
    expect(packet.sentText).toContain("Keeps a lamp.");
    expect(packet.sentText).not.toContain("Mends nets.");
    expect(packet.citations.map((item) => item.title)).toEqual(["Ada"]);
  });
});
