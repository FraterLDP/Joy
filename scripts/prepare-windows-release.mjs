import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const [artifacts, output] = process.argv.slice(2);
if (!artifacts || !output)
  throw new Error("Usage: prepare-windows-release.mjs <artifacts> <output>");

const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const config = JSON.parse(
  await readFile(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"),
);
const version = config.version;
if (!/^\d+\.\d+\.\d+$/.test(version) || packageJson.version !== version) {
  throw new Error("The npm and Tauri versions must match and use a numeric Windows version.");
}
const checksumLines = [];
await mkdir(output, { recursive: true });

for (const edition of ["classic", "pioneer"]) {
  const input = join(artifacts, `joy-${edition}-windows-x64`);
  const files = (await readdir(input)).filter((name) => name.endsWith("-setup.exe"));
  if (files.length !== 1 || !files[0].includes(`_${version}_x64-setup.exe`)) {
    throw new Error(`Expected one ${edition} x64 installer for Joy ${version}.`);
  }
  const installer = join(input, files[0]);
  const signaturePath = `${installer}.sig`;
  const signature = (await readFile(signaturePath, "utf8")).trim();
  if (!signature) throw new Error(`Missing update signature for ${files[0]}.`);
  const filename = `Joy-${edition}-${version}-windows-x64-setup.exe`;
  await copyFile(installer, join(output, filename));
  await copyFile(signaturePath, join(output, `${filename}.sig`));
  const url = `https://github.com/FraterLDP/Joy/releases/download/v${version}/${filename}`;
  const manifest = {
    version,
    platforms: {
      "windows-x86_64": { url, signature },
    },
  };
  await writeFile(
    join(output, `joy-${edition}-update.json`),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  const digest = createHash("sha256")
    .update(await readFile(installer))
    .digest("hex");
  checksumLines.push(`${digest}  ${basename(filename)}`);
}

await writeFile(join(output, "SHA256SUMS.txt"), `${checksumLines.join("\n")}\n`);
process.stdout.write(`${version}\n`);
