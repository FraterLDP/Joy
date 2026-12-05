import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const [edition, command, ...args] = process.argv.slice(2);
if (!["classic", "pioneer"].includes(edition) || !["dev", "build"].includes(command)) {
  throw new Error("Use run-tauri.mjs classic|pioneer dev|build.");
}

const mobile =
  edition === "classic" && ["ios", "android"].includes(args[0]) ? args.shift() : undefined;
if (mobile === "ios" && process.platform === "darwin") {
  const prepare = spawnSync("python3", ["scripts/ios-entitlements.py"], { stdio: "inherit" });
  if (prepare.error) throw prepare.error;
  if (prepare.status !== 0) process.exit(prepare.status ?? 1);
}
const tauriArgs = mobile ? [mobile, command] : [command];
const publicKey = process.env.JOY_UPDATER_PUBLIC_KEY?.trim();
const signedWindowsBuild =
  !mobile && command === "build" && process.platform === "win32" && !!publicKey;
if (edition === "pioneer") {
  tauriArgs.push("--features", "pioneer", "--config", "src-tauri/tauri.pioneer.conf.json");
}
if (signedWindowsBuild) {
  if (!process.env.TAURI_SIGNING_PRIVATE_KEY) {
    throw new Error("TAURI_SIGNING_PRIVATE_KEY is required for a signed Windows build.");
  }
  tauriArgs.push(
    "--config",
    JSON.stringify({
      bundle: { createUpdaterArtifacts: true },
      plugins: {
        updater: {
          pubkey: publicKey,
          endpoints: [
            `https://github.com/FraterLDP/Joy/releases/latest/download/joy-${edition}-update.json`,
          ],
        },
      },
    }),
  );
}
const result = spawnSync(
  process.execPath,
  [require.resolve("@tauri-apps/cli/tauri.js"), ...tauriArgs, ...args],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      JOY_EDITION: edition,
      JOY_MOBILE_DEV: mobile && command === "dev" ? "1" : "0",
      JOY_SIGNED_UPDATES: signedWindowsBuild ? "1" : "0",
    },
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
