/** A small Scrivener 3 project, written the way Scrivener writes it on a Mac and on Windows. */
const head = String.raw`{\rtf1\ansi\ansicpg1252\cocoartf2709
\cocoatextscaling0{\fonttbl\f0\froman\fcharset0 Palatino-Roman;}
{\colortbl;\red255\green255\blue255;}
{\*\expandedcolortbl;;}
\pard\tx360\fi360\sl264\slmult1\pardirnatural\partightenfactor0
\f0\fs26 \cf0 `;

const item = (id: string, type: string, title: string, inner = "", meta = "") =>
  `<BinderItem UUID="${id}" Type="${type}" Created="2024-01-01 10:00:00 +0000">` +
  `<Title>${title}</Title><MetaData><IncludeInCompile>Yes</IncludeInCompile>${meta}</MetaData>` +
  `<TextSettings><TextSelection>0,0</TextSelection></TextSettings>` +
  (inner ? `<Children>${inner}</Children>` : "") +
  `</BinderItem>`;

const binder = `<?xml version="1.0" encoding="UTF-8"?>
<ScrivenerProject Template="No" Version="2.0">
<Binder>${[
  item(
    "DRAFT",
    "DraftFolder",
    "Manuscript",
    item(
      "PART1",
      "Folder",
      "Part One",
      item(
        "CH1",
        "Folder",
        "The Barn",
        item("S1", "Text", "Hay &amp; Dust", "", "<LabelID>2</LabelID><StatusID>3</StatusID>") +
          item("S2", "Text", "Nightfall", "", "<LabelID>-1</LabelID><StatusID>-1</StatusID>"),
      ) + item("CH2", "Folder", "The River", item("S3", "Text", "Crossing")),
    ) + item("EP", "Text", "Epilogue"),
  ),
  item(
    "RES",
    "ResearchFolder",
    "Research",
    item("R1", "Text", "Well depths") + item("IMG", "Image", "Map of the valley"),
  ),
  item("CHAR", "Folder", "Characters", item("C1", "Text", "Ada Wren")),
  item("TPL", "Folder", "Template Sheets", item("T1", "Text", "Character Sketch")),
  item("TRASH", "TrashFolder", "Trash", item("X1", "Text", "Old opening")),
].join("")}</Binder>
<LabelSettings><Title>Label</Title><DefaultLabelID>-1</DefaultLabelID><Labels>
<Label ID="-1">No Label</Label><Label ID="2" Color="1 0 0">Ada</Label></Labels></LabelSettings>
<StatusSettings><Title>Status</Title><StatusItems>
<Status ID="-1">No Status</Status><Status ID="3">First Draft</Status></StatusItems></StatusSettings>
</ScrivenerProject>`;

export const scrivenerFiles: Record<string, string> = {
  "Lantern.scriv/Lantern.scrivx": binder,
  "Lantern.scriv/Files/Data/S1/content.rtf": `${head}${String.raw`<$Scr_Ps::0>The colonel \'93refused\'94 to see them. She boarded 
\f1\i The Little Wren
\f0\i0 , \ul underlined\ulnone , for 5 * 3.\
1984. That was the year \'97 a caf\'e9 by {\field{\*\fldinst{HYPERLINK "scrivcmt://AB12"}}{\fldrslt the well}}.\
\
\u8220 ?Go,\u8221 ? he said. \uc0\u55357 \u56832 <!$Scr_Ps::0>}`}`,
  "Lantern.scriv/Files/Data/S1/content.comments": `<?xml version="1.0" encoding="UTF-8"?>
<Comments Version="1.0"><Comment ID="AB12" Footnote="No" Color="1 1 0"><![CDATA[{\\rtf1\\ansi\\ansicpg1252 {\\fonttbl\\f0 Arial;}\\f0 How deep is it?}]]></Comment></Comments>`,
  "Lantern.scriv/Files/Data/S1/synopsis.txt": "They reach the fort.",
  "Lantern.scriv/Files/Data/S1/notes.rtf": `${head}Check the date.}`,
  "Lantern.scriv/Files/Data/S2/content.rtf": `${head}Night fell.}`,
  "Lantern.scriv/Files/Data/S3/synopsis.txt": "The crossing goes wrong.",
  "Lantern.scriv/Files/Data/CH1/synopsis.txt": "Two strangers shelter.",
  "Lantern.scriv/Files/Data/EP/content.rtf": `${head}Years later.}`,
  "Lantern.scriv/Files/Data/R1/content.rtf": String.raw`{\rtf1\ansi{\listtext	\'95	}Forty feet.\par {\listtext	2.	}Stone lined.}`,
  "Lantern.scriv/Files/Data/IMG/content.png": "not really a picture",
  "Lantern.scriv/Files/Data/C1/content.rtf": `${head}Keeps the lamp.}`,
  "Lantern.scriv/Files/Data/X1/content.rtf": `${head}Thrown away.}`,
};
