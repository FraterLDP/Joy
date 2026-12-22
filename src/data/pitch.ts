import { countWords } from "./words";

export type PitchPage = "blurb" | "synopsis" | "query";

export interface PitchGuide {
  id: PitchPage;
  name: string;
  from: number;
  to: number;
  /** The questions the page has to answer, in order. */
  asks: string[];
  about: string;
}

export const PITCH_PAGES: PitchGuide[] = [
  {
    id: "blurb",
    name: "Blurb",
    from: 100,
    to: 200,
    about: "The words on the back cover and the store page. It sells the start and hides the end.",
    asks: [
      "Who is it about, and what do they want?",
      "What happens that they cannot walk away from?",
      "What do they lose if they fail?",
      "What question makes the reader open the book?",
    ],
  },
  {
    id: "synopsis",
    name: "Synopsis",
    from: 400,
    to: 800,
    about:
      "The whole story, told plainly in the present tense, for an agent. It gives away the end.",
    asks: [
      "What starts the story?",
      "What does each big choice cost?",
      "What is the darkest moment?",
      "How does it end, and who has changed?",
    ],
  },
  {
    id: "query",
    name: "Query letter",
    from: 200,
    to: 400,
    about: "One page to one agent. Most of it is the story, told like a blurb.",
    asks: [
      "Why this agent?",
      "What is the title, the kind of book, and the word count?",
      "Which two recent books would sit beside it on a shelf?",
      "Who are you, in two lines?",
    ],
  },
];

/** Says how a page stands against the length its readers expect. */
export function pitchLength(guide: Pick<PitchGuide, "from" | "to">, text: string): string {
  const words = countWords(text);
  const range = `${guide.from} to ${guide.to} is usual`;
  if (words === 0) return `${guide.from} to ${guide.to} words is usual.`;
  const count = `${words.toLocaleString("en-US")} ${words === 1 ? "word" : "words"}`;
  if (words < guide.from) return `${count}. ${range}, so there is room for more.`;
  if (words > guide.to) return `${count}. ${range}, so it needs a cut.`;
  return `${count}. A good length.`;
}

/** The synopses the writer already wrote, in order, as a first draft to cut down. */
export function synopsisDraft(chapters: { synopsis: string }[]): string {
  return chapters
    .map((chapter) => chapter.synopsis.trim())
    .filter(Boolean)
    .join("\n\n");
}

/** The few lines a magazine editor expects with a story. */
export function coverLetterDraft(title: string, words: number, penName: string): string {
  const near = Math.max(100, Math.round(words / 100) * 100).toLocaleString("en-US");
  return [
    "Dear [editor’s name],",
    `Please consider my story “${title}” (${near} words) for [magazine]. It is [not] out with other magazines.`,
    "[Where you have been published, or leave this out.]",
    "Thank you for reading.",
    penName.trim() || "[Your name]",
  ].join("\n\n");
}

/** A letter with the parts Joy knows filled in, and square brackets where only the writer knows. */
export function queryDraft(book: {
  title: string;
  words: number;
  blurb: string;
  penName: string;
}): string {
  const near = Math.max(1000, Math.round(book.words / 1000) * 1000).toLocaleString("en-US");
  return [
    "Dear [agent’s name],",
    "[One line on why you chose this agent.]",
    book.blurb.trim() || "[Your story in two or three paragraphs, told like a blurb.]",
    `${book.title.toUpperCase()} is a [kind of book], complete at ${near} words. It will appeal to readers of [a recent book] and [another].`,
    "[Who you are, in two lines.]",
    "Thank you for your time.",
    book.penName.trim() || "[Your name]",
  ].join("\n\n");
}
