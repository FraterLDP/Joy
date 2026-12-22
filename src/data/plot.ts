export interface Plotline {
  id: string;
  name: string;
  color: string;
  /** Where the line's name sits on the mind map, once the map has been arranged. */
  x?: number;
  y?: number;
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
  /** One running order for the whole board, so every view tells the story the same way. */
  order: number;
  /** Where the card sits on the mind map, once the map has been arranged. */
  x?: number;
  y?: number;
}

/** A line the writer drew between two cards on the mind map. */
export interface PlotLink {
  id: string;
  from: string;
  to: string;
  label: string;
}

export interface PlotBoard {
  plotlines: Plotline[];
  cards: PlotCard[];
  links?: PlotLink[];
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

export const PLOT_COLOR_NAMES: Record<string, string> = {
  "#8d4e34": "Brick",
  "#3f6b58": "Green",
  "#6b5278": "Plum",
  "#8a6a32": "Gold",
  "#3d5a73": "Blue",
  "#7a4a45": "Rose",
};

export const PLOT_STATUSES: { id: PlotCard["status"]; label: string }[] = [
  { id: "not-started", label: "To write" },
  { id: "on-the-page", label: "Drafted" },
  { id: "settled", label: "Done" },
];

export function statusLabel(status: string): string {
  return PLOT_STATUSES.find((item) => item.id === status)?.label ?? "To write";
}

/** A card wears its plot line's color unless the writer gave it one of its own. */
export function cardColor(card: PlotCard, plotlines: Plotline[]): string {
  return (
    card.color ||
    plotlines.find((line) => line.id === card.plotlineId)?.color ||
    PLOT_COLORS[0] ||
    "#8d4e34"
  );
}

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

/**
 * A beat sheet as cards. A book with enough chapters gets its beats spread from the first
 * chapter to the last. An early draft gets one beat a chapter, and the rest wait unplaced.
 */
export function cardsFromTemplate(
  template: BeatTemplate,
  plotlineId: string,
  chapterIds: string[],
  ids: string[],
  firstOrder = 0,
): PlotCard[] {
  const last = template.beats.length - 1;
  const spread = last > 0 && chapterIds.length * 2 >= template.beats.length;
  return template.beats.map((beat, index) => ({
    id: ids[index] ?? `beat-${index}`,
    plotlineId,
    chapterId:
      chapterIds[spread ? Math.round((index * (chapterIds.length - 1)) / last) : index] ?? null,
    sceneId: null,
    title: beat.name,
    pov: "",
    goal: beat.detail,
    conflict: "",
    status: "not-started",
    color: "",
    tags: [],
    custom: [],
    order: firstOrder + index,
  }));
}

/** Cards that mention the words anywhere in them, on one plot line or all of them. */
export function filterCards(
  cards: PlotCard[],
  query: { text?: string; plotlineId?: string },
): PlotCard[] {
  const words = (query.text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return cards.filter((card) => {
    if (query.plotlineId && card.plotlineId !== query.plotlineId) return false;
    const text = [
      card.title,
      card.pov,
      card.goal,
      card.conflict,
      ...card.tags,
      ...card.custom.map((field) => field.value),
    ]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Cards in the order the story tells them: by chapter, then as arranged. Unplaced cards come last. */
export function inStoryOrder(cards: PlotCard[], chapterIds: string[]): PlotCard[] {
  const place = new Map(chapterIds.map((id, index) => [id, index]));
  const at = (card: PlotCard) => place.get(card.chapterId ?? "") ?? chapterIds.length;
  return [...cards].sort((a, b) => at(a) - at(b) || a.order - b.order);
}

/** One book's cards. A card with no chapter belongs to no book yet, so every book shows it. */
export function cardsInBook(cards: PlotCard[], chapterIds: string[]): PlotCard[] {
  const known = new Set(chapterIds);
  return cards.filter((card) => card.chapterId === null || known.has(card.chapterId));
}

function nextOrder(board: PlotBoard): number {
  return board.cards.reduce((max, card) => Math.max(max, card.order + 1), 0);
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

/** A blank card in one place on the board, after the cards already there. */
export function blankCard(
  board: PlotBoard,
  plotlineId: string,
  chapterId: string | null,
  id: string,
): PlotCard {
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
    color: "",
    tags: [],
    custom: [],
    order: nextOrder(board),
  };
}

export function addCard(board: PlotBoard, card: PlotCard): PlotBoard {
  return { ...board, cards: [...board.cards, card] };
}

export function removeCard(board: PlotBoard, id: string): PlotBoard {
  return {
    ...board,
    cards: board.cards.filter((card) => card.id !== id),
    ...(board.links
      ? { links: board.links.filter((link) => link.from !== id && link.to !== id) }
      : {}),
  };
}

export function updatePlotline(
  board: PlotBoard,
  id: string,
  change: Partial<Pick<Plotline, "name" | "color">>,
): PlotBoard {
  const name = change.name?.trim();
  const before = board.plotlines.find((line) => line.id === id)?.color;
  return {
    ...board,
    // Cards that wore the old color follow the line to its new one.
    cards: change.color
      ? board.cards.map((card) =>
          card.plotlineId === id && card.color === before ? { ...card, color: "" } : card,
        )
      : board.cards,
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
  const color = board.plotlines.find((line) => line.id === id)?.color;
  return {
    ...board,
    plotlines: board.plotlines.filter((line) => line.id !== id),
    cards: board.cards.map((card) =>
      card.plotlineId === id
        ? {
            ...card,
            plotlineId: heir.id,
            color: card.color === color ? "" : card.color,
            order: next++,
          }
        : card,
    ),
  };
}

export type CardPlace = Partial<Pick<PlotCard, "plotlineId" | "chapterId" | "status">>;

/**
 * Put a card somewhere else, just before another card or after them all. The whole board is
 * renumbered, so the order reads the same in every view.
 */
export function placeCard(
  board: PlotBoard,
  id: string,
  place: CardPlace,
  beforeId: string | null,
): PlotBoard {
  const card = board.cards.find((item) => item.id === id);
  if (!card || beforeId === id) return board;
  if (place.plotlineId && !board.plotlines.some((line) => line.id === place.plotlineId))
    return board;
  const oldLine = board.plotlines.find((line) => line.id === card.plotlineId);
  const moved: PlotCard = { ...card, ...place };
  if (moved.plotlineId !== card.plotlineId && card.color === oldLine?.color) moved.color = "";
  const rest = [...board.cards].sort((a, b) => a.order - b.order).filter((item) => item.id !== id);
  const at = beforeId ? rest.findIndex((item) => item.id === beforeId) : -1;
  rest.splice(at < 0 ? rest.length : at, 0, moved);
  const order = new Map(rest.map((item, index) => [item.id, index]));
  return {
    ...board,
    cards: board.cards.map((item) => ({
      ...(item.id === id ? moved : item),
      order: order.get(item.id) ?? item.order,
    })),
  };
}

/** Swap a card with the one before or after it in the same list. Null when it is at the end. */
export function stepCard(
  board: PlotBoard,
  id: string,
  list: PlotCard[],
  step: -1 | 1,
): PlotBoard | null {
  const at = list.findIndex((card) => card.id === id);
  if (at < 0 || !list[at + step]) return null;
  // Going later means landing before the card two along, or right after the last one.
  if (step === -1) return placeCard(board, id, {}, list[at - 1]!.id);
  return placeCard(board, list[at + 1]!.id, {}, id);
}

export function linkCards(board: PlotBoard, from: string, to: string, id: string): PlotBoard {
  const links = board.links ?? [];
  const known = new Set(board.cards.map((card) => card.id));
  if (from === to || !known.has(from) || !known.has(to)) return board;
  if (
    links.some(
      (link) => (link.from === from && link.to === to) || (link.from === to && link.to === from),
    )
  )
    return board;
  return { ...board, links: [...links, { id, from, to, label: "" }] };
}

export function labelLink(board: PlotBoard, id: string, label: string): PlotBoard {
  return {
    ...board,
    links: (board.links ?? []).map((link) => (link.id === id ? { ...link, label } : link)),
  };
}

export function unlink(board: PlotBoard, id: string): PlotBoard {
  return { ...board, links: (board.links ?? []).filter((link) => link.id !== id) };
}
