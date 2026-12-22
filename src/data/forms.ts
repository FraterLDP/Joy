import type { BeatTemplate } from "./plot";
import { PITCH_PAGES, type PitchGuide } from "./pitch";
import type { Features } from "./types";

/**
 * What a project is. It changes the words on the screen, the shapes and entry types offered
 * first, and how the book is sent out. The folder and its files are the same for all of them.
 */
export type FormId = "novel" | "memoir" | "nonfiction" | "stories" | "script";

export interface WritingForm {
  id: FormId;
  name: string;
  detail: string;
  untitled: string;
  /** What the binder calls each level. */
  book: string;
  chapter: string;
  scene: string;
  /** Entry types offered first in World. */
  types: string[];
  /** Parts of Joy that start switched off. Settings turns them on. */
  off: (keyof Features)[];
  beats: BeatTemplate[];
  /** Offers numbered notes for sources. */
  notes?: boolean;
  pitch: PitchGuide[];
}

const beats = (id: string, name: string, list: [string, string][]): BeatTemplate => ({
  id,
  name,
  beats: list.map(([beat, detail]) => ({ name: beat, detail })),
});

const [BLURB, SYNOPSIS, QUERY] = PITCH_PAGES as [PitchGuide, PitchGuide, PitchGuide];

const STORY_TYPES = [
  "character",
  "place",
  "faction",
  "deity",
  "item",
  "creature",
  "culture",
  "religion",
  "magic",
  "event",
  "lore",
];

export const FORMS: WritingForm[] = [
  {
    id: "novel",
    name: "Novel or series",
    detail: "Books, chapters and scenes, with a shared world.",
    untitled: "Untitled novel",
    book: "Book",
    chapter: "Chapter",
    scene: "Scene",
    types: STORY_TYPES,
    off: [],
    beats: [],
    pitch: PITCH_PAGES,
  },
  {
    id: "memoir",
    name: "Memoir",
    detail: "A true story. Keeps track of people, permissions and what you checked.",
    untitled: "Untitled memoir",
    book: "Book",
    chapter: "Chapter",
    scene: "Scene",
    types: ["character", "place", "event", "source", "idea"],
    off: ["maps", "secrets"],
    notes: true,
    beats: [
      beats("memoir-question", "One question, answered late", [
        ["The moment that would not leave you", "Open inside it, before you explain it."],
        ["Who you were then", "What you believed, and why it made sense."],
        ["The question", "Say what the book is trying to find out."],
        ["What you were told", "The family or public version."],
        ["The first crack", "Something that did not fit that version."],
        ["Going to look", "Letters, places, people who were there."],
        ["The hardest scene", "The one you would rather leave out."],
        ["What you got wrong", "Your own part in it."],
        ["What you know now", "The older narrator answers, as far as you can."],
        ["The last image", "Then and now, side by side."],
      ]),
      beats("memoir-braid", "Then and now, braided", [
        ["Now: what set it off", "The present-day reason to look back."],
        ["Then: the beginning", "The first scene of the past."],
        ["Now: what you hoped to find", "What is at stake in telling it."],
        ["Then: it gets harder", "The past closes in."],
        ["Now: resistance", "Someone, or you, would rather stop."],
        ["Then: the worst of it", "Told plainly."],
        ["Where they meet", "The past changes something in the present."],
        ["Now: living with it", "What is different."],
      ]),
    ],
    pitch: [
      {
        ...BLURB,
        asks: [
          "What happened to you, in one line?",
          "What did it make you ask?",
          "Why does it matter to someone who has never met you?",
          "What will the reader carry away?",
        ],
      },
      {
        ...SYNOPSIS,
        about: "The whole story, told plainly in the present tense, for an agent. Use “I”.",
      },
      QUERY,
    ],
  },
  {
    id: "nonfiction",
    name: "Nonfiction",
    detail: "Chapters and sections, sources, and numbered notes at the back.",
    untitled: "Untitled book",
    book: "Book",
    chapter: "Chapter",
    scene: "Section",
    types: ["source", "idea", "character", "place", "event"],
    off: ["maps", "secrets", "relationships", "continuity"],
    notes: true,
    beats: [
      beats("argument", "Make a case", [
        ["The problem, in one scene", "A person or a day that shows it."],
        ["What most people think", "State it fairly."],
        ["What is wrong with that", "The evidence it leaves out."],
        ["Your claim", "One sentence the rest of the book supports."],
        ["First reason", "Your strongest, with its sources."],
        ["Second reason", "A different kind of evidence."],
        ["The best objection", "Answer it, or admit what it costs you."],
        ["What follows", "What changes if you are right."],
        ["What to do", "The next step for one reader."],
      ]),
      beats("how-to", "Teach a skill", [
        ["Where the reader is now", "What they have tried, and why it did not work."],
        ["What they will be able to do", "Show the result early."],
        ["The one idea underneath", "What every step depends on."],
        ["First small win", "Something to do today."],
        ["The steps", "One chapter each, in the order they are needed."],
        ["Where people get stuck", "The common mistakes and the way out."],
        ["Harder cases", "When the simple method is not enough."],
        ["Keeping it going", "What to do next month."],
      ]),
      beats("narrative-nonfiction", "Tell a true story", [
        ["Open in the middle", "A scene you can source, line by line."],
        ["The people", "Who wanted what."],
        ["The world around them", "Only the history a reader needs here."],
        ["The turn", "The day it could no longer be stopped."],
        ["What nobody knew", "What the records show now."],
        ["The outcome", "Told in order, without hurry."],
        ["What it left behind", "Why it still matters."],
      ]),
    ],
    pitch: [
      {
        ...BLURB,
        asks: [
          "What problem or question does the reader have?",
          "What does this book give them that others do not?",
          "Why are you the one to write it?",
          "What will be different after they read it?",
        ],
      },
      {
        ...SYNOPSIS,
        name: "Proposal",
        from: 1500,
        to: 5000,
        about:
          "Nonfiction is often sold before it is finished, from a proposal and a sample chapter.",
        asks: [
          "What is the book, and why now?",
          "Who will buy it, and how do you reach them?",
          "Which books are nearest to it, and how does yours differ?",
          "Who are you, and what have you done on this subject?",
          "What is in each chapter, in a paragraph?",
        ],
      },
      QUERY,
    ],
  },
  {
    id: "stories",
    name: "Short stories",
    detail: "Each story stands alone. Send one out, or publish them together.",
    untitled: "Untitled stories",
    book: "Collection",
    chapter: "Story",
    scene: "Scene",
    types: STORY_TYPES,
    off: ["continuity", "maps"],
    beats: [
      beats("story-one-change", "One thing changes", [
        ["Someone wants something", "In the first lines."],
        ["It is not that simple", "One obstacle is enough."],
        ["They try", "And it costs more than they thought."],
        ["The turn", "What they learn, do, or give up."],
        ["Stop", "One beat sooner than feels safe."],
      ]),
      beats("story-ordinary-strange", "Ordinary, then strange", [
        ["An ordinary day", "With one detail out of place."],
        ["Look closer", "The detail does not go away."],
        ["The rule", "What this strangeness wants or allows."],
        ["The choice", "Go along with it, or not."],
        ["The new ordinary", "What they now live with."],
      ]),
      beats("story-two-scenes", "Two scenes and a gap", [
        ["Before", "Two people, and what they do not say."],
        ["The gap", "What happened between. Leave it out."],
        ["After", "The same two people. The reader works it out."],
      ]),
    ],
    pitch: [
      {
        id: "query",
        name: "Cover letter",
        from: 50,
        to: 150,
        about:
          "A few lines to a magazine editor. The story speaks for itself, so do not explain it.",
        asks: [
          "What is the title, and the word count?",
          "Is it out with other magazines too?",
          "Where have you been published, if anywhere?",
        ],
      },
      BLURB,
    ],
  },
  {
    id: "script",
    name: "Script",
    detail: "For film and television. Joy lays out the page as you type.",
    untitled: "Untitled script",
    book: "Script",
    chapter: "Act",
    scene: "Scene",
    types: ["character", "place", "event", "item", "lore"],
    off: ["maps", "secrets"],
    beats: [
      beats("feature-script", "Feature film, about 110 pages", [
        ["Opening image, page 1", "The world, and its trouble, without a word if you can."],
        ["What is missing, by page 10", "What the lead wants, and what they need."],
        ["The upset, about page 12", "Something they cannot ignore."],
        ["Into it, about page 25", "They choose, and the act ends."],
        ["The fun of it, pages 30 to 50", "The film on the poster."],
        ["Midpoint, about page 55", "A false win or a false loss."],
        ["It closes in, pages 60 to 75", "Their flaw makes it worse."],
        ["The low point, about page 80", "The plan is gone."],
        ["The last push, pages 85 to 105", "They do what they could not do on page 1."],
        ["Final image", "The first one, changed."],
      ]),
      beats("hour-pilot", "One-hour pilot", [
        ["Teaser", "A question that keeps people from leaving."],
        ["Act one", "The lead, the place, and the case or trouble of the week."],
        ["Act two", "The first answer is wrong."],
        ["Act three", "It becomes personal."],
        ["Act four", "The worst choice of the hour."],
        ["Act five", "This story ends. The larger one opens."],
      ]),
      beats("half-hour", "Half-hour episode", [
        ["Cold open", "One joke or one problem, fast."],
        ["Act one", "Two people want things that cannot both happen."],
        ["Act two", "Everyone makes it worse, for good reasons."],
        ["Act three", "It all lands in one room."],
        ["Tag", "Back to normal, nearly."],
      ]),
    ],
    pitch: [
      {
        ...BLURB,
        name: "Logline",
        from: 20,
        to: 50,
        about: "One or two sentences. It is what people repeat when you leave the room.",
        asks: [
          "Who is it about, described in two or three words?",
          "What must they do, and what happens if they fail?",
          "What makes it hard, or new?",
        ],
      },
      {
        ...SYNOPSIS,
        name: "Treatment",
        from: 500,
        to: 3000,
        about: "The whole film in prose, in the present tense: only what we would see and hear.",
      },
      {
        ...QUERY,
        from: 100,
        to: 250,
        about: "A short email to a manager or producer. Lead with the logline.",
        asks: [
          "Why this person?",
          "What are the title, the kind of film or show, and the logline?",
          "Who are you, in two lines?",
        ],
      },
    ],
  },
];

export function formOf(id: string | undefined): WritingForm {
  return FORMS.find((form) => form.id === id) ?? FORMS[0]!;
}

const CHILD: Record<string, "book" | "chapter" | "scene"> = {
  series: "book",
  book: "chapter",
  chapter: "scene",
};

/** What the next part under a node is called, and the title it starts with. */
export function childOf(form: WritingForm, kind: string, count: number) {
  const child = CHILD[kind];
  return child ? { kind: child, noun: form[child], title: `${form[child]} ${count}` } : null;
}

/** "Chapter 1", "Section 1", and so on: names Joy gave, which a writer has not changed. */
export function isStarterTitle(title: string, kind: "chapter" | "scene"): boolean {
  return FORMS.some((form) => title === `${form[kind]} 1`);
}
