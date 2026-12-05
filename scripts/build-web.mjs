import { spawnSync } from "node:child_process";

const edition = process.env.JOY_EDITION === "pioneer" ? "pioneer" : "classic";
const env = { ...process.env, JOY_EDITION: edition };

function run(args) {
  const result = spawnSync("npx", args, { stdio: "inherit", env });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run(["tsc", "--noEmit"]);
run(["vite", "build", "--mode", edition]);
