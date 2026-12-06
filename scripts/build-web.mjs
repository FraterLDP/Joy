import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { build } from "vite";

const require = createRequire(import.meta.url);
const edition = (process.argv[2] ?? process.env.JOY_EDITION) === "pioneer" ? "pioneer" : "classic";
process.env.JOY_EDITION = edition;
const result = spawnSync(process.execPath, [require.resolve("typescript/bin/tsc"), "--noEmit"], {
  stdio: "inherit",
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
await build({ mode: edition });
