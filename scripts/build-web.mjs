import { spawnSync } from "node:child_process";
import path from "node:path";

const edition = process.env.JOY_EDITION === "pioneer" ? "pioneer" : "classic";
const env = { ...process.env, JOY_EDITION: edition };

function run(bin, args) {
  const result = spawnSync(process.execPath, [bin, ...args], { stdio: "inherit", env });
  if (result.error) {
    console.error(result.error);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const tsc = path.resolve("node_modules/typescript/bin/tsc");
const vite = path.resolve("node_modules/vite/bin/vite.js");

run(tsc, ["--noEmit"]);
run(vite, ["build", "--mode", edition]);
