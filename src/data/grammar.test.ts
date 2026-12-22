import { slimBinaryInlined } from "harper.js/slimBinaryInlined";
import { beforeAll, describe, expect, it } from "vitest";
import { createHarper } from "@/modules/proofread/harperEngine";
import { grammarIssues, speechRanges, type RawLint } from "./grammar";

let lint: (text: string) => Promise<RawLint[]>;
beforeAll(async () => {
  lint = await createHarper(slimBinaryInlined);
}, 30_000);

async function check(text: string): Promise<[string, string | undefined][]> {
  return grammarIssues(text, await lint(text)).map((item) => [
    text.slice(item.from, item.to),
    item.replacements[0],
  ]);
}

describe("grammar in a draft", () => {
  it.each([
    ["She saw the the lamp.", "the the", "the"],
    ["He could of left.", "could of", "could have"],
    ["Their going home tonight.", "Their", "They’re"],
    ["I think your not ready.", "your", "you’re"],
    ["You're sword is broken.", "You're", "Your"],
    ["It was an dog.", "an", "a"],
    ["The dog wagged it's tail.", "it's", "its"],
    ["Its raining again.", "Its", "It’s"],
    ["She was taller then him.", "then", "than"],
    ["He walked passed the door.", "passed", "past"],
    ["They was late.", "was", "were"],
    ["I seen him yesterday.", "seen", "saw"],
    ["He laid down on the bed and slept.", "laid", "lay"],
    ["It is to late now.", "to", "too"],
    ["Whose there?", "Whose", "Who’s"],
    ["She use to live here.", "use", "used"],
    ["The men was tired.", "was", "were"],
    ["The children plays by the well.", "plays", "play"],
    ["Night fell. The people has gone home.", "has", "have"],
    ["The lamps was cold.", "was", "were"],
    ["There was three boats in the harbor.", "was", "were"],
  ])("catches %s", async (text, word, fix) => {
    expect(await check(text)).toEqual([[word, fix]]);
  });

  it.each([
    ["The dog wagged it’s tail.", "it’s", "its"],
    ["He read it’s name in teh café.", "it’s", "its"],
    ["You’re sword is broken.", "You’re", "Your"],
    ["She don’t know him.", "don’t", "doesn’t"],
  ])("reads a curly apostrophe: %s", async (text, word, fix) => {
    expect(await check(text)).toEqual([[word, fix]]);
  });

  it("leaves fragments, voice, and ordinary fiction alone", async () => {
    for (const text of [
      "She ran. Fast. Harder than she ever had.",
      "Nothing. No sound. Only the sea.",
      "“Dunno,” he said. “Ain’t my problem.”",
      "“She don’t know him,” said Lugh. “They was gone when I seen the boat.”",
      "“Gonna rain,” said Lugh.",
      "She had had enough. He knew that that was the end.",
      "“No, no, no,” she whispered.",
      "Have I seen him before? He had laid down his sword.",
      "She felt the weight of your going, and of their coming home.",
      "Your late father kept bees. What you’re doing is brave.",
      "She last saw him in June. Is he open to it?",
      "I was too cross to write.",
      "One of the men was tired.",
      "She burst into tears. He put the cup down, shut the door, and read the letter.",
      "He cut the rope. She set the lamp aside. He hit the wall and it hurt.",
      "Did she use to live here?",
      "The news was bad. The glass was empty. The canvas was torn. The bus was late.",
      "There was two feet of snow. There was one boat.",
      "The children’s plays were short. What the people has-beens call luck.",
    ])
      expect(await check(text), text).toEqual([]);
  });

  it("still catches a slip of the keyboard inside speech", async () => {
    expect(await check("“I should of known your not ready,” he said.")).toEqual([
      ["should of", "should have"],
      ["your", "you’re"],
    ]);
  });

  it("keeps its place after an emoji", async () => {
    expect(await check("🙂 He could of left.")).toEqual([["could of", "could have"]]);
  });
});

describe("speechRanges", () => {
  const spoken = (text: string) => speechRanges(text).map(([from, to]) => text.slice(from, to));
  it("reads American, British, and straight quotation marks", () => {
    expect(spoken("“Go,” she said. “Now.”")).toEqual(["“Go,”", "“Now.”"]);
    expect(spoken("‘Don’t go,’ she said.")).toEqual(["‘Don’t go,’"]);
    expect(spoken('He said "stop" twice.')).toEqual(['"stop"']);
    expect(spoken("The dogs’ bowls were empty.")).toEqual([]);
  });
  it("lets speech run on into the next paragraph", () => {
    expect(spoken("“And then he left.")).toEqual(["“And then he left."]);
  });
});
