export interface PunctuationSuggestion {
  from: number;
  to: number;
  replacement: string;
  reason: string;
}

export function punctuationSuggestions(text: string): PunctuationSuggestion[] {
  const suggestions: PunctuationSuggestion[] = [];
  for (const match of text.matchAll(/(?<=\p{L})[ \t]+(?=[,;])/gu)) {
    suggestions.push({
      from: match.index,
      to: match.index + match[0].length,
      replacement: "",
      reason: "Remove the space before punctuation",
    });
  }
  for (const match of text.matchAll(/(?<=\p{L}[ \t]*[,;])(?=\p{L})/gu)) {
    suggestions.push({
      from: match.index,
      to: match.index,
      replacement: " ",
      reason: "Add a space after punctuation",
    });
  }
  for (const match of text.matchAll(/(?<=\p{Ll}{2}\.)(?=\p{Lu}\p{Ll})/gu)) {
    suggestions.push({
      from: match.index,
      to: match.index,
      replacement: " ",
      reason: "Add a space after period",
    });
  }
  return suggestions.sort((a, b) => a.from - b.from);
}
