import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const assets = path.resolve("dist/assets");
let files = [];
try {
  files = readdirSync(assets).filter((name) => name.endsWith(".js"));
} catch {
  console.error("No dist/assets folder. Run npm run build:web:classic first.");
  process.exit(1);
}

const forbidden = [
  "Use a model on this computer",
  "plugin:http|fetch",
  "Ask about selection",
  "list_chats",
  "api.openai.com",
  "api.anthropic.com",
  "generativelanguage.googleapis.com",
  "127.0.0.1:11434",
  "127.0.0.1:1234",
];
for (const name of files) {
  const file = path.join(assets, name);
  if (!statSync(file).isFile()) continue;
  const text = readFileSync(file, "utf8");
  for (const marker of forbidden) {
    if (text.includes(marker)) {
      console.error(`Classic bundle contains ${marker} in ${name}.`);
      process.exit(1);
    }
  }
}

console.log("Classic bundle does not include the pioneer AI module.");
