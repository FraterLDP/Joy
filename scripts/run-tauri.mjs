import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const [edition, command, ...args] = process.argv.slice(2);
if (!["classic", "pioneer"].includes(edition) || !["dev", "build"].includes(command)) {
  throw new Error("Use run-tauri.mjs classic|pioneer dev|build.");
}

const tauriArgs = [command];
if (edition === "pioneer") {
  tauriArgs.push("--features", "pioneer", "--config", "src-tauri/tauri.pioneer.conf.json");
}
const result = spawnSync(
  process.execPath,
  [require.resolve("@tauri-apps/cli/tauri.js"), ...tauriArgs, ...args],
  { stdio: "inherit", env: { ...process.env, JOY_EDITION: edition } },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
