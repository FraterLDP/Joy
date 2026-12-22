// Turns WordNet's database files into the small thesaurus Joy carries.
// Run: npm pack wordnet-db, unpack it, then node scripts/build-thesaurus.mjs <package/dict>
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const dict = process.argv[2];
const out = path.resolve(import.meta.dirname, "../src/data/thesaurus/words.txt");
const POS = { noun: "n", verb: "v", adj: "a", adv: "r" };
// Lists of species, diseases, chemicals, people, and places are not what a thesaurus is for.
const SKIP = new Set(["05", "08", "15", "20", "27"]);
const plain = (word) => word.replace(/\(\w+\)$/, "").replaceAll("_", " ");
const good = (word) => /^[a-z][a-z' -]*$/.test(word) && word.split(" ").length <= 3;

const synsets = new Map();
for (const [name, pos] of Object.entries(POS)) {
  for (const line of readFileSync(path.join(dict, `data.${name}`), "utf8").split("\n")) {
    if (!/^\d{8} /.test(line)) continue;
    const [head, gloss] = line.split(" | ");
    const parts = head.split(" ");
    if (pos === "n" && SKIP.has(parts[1])) continue;
    const count = parseInt(parts[3], 16);
    const words = [];
    for (let i = 0; i < count; i += 1) words.push(plain(parts[4 + i * 2]));
    const at = 4 + count * 2;
    const near = [];
    const against = [];
    for (let i = 0; i < Number(parts[at]); i += 1) {
      const [kind, offset, type, link] = parts.slice(at + 1 + i * 4, at + 5 + i * 4);
      const key = `${type === "s" ? "a" : type}${offset}`;
      if (kind === "&" || kind === "$") near.push(key);
      if (kind === "!") against.push([key, parseInt(link.slice(2), 16) - 1]);
    }
    // Slurs and obscenities are not offered in place of a writer's word.
    if (
      /ethnic slur|offensive (term|name|word|terms|names)|obscene|disparag|derogatory/i.test(gloss)
    )
      continue;
    const meaning = gloss
      .split(/; "|;/)[0]
      .replace(/^\([^)]*\) */, "")
      .replace(/[\t|"]/g, "")
      .trim();
    synsets.set(`${pos}${parts[0]}`, { pos, words, near, against, meaning });
  }
}

// The index files hold each word's meanings, commonest first. That order is kept.
const order = new Map();
for (const [name, pos] of Object.entries(POS)) {
  for (const line of readFileSync(path.join(dict, `index.${name}`), "utf8").split("\n")) {
    const parts = line.trim().split(" ");
    if (line.startsWith(" ") || parts.length < 6) continue;
    const word = plain(parts[0]);
    if (!good(word)) continue;
    const meanings = parts.slice(-Number(parts[2])).map((offset) => `${pos}${offset}`);
    order.set(
      `${word}\t${pos}`,
      meanings.filter((key) => synsets.has(key)),
    );
  }
}

const useful = (set) => set.words.filter(good).length > 1 || set.near.length || set.against.length;
const number = new Map();
const lines = [];
for (const [key, set] of synsets) {
  if (!useful(set) || !set.words.some(good)) continue;
  number.set(key, number.size);
}
for (const key of number.keys()) {
  const set = synsets.get(key);
  const cut =
    set.meaning.length > 70 ? `${set.meaning.slice(0, 70).replace(/\s\S*$/, "")}…` : set.meaning;
  const against = set.against
    .map(([to, index]) => synsets.get(to)?.words[index])
    .filter((w) => w && good(w));
  lines.push(
    [
      set.pos,
      [...new Set(set.words.filter(good))].join(","),
      set.near
        .map((to) => number.get(to))
        .filter((n) => n !== undefined)
        .map((n) => n.toString(36))
        .join(","),
      [...new Set(against)].join(","),
      cut,
    ].join("|"),
  );
}
const index = [];
for (const [key, meanings] of order) {
  const list = meanings
    .map((m) => number.get(m))
    .filter((n) => n !== undefined)
    .slice(0, 8);
  if (list.length) index.push(`${key.split("\t")[0]}|${list.map((n) => n.toString(36)).join(",")}`);
}
writeFileSync(out, `${lines.join("\n")}\n\n${index.join("\n")}\n`);
console.log(lines.length, "meanings", index.length, "words");
