import { mkdir, mkdtemp, readFile, writeFile, copyFile, lstat, realpath, rename, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const distribution = path.join(root, "dist");
const output = path.join(distribution, "sillytavern");
const name = "vertex-anti-truncation";
const frontend = ["integrations/sillytavern/preset-input.js", "integrations/sillytavern/chat-floor-input.js", "integrations/sillytavern/contract.js", "integrations/sillytavern/diagnostic-fields.js", "integrations/sillytavern/diagnostic-stream.js", "integrations/sillytavern/backend-status.js", "integrations/sillytavern/diagnostics-ui.js", "manifest.json", "public/region-editor.js", "public/region-editor.css", "src/vertex-locations.mjs",
  "integrations/sillytavern/index.js", "integrations/sillytavern/shared.js", "integrations/sillytavern/meow-stream-preview.js", "integrations/sillytavern/optimized-input.js", "integrations/sillytavern/paygo.js", "integrations/sillytavern/style.css",
  ...["optimized-input", "anti-truncation", "completion-integrity", "completion-stream", "gemini4", "sillytavern", "tag-stop", "tag-stop-rule",
    "tauritavern", "soliumbra", "meow-compat", "transport-tool-name", "unicode-input", "unsupported-params", "vertex-native", "vertex-partial-args", "vertex-protocol", "vertex-schema", "vertex-text-stream", "wire"].map(name => "src/" + name + ".mjs")];
const backendSrc = ["abort", "account-pool", "anti-truncation", "completion-integrity", "completion-stream", "config",
  "gateway", "gemini-compat", "gemini4", "image-input", "meow-compat", "model-profiles", "optimized-input", "pricing",
  "region-retry", "sillytavern", "soliumbra", "tag-stop", "tag-stop-rule", "transport-tool-name", "unicode-input", "unsupported-params",
  "vertex-auth", "vertex-locations", "vertex-long-decode", "vertex-native", "vertex-partial-args", "vertex-protocol",
  "vertex-schema", "vertex-text-stream", "wire"].map(name => `src/${name}.mjs`);
const backend = ["package.json", "package-lock.json", "assets/fonts/NotoSansCJKsc-Regular.otf", "assets/fonts/OFL.txt", "assets/fonts/NotoColorEmoji.ttf", "assets/fonts/NotoEmoji-OFL.txt", "integrations/sillytavern/server.mjs", "integrations/sillytavern/google-usage-estimate.mjs",
  "integrations/sillytavern/contract.js", "integrations/sillytavern/diagnostic-fields.js", "manifest.json", "integrations/sillytavern/server-entry.mjs", "integrations/sillytavern/server-diagnostics.mjs",
  ...backendSrc];
const hostPatches = ["chat-floor-input", "chat-database-input", "preset-exclusion", "encoding-choice-monitor"]
  .map(file => `patches/sillytavern/${file}.patch`);
const notices = ["LICENSE", "NOTICE.md", "LICENSES/Antigravity-gateway-MIT.txt", "docs/SILLYTAVERN.md", ...hostPatches];
// Placed at the package root so users can run the installer directly.
const installer = ["install.mjs", "install-windows.cmd", "install.sh", "README.txt"];
// Only replace generated directories immediately beneath this repository's real
// dist directory. Refuse links/junctions before any recursive removal on Windows.
async function verifyGeneratedDirectory(directory) {
  if (path.dirname(path.resolve(directory)) !== distribution ||
      (directory !== output && !path.basename(directory).startsWith(".sillytavern-"))) throw new Error("Unsafe package output path");
  if (await realpath(distribution) !== path.join(await realpath(root), "dist")) throw new Error("Package dist directory must not be a link");
  const entry = await lstat(directory).catch(error => { if (error.code === "ENOENT") return null; throw error; });
  if (entry?.isSymbolicLink()) throw new Error("Package output directory must not be a link");
}

await mkdir(distribution, { recursive: true });
await verifyGeneratedDirectory(output);
const staging = await mkdtemp(path.join(distribution, ".sillytavern-"));
try {
  const hashes = {};
  for (const [kind, files] of [["server", backend], ["extension", frontend]]) {
    const destination = path.join(staging, kind, name);
    for (const file of [...files, ...notices]) {
      const target = path.join(destination, file);
      await mkdir(path.dirname(target), { recursive: true });
      const source = file === "manifest.json" ? "integrations/sillytavern/manifest.json" : file;
      await copyFile(path.join(root, source), target);
      hashes[`${kind}/${name}/${file}`] = createHash("sha256").update(await readFile(target)).digest("hex");
    }
  }
  for (const file of installer) {
    await copyFile(path.join(root, "integrations/sillytavern/installer", file), path.join(staging, file));
    hashes[file] = createHash("sha256").update(await readFile(path.join(staging, file))).digest("hex");
  }
  await writeFile(path.join(staging, "SHA256.json"), JSON.stringify(hashes, null, 2) + "\n");
  await verifyGeneratedDirectory(output);
  await rm(output, { recursive: true, force: true });
  await rename(staging, output);
} finally {
  await verifyGeneratedDirectory(staging);
  await rm(staging, { recursive: true, force: true });
}
console.log(`SillyTavern server plugin, UI extension and installer packaged in ${output}`);
