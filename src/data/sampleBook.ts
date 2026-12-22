import type { NewManuscript } from "@/state/project";
import { PLOT_COLORS, type PlotBoard, type PlotCard } from "./plot";
import type { NodeMeta } from "./types";

const CARDS: {
  scene?: string;
  title: string;
  line: "light" | "tam";
  pov?: string;
  goal: string;
  conflict: string;
  status: PlotCard["status"];
}[] = [
  {
    scene: "The ferry",
    title: "Orla comes back",
    line: "tam",
    pov: "Orla",
    goal: "Count the furniture and leave in the morning.",
    conflict: "Tam lets slip that something is odd about the light.",
    status: "settled",
  },
  {
    scene: "The lamp room",
    title: "The lamp is warm",
    line: "light",
    pov: "Orla",
    goal: "Look over an empty house.",
    conflict: "The house is not as empty as it should be.",
    status: "settled",
  },
  {
    scene: "The logbook",
    title: "Last night’s entry",
    line: "light",
    pov: "Orla",
    goal: "Find her aunt’s last words.",
    conflict: "The last words were written yesterday.",
    status: "on-the-page",
  },
  {
    scene: "Tam, in the morning",
    title: "Tam won’t say",
    line: "tam",
    pov: "Orla",
    goal: "Find out who lights the lamp.",
    conflict: "Tam has been careful not to know.",
    status: "on-the-page",
  },
  {
    scene: "The fourth step",
    title: "Orla lights the lamp",
    line: "light",
    pov: "Orla",
    goal: "Catch whoever comes.",
    conflict: "Nobody comes, and Tam’s boat is out.",
    status: "on-the-page",
  },
  {
    title: "Next morning",
    line: "light",
    pov: "Orla",
    goal: "Read the log.",
    conflict: "Whose handwriting is it?",
    status: "not-started",
  },
];

function sampleBoard(nodes: NodeMeta[]): PlotBoard {
  const last = nodes.filter((node) => node.kind === "chapter").at(-1);
  const cards = CARDS.map(({ scene, title, line, pov = "", goal, conflict, status }, order) => {
    const node = nodes.find((item) => item.kind === "scene" && item.title === scene);
    return {
      id: `sample-${order + 1}`,
      plotlineId: line,
      chapterId: node?.parentId ?? last?.id ?? null,
      sceneId: node?.id ?? null,
      title,
      pov,
      goal,
      conflict,
      status,
      color: "",
      tags: [],
      custom: [],
      order,
    };
  });
  return {
    plotlines: [
      { id: "light", name: "Who keeps the light?", color: PLOT_COLORS[3]! },
      { id: "tam", name: "Orla and Tam", color: PLOT_COLORS[4]! },
    ],
    cards,
    links: [
      { id: "sample-link-1", from: "sample-2", to: "sample-3", label: "makes her read" },
      { id: "sample-link-2", from: "sample-4", to: "sample-5", label: "so she waits" },
    ],
  };
}

/**
 * A short book to try Joy with. The story was written for Joy, so nobody else owns any of it.
 * It uses scenes, summaries, statuses, labels, margin notes, World and the Library.
 */
export const SAMPLE_NAME = "Sample book";

export const sampleBook: NewManuscript = {
  title: "The Lamp at Kettle Point",
  board: sampleBoard,
  chapters: [
    {
      title: "Chapter One: The Keeper’s Coat",
      synopsis:
        "Orla Finch comes back to Kettle Point to close up her aunt’s lighthouse, and finds the lamp lit.",
      scenes: [
        {
          title: "The ferry",
          synopsis:
            "Orla arrives on the last ferry. Tam says nobody has kept the light for a year.",
          status: "Revised",
          labels: ["Orla"],
          body: [
            "The ferry put Orla Finch down at Kettle Point with one bag, one key, and eleven minutes of daylight.",
            "“You’ll want to be quick,” said Tam Reddy, who ran the ferry and had once, when they were both nine, pushed her off this same pier. “There’s no power up there. Hasn’t been since your aunt went.”",
            "“I only need tonight. I’m counting the furniture.”",
            "“Counting it.”",
            "“For the sale.”",
            "Tam looked up the hill for longer than the hill deserved. “Well,” he said. “It’s a year since anybody kept that light. Mind the fourth step.”",
          ].join("\n\n"),
          notes: [
            {
              quote: "Mind the fourth step",
              body: "This is a margin note. The fourth step comes back in Chapter Three, so keep this line.",
            },
          ],
        },
        {
          title: "The lamp room",
          synopsis: "The house is cold and empty. The lamp at the top is warm.",
          status: "Revised",
          labels: ["Orla", "Mystery"],
          body: [
            "The house had been shut up properly. Sheets lay over the chairs, and salt lay over the sheets.",
            "Her aunt’s coat still hung by the stairs. Orla put it on, because the cold had a year’s start on her, and climbed.",
            "She counted as she went: *two chairs, one table, one clock, stopped.* She stepped over the fourth step without thinking about it, and only at the top did she wonder how her feet had known.",
            "Then she put her hand on the brass of the great lamp, and took it away again.",
            "It was warm.",
          ].join("\n\n"),
        },
      ],
      body: "",
    },
    {
      title: "Chapter Two: What the Log Said",
      synopsis: "The logbook has been kept every night since Aunt Maren died. The writing is hers.",
      scenes: [
        {
          title: "The logbook",
          synopsis: "Orla reads the log. The last entry is from last night.",
          status: "First draft",
          labels: ["Orla", "Mystery"],
          body: [
            "The log was where it had always been, under the window, with a pencil on a string.",
            "Orla turned to the end to find the last thing her aunt had written. She meant to be sad about it, and then to put it in the bag.",
            "> *Wind north-west. Two boats in. Lamp lit at dusk.*",
            "It was dated yesterday.",
            "She turned back a page, and another. Every night had its line, all the way to the winter and out the other side, in the small upright hand that had signed eighteen of her birthday cards.",
          ].join("\n\n"),
          notes: [
            {
              quote: "eighteen of her birthday cards",
              body: "Orla is 34. Why did the cards stop at eighteen? Answer this, or change the number.",
            },
          ],
        },
        {
          title: "Tam, in the morning",
          synopsis: "Tam will not say who keeps the light, only that boats still come in by it.",
          status: "First draft",
          labels: ["Orla", "Tam"],
          body: [
            "“You said nobody kept it,” said Orla.",
            "Tam went on coiling the rope. He was making a very good job of it.",
            "“I said it was a year since anybody did. That’s so.” He set the coil down. “I didn’t say it was dark.”",
            "“Who lights it, Tam?”",
            "“I bring the boat in,” he said. “I see a light, and I steer by it, and I’m home. I never thought it was manners to ask.”",
          ].join("\n\n"),
        },
      ],
      body: "",
    },
    {
      title: "Chapter Three: Dusk",
      synopsis: "Orla stays to see who comes. Nobody does, and a boat is out.",
      scenes: [
        {
          title: "The fourth step",
          synopsis: "Orla waits in the dark. When nobody comes, she lights the lamp herself.",
          status: "To write",
          labels: ["Orla", "Mystery"],
          body: [
            "She sat on the fourth step, which did not creak, because it was the one that gave way, and somebody had mended it.",
            "Dusk came. Nobody came with it.",
            "Out past the point, one small light was moving about as if it had lost something. *Tam*, she thought. *Eleven minutes.*",
            "Orla got up. She had the coat on already.",
          ].join("\n\n"),
          notes: [
            {
              quote: "She had the coat on already.",
              body: "Your turn. What does she find in the log the next morning? Write on from here, or start a new scene.",
            },
          ],
        },
      ],
      body: "",
    },
  ],
  entries: [
    {
      entryType: "character",
      title: "Orla Finch",
      body: "Thirty-four. Sells other people’s houses, and is good at it. Left Kettle Point at eighteen and has not said why.",
    },
    {
      entryType: "character",
      title: "Tam Reddy",
      body: "Runs the ferry. Never lies, and is careful about which true thing he says.",
    },
    {
      entryType: "character",
      title: "Maren Finch",
      body: "Orla’s aunt, and keeper of the light for forty years. Died last winter.",
    },
    {
      entryType: "place",
      title: "Kettle Point",
      body: "A headland with a pier, a hill, and a lighthouse. The last ferry is at dusk.",
    },
  ],
  library: [
    {
      title: "About this sample",
      body: [
        "This little book is here so you can try things without risking your own work. Change anything you like.",
        "- In Composition, click a margin note to jump to its words.",
        "- In Plot, open the Next morning card and decide what happens. Then look at the board and the mind map.",
        "- In World, open Orla Finch and add what you know about her.",
        "- In Page Design, choose a look and turn the pages.",
        "- In Publish, export the book and open it in Word or an e-reader.",
        "To remove the sample, close the project and delete its folder.",
      ].join("\n\n"),
    },
  ],
};
