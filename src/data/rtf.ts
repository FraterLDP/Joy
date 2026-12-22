/*
 * Reads the RTF that Scrivener and other writing programs save: words, paragraphs, bold,
 * italics, underlines, and strikes. Fonts, colors, and pictures are left behind.
 */

interface Style {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
}

interface Frame extends Style {
  /** Inside a group whose words are not part of the text. */
  hidden: boolean;
  /** How many characters stand in for a \u character, for readers that cannot show it. */
  fallback: number;
  list: boolean;
  /** The address of a link whose text is being read. */
  link: string;
  /** Inside a field's instruction, where the address is. */
  address: boolean;
}

/** Groups that hold settings or things that are not prose. */
const SKIP = new Set(
  (
    "fonttbl colortbl stylesheet info pict object header headerl headerr headerf footer footerl " +
    "footerr footerf footnote annotation atnid atnauthor atnref atndate atrfstart atrfend " +
    "listtable listoverridetable revtbl rsidtbl generator themedata colorschememapping " +
    "latentstyles datastore xmlnstbl filetbl nonshppict bkmkstart bkmkend"
  ).split(" "),
);

const SIGNS: Record<string, string> = {
  emdash: "—",
  endash: "–",
  lquote: "‘",
  rquote: "’",
  ldblquote: "“",
  rdblquote: "”",
  bullet: "•",
  tab: "\t",
  emspace: " ",
  enspace: " ",
  line: "\n",
  cell: "\t",
};

function decoderFor(page: string): TextDecoder {
  const name =
    page === "10000" || page === "mac"
      ? "macintosh"
      : page === "932"
        ? "shift_jis"
        : page === "936"
          ? "gbk"
          : page === "949"
            ? "euc-kr"
            : page === "950"
              ? "big5"
              : page === "65001"
                ? "utf-8"
                : page === "874" || /^125\d$/.test(page)
                  ? `windows-${page}`
                  : "windows-1252";
  try {
    return new TextDecoder(name);
  } catch {
    return new TextDecoder("windows-1252");
  }
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** `mark` puts something around a link's words. Without it a link is only its words. */
export function readRtf(
  rtf: string,
  mark?: (address: string, edge: "from" | "to") => string,
): string {
  const token = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi;
  let decoder = decoderFor("1252");
  let bytes: number[] = [];
  let skip = 0;
  let starred = false;
  let high = "";
  let address = "";
  const paragraphs: { text: string; style: Style }[][] = [[]];
  let now: Frame = {
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    hidden: false,
    fallback: 1,
    list: false,
    link: "",
    address: false,
  };
  const stack: Frame[] = [];
  let marker = "";

  const write = (text: string) => {
    if (now.address) address += text;
    if (now.hidden || now.address || !text) return;
    if (now.list) {
      marker += text;
      return;
    }
    const line = paragraphs[paragraphs.length - 1]!;
    if (marker) {
      line.push({
        text: /\d|[a-z]/i.test(marker) ? `${marker.trim()} ` : "• ",
        style: { bold: false, italic: false, underline: false, strike: false },
      });
      marker = "";
    }
    const { bold, italic, underline, strike } = now;
    const last = line[line.length - 1];
    const same =
      last &&
      last.style.bold === bold &&
      last.style.italic === italic &&
      last.style.underline === underline &&
      last.style.strike === strike;
    if (same) last.text += text;
    else line.push({ text, style: { bold, italic, underline, strike } });
  };
  const settle = () => {
    if (!bytes.length) return;
    const text = decoder.decode(new Uint8Array(bytes));
    bytes = [];
    write(text);
  };

  for (const match of rtf.matchAll(token)) {
    const [, word, amount, hex, symbol, brace, plain] = match;
    if (hex !== undefined) {
      if (skip > 0) skip -= 1;
      else bytes.push(parseInt(hex, 16));
      continue;
    }
    settle();
    if (plain !== undefined) {
      const text = skip > 0 ? plain.slice(skip) : plain;
      skip = Math.max(0, skip - plain.length);
      // Text that is not ASCII should not be here, but some programs write it as bytes.
      if (/[\u0080-\u00ff]/.test(text) && !/[\u0100-\uffff]/.test(text)) {
        bytes.push(...[...text].map((char) => char.charCodeAt(0)));
        settle();
      } else write(text);
      continue;
    }
    if (brace === "{") {
      stack.push({ ...now });
      starred = false;
      skip = 0;
      continue;
    }
    if (brace === "}") {
      const before = stack.pop();
      if (before) {
        if (now.address) before.link = /HYPERLINK\s+"?([^"\s]+)/i.exec(address)?.[1] ?? "";
        if (now.link && !before.link && mark) write(mark(now.link, "to"));
        now = before;
      }
      skip = 0;
      continue;
    }
    if (symbol !== undefined) {
      if (symbol === "*") starred = true;
      else if (symbol === "~") write("\u00a0");
      else if (symbol === "_") write("‑");
      else if (symbol === "\n" || symbol === "\r") paragraphs.push([]);
      else if (/[\\{}]/.test(symbol)) write(symbol);
      continue;
    }
    if (word === undefined) continue;
    const on = amount !== "0";
    if (word === "u") {
      const code = Number(amount ?? 0);
      const char = String.fromCharCode(code < 0 ? code + 65536 : code);
      // Characters past U+FFFF come as two halves.
      if (/[\ud800-\udbff]/.test(char)) high = char;
      else {
        write(high && /[\udc00-\udfff]/.test(char) ? high + char : char);
        high = "";
      }
      skip = now.fallback;
    } else if (word === "uc") now.fallback = Number(amount ?? 1);
    else if (word === "ansicpg") decoder = decoderFor(amount ?? "1252");
    else if (word === "mac") decoder = decoderFor("mac");
    else if (word === "fldinst") {
      now.address = true;
      address = "";
    } else if (word === "fldrslt") {
      if (now.link && mark) write(mark(now.link, "from"));
    } else if (word === "field") now.link = "";
    else if (word === "listtext" || word === "pntext") now.list = true;
    else if (starred || SKIP.has(word)) {
      now.hidden = true;
    } else if (word === "par" || word === "sect" || word === "page" || word === "row") {
      if (!now.hidden) paragraphs.push([]);
    } else if (word === "b") now.bold = on;
    else if (word === "i") now.italic = on;
    else if (word === "ul") now.underline = on;
    else if (word === "ulnone") now.underline = false;
    else if (word === "strike" || word === "striked") now.strike = on;
    else if (word === "plain") {
      now.bold = now.italic = now.underline = now.strike = false;
    } else if (word === "v") now.hidden = on;
    else if (word in SIGNS) write(SIGNS[word]!);
    starred = false;
  }
  settle();
  return paragraphs
    .map((line) => {
      const inner = line
        .map(({ text, style }) => {
          let out = escapeHtml(text).replace(/\n/g, "<br/>");
          if (style.strike) out = `<s>${out}</s>`;
          if (style.underline) out = `<u>${out}</u>`;
          if (style.italic) out = `<em>${out}</em>`;
          if (style.bold) out = `<strong>${out}</strong>`;
          return out;
        })
        .join("");
      return `<p>${inner}</p>`;
    })
    .join("");
}

/** RTF is plain bytes. Reading it as Latin-1 keeps every byte for the reader to decode. */
export function rtfText(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  let out = "";
  for (let at = 0; at < bytes.length; at += 8192) {
    out += String.fromCharCode(...bytes.subarray(at, at + 8192));
  }
  return out;
}
