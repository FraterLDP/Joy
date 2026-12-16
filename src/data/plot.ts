export interface Plotline {
  id: string;
  name: string;
  color: string;
}

export interface PlotField {
  key: string;
  value: string;
}

export interface PlotCard {
  id: string;
  plotlineId: string;
  chapterId: string | null;
  sceneId: string | null;
  title: string;
  pov: string;
  goal: string;
  conflict: string;
  status: "not-started" | "on-the-page" | "settled";
  color: string;
  tags: string[];
  custom: PlotField[];
  order: number;
}

export interface PlotBoard {
  plotlines: Plotline[];
  cards: PlotCard[];
}

export interface Beat {
  name: string;
  detail: string;
}

export interface BeatTemplate {
  id: string;
  name: string;
  beats: Beat[];
}

export const PLOT_COLORS = ["#8d4e34", "#3f6b58", "#6b5278", "#8a6a32", "#3d5a73", "#7a4a45"];

export const BEAT_TEMPLATES: BeatTemplate[] = [
  {
    id: "heros-journey",
    name: "Hero's journey",
    beats: [
      { name: "Ordinary days", detail: "The life the hero thinks will go on." },
      { name: "The call", detail: "Something asks them to leave that life." },
      { name: "Refusal", detail: "They try to stay where they are." },
      { name: "The guide", detail: "Someone who has already gone further." },
      { name: "First step", detail: "They cross into what they do not know." },
      { name: "Trials", detail: "The road starts charging a price." },
      { name: "The cave", detail: "They come close to the thing they fear." },
      { name: "The ordeal", detail: "They lose something they were counting on." },
      { name: "The prize", detail: "They take what the journey was for." },
      { name: "The road back", detail: "The old world is no longer a safe return." },
      { name: "The last test", detail: "They use what they learned, or they fail." },
      { name: "Return", detail: "They come home, and home can tell." },
    ],
  },
  {
    id: "three-act",
    name: "Three act",
    beats: [
      { name: "The world as it stands", detail: "Show the shape of life before the break." },
      { name: "The break", detail: "The story can no longer continue as before." },
      { name: "Rising trouble", detail: "Each attempt makes the problem larger." },
      { name: "The middle turn", detail: "The goal changes, or the cost becomes clear." },
      { name: "The darkest stretch", detail: "The old plan is gone." },
      { name: "The final choice", detail: "They choose with what is left." },
      { name: "Aftermath", detail: "Show what that choice did to the world." },
    ],
  },
  {
    id: "turning-points",
    name: "Turning points",
    beats: [
      { name: "Opening image", detail: "A picture of the life before." },
      { name: "Theme stated", detail: "Someone says the lesson. It is ignored." },
      { name: "Setup", detail: "Who wants what, and what stands in the way." },
      { name: "Catalyst", detail: "The day that will not be undone." },
      { name: "Debate", detail: "Stay, or go." },
      { name: "Commitment", detail: "They step into the story on purpose." },
      { name: "The promise", detail: "The story does the thing a reader came for." },
      { name: "Midpoint", detail: "A win or a loss that raises the price." },
      { name: "Pressure", detail: "Allies and enemies both push." },
      { name: "All is lost", detail: "The plan fails." },
      { name: "The quiet", detail: "They sit with the failure." },
      { name: "A truer plan", detail: "Smaller than the old plan, and harder to fake." },
      { name: "Finale", detail: "The new plan is tested where people can see it." },
      { name: "Final image", detail: "A picture of the life after." },
    ],
  },
  {
    id: "seven-point",
    name: "Seven point",
    beats: [
      { name: "Hook", detail: "The opposite of the ending." },
      { name: "First turn", detail: "The world changes whether they agree or not." },
      { name: "First pinch", detail: "Pressure that shows the opposition." },
      { name: "Midpoint", detail: "They stop only reacting and start choosing." },
      { name: "Second pinch", detail: "The opposition wins a round." },
      { name: "Second turn", detail: "They find the last piece they were missing." },
      { name: "Resolution", detail: "The hook, reversed." },
    ],
  },
  {
    id: "five-movements",
    name: "Five movements",
    beats: [
      { name: "The ground", detail: "The life that looks steady." },
      { name: "The rise", detail: "Trouble starts, and they answer it." },
      { name: "The height", detail: "The largest success, or the largest mistake." },
      { name: "The fall", detail: "What that height costs." },
      { name: "The quiet after", detail: "What is left standing." },
    ],
  },
  {
    id: "circle-of-change",
    name: "Circle of change",
    beats: [
      { name: "The life they know", detail: "Show the person before the lack is named." },
      { name: "The lack", detail: "Something is missing, and they can feel it." },
      { name: "Crossing out", detail: "They leave the life that cannot give it to them." },
      { name: "The search", detail: "They look in the wrong places first." },
      { name: "What they find", detail: "The thing they wanted is not what they thought." },
      { name: "The price of taking it", detail: "Keeping it means giving something up." },
      { name: "The way home", detail: "They go back carrying what the road taught." },
      { name: "The life that changed", detail: "The first picture, seen again." },
    ],
  },
  {
    id: "question-and-answer",
    name: "Question and answer",
    beats: [
      {
        name: "The question",
        detail: "Something happened, and the answer is not on the page yet.",
      },
      { name: "The first wrong answer", detail: "A likely explanation that almost fits." },
      { name: "A clue that does not fit", detail: "One fact refuses the likely explanation." },
      { name: "Pressure to guess", detail: "Waiting gets more expensive than being wrong." },
      { name: "The true answer", detail: "The facts finally agree." },
      { name: "What the answer costs", detail: "Knowing it changes who can be trusted." },
    ],
  },
  {
    id: "two-people",
    name: "Two people",
    beats: [
      { name: "They notice", detail: "Each one sees the other and does not look away." },
      { name: "They want different things", detail: "Being together asks one of them to give." },
      { name: "A while together", detail: "They try the life they would have." },
      { name: "The break", detail: "The difference wins a round." },
      { name: "The choice that remains", detail: "They decide with the difference still true." },
    ],
  },
  {
    id: "road-out",
    name: "Road out and back",
    beats: [
      { name: "The reason to leave", detail: "Staying would fail someone." },
      { name: "The road", detail: "The way there is its own trouble." },
      { name: "The ally", detail: "Someone on the road knows a part they do not." },
      {
        name: "What they were sent for",
        detail: "They reach it, and it is harder to hold than to find.",
      },
      { name: "The road home", detail: "Coming back is not the same journey reversed." },
    ],
  },
  {
    id: "a-person-changes",
    name: "A person changes",
    beats: [
      { name: "What they want", detail: "The aim they would say out loud." },
      { name: "The old wound", detail: "The hurt that still chooses for them." },
      { name: "The story they tell", detail: "The explanation that keeps the wound in charge." },
      { name: "The choice", detail: "They act against that explanation." },
      {
        name: "Who they are after",
        detail: "The want is still there. The person is not the same.",
      },
    ],
  },
];

export function emptyBoard(): PlotBoard {
  return {
    plotlines: [{ id: "main", name: "Main", color: PLOT_COLORS[0] ?? "#8d4e34" }],
    cards: [],
  };
}

/** The plot line a beat sheet should land on. The chosen line wins; otherwise the first line. */
export function plotlineForBeats(lines: { id: string }[], chosenId: string): string | null {
  return lines.find((line) => line.id === chosenId)?.id ?? lines[0]?.id ?? null;
}

export function cardsFromTemplate(
  template: BeatTemplate,
  plotlineId: string,
  chapterIds: string[],
  ids: string[],
): PlotCard[] {
  return template.beats.map((beat, index) => ({
    id: ids[index] ?? `beat-${index}`,
    plotlineId,
    chapterId: chapterIds[index] ?? null,
    sceneId: null,
    title: beat.name,
    pov: "",
    goal: beat.detail,
    conflict: "",
    status: "not-started",
    color: PLOT_COLORS[index % PLOT_COLORS.length] ?? "#8d4e34",
    tags: [],
    custom: [],
    order: index,
  }));
}

export function filterCards(
  cards: PlotCard[],
  query: { character?: string; place?: string; tag?: string },
): PlotCard[] {
  const character = query.character?.trim().toLowerCase() ?? "";
  const place = query.place?.trim().toLowerCase() ?? "";
  const tag = query.tag?.trim().toLowerCase() ?? "";
  return cards.filter((card) => {
    if (character && !`${card.pov} ${card.tags.join(" ")}`.toLowerCase().includes(character))
      return false;
    if (place && !card.tags.join(" ").toLowerCase().includes(place)) return false;
    if (tag && !card.tags.join(" ").toLowerCase().includes(tag)) return false;
    return true;
  });
}

export interface OutlineChapter {
  chapterId: string | null;
  chapterTitle: string;
  items: { title: string; plotline: string; goal: string; conflict: string; status: string }[];
}

export function outlineFromBoard(
  chapters: { id: string; title: string }[],
  board: PlotBoard,
): OutlineChapter[] {
  const lines = new Map(board.plotlines.map((line) => [line.id, line.name]));
  const groups = [
    ...chapters.map((chapter) => ({ id: chapter.id as string | null, title: chapter.title })),
    { id: null, title: "Unplaced" },
  ];
  return groups
    .map((chapter) => ({
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      items: board.cards
        .filter((card) => card.chapterId === chapter.id)
        .sort((a, b) => a.order - b.order)
        .map((card) => ({
          title: card.title,
          plotline: lines.get(card.plotlineId) ?? "Plot",
          goal: card.goal,
          conflict: card.conflict,
          status: card.status,
        })),
    }))
    .filter((chapter) => chapter.chapterId !== null || chapter.items.length > 0);
}

export interface SeriesRow {
  bookId: string;
  title: string;
  chapters: number;
  cards: number;
  settled: number;
}

export function seriesRows(
  books: { id: string; title: string }[],
  chapters: { id: string; parentId: string | null }[],
  cards: PlotCard[],
): SeriesRow[] {
  return books.map((book) => {
    const chapterIds = new Set(
      chapters.filter((chapter) => chapter.parentId === book.id).map((chapter) => chapter.id),
    );
    const inBook = cards.filter((card) => card.chapterId && chapterIds.has(card.chapterId));
    return {
      bookId: book.id,
      title: book.title,
      chapters: chapterIds.size,
      cards: inBook.length,
      settled: inBook.filter((card) => card.status === "settled").length,
    };
  });
}

/** A blank card in one cell of the board, after the cards already there. */
export function blankCard(
  board: PlotBoard,
  plotlineId: string,
  chapterId: string | null,
  id: string,
): PlotCard {
  const line = board.plotlines.find((item) => item.id === plotlineId);
  const inCell = board.cards.filter(
    (card) => card.plotlineId === plotlineId && card.chapterId === chapterId,
  );
  return {
    id,
    plotlineId,
    chapterId,
    sceneId: null,
    title: "New card",
    pov: "",
    goal: "",
    conflict: "",
    status: "not-started",
    color: line?.color ?? PLOT_COLORS[0] ?? "#8d4e34",
    tags: [],
    custom: [],
    order: inCell.reduce((max, card) => Math.max(max, card.order + 1), 0),
  };
}

export function addCard(board: PlotBoard, card: PlotCard): PlotBoard {
  return { ...board, cards: [...board.cards, card] };
}

export function removeCard(board: PlotBoard, id: string): PlotBoard {
  return { ...board, cards: board.cards.filter((card) => card.id !== id) };
}

export function updatePlotline(
  board: PlotBoard,
  id: string,
  change: Partial<Pick<Plotline, "name" | "color">>,
): PlotBoard {
  const name = change.name?.trim();
  return {
    ...board,
    plotlines: board.plotlines.map((line) =>
      line.id === id
        ? {
            ...line,
            ...(name ? { name } : {}),
            ...(change.color ? { color: change.color } : {}),
          }
        : line,
    ),
  };
}

export function addPlotline(board: PlotBoard, id: string, name = "Plot line"): PlotBoard {
  return {
    ...board,
    plotlines: [
      ...board.plotlines,
      {
        id,
        name: name.trim() || "Plot line",
        color: PLOT_COLORS[board.plotlines.length % PLOT_COLORS.length] ?? "#8d4e34",
      },
    ],
  };
}

/** Where a deleted line's cards go: the first other line. Null when it is the only line. */
export function plotlineHeir(board: PlotBoard, id: string): Plotline | null {
  return board.plotlines.find((line) => line.id !== id) ?? null;
}

/**
 * Delete a plot line. Its cards move to the first other line and keep their chapter, so
 * nothing the writer made is lost. The last line cannot be deleted.
 */
export function removePlotline(board: PlotBoard, id: string): PlotBoard {
  const heir = plotlineHeir(board, id);
  if (!heir) return board;
  let next = board.cards
    .filter((card) => card.plotlineId !== id)
    .reduce((max, card) => Math.max(max, card.order + 1), 0);
  return {
    plotlines: board.plotlines.filter((line) => line.id !== id),
    cards: board.cards.map((card) =>
      card.plotlineId === id ? { ...card, plotlineId: heir.id, order: next++ } : card,
    ),
  };
}

/** Move a card to another cell, after the cards already there. */
export function moveCard(
  board: PlotBoard,
  id: string,
  plotlineId: string,
  chapterId: string | null,
): PlotBoard {
  const card = board.cards.find((item) => item.id === id);
  if (!card || !board.plotlines.some((line) => line.id === plotlineId)) return board;
  if (card.plotlineId === plotlineId && card.chapterId === chapterId) return board;
  const order = board.cards
    .filter(
      (item) => item.id !== id && item.plotlineId === plotlineId && item.chapterId === chapterId,
    )
    .reduce((max, item) => Math.max(max, item.order + 1), 0);
  return {
    ...board,
    cards: board.cards.map((item) =>
      item.id === id ? { ...item, plotlineId, chapterId, order } : item,
    ),
  };
}
