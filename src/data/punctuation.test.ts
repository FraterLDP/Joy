import { expect, it } from "vitest";
import { punctuationSuggestions } from "./punctuation";

it("suggests spacing before and after punctuation in prose", () => {
  expect(
    punctuationSuggestions("Wait ,Maeve;we must talk.").map(({ from, to, replacement }) => [
      from,
      to,
      replacement,
    ]),
  ).toEqual([
    [4, 5, ""],
    [6, 6, " "],
    [12, 12, " "],
  ]);
});

it("leaves numbers and expressive sentence punctuation alone", () => {
  expect(punctuationSuggestions("Why?! The total was 1,250. Wait; she left.")).toEqual([]);
});
