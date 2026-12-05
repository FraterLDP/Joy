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

const marker = "JOY_PIONEER_AI_MODULE";
for (const name of files) {
  const file = path.join(assets, name);
  if (!statSync(file).isFile()) continue;
  const text = readFileSync(file, "utf8");
  if (text.includes(marker)) {
    console.error(`Classic bundle contains the pioneer AI marker in ${name}.`);
    process.exit(1);
  }
}

console.log("Classic bundle does not include the pioneer AI module.");
