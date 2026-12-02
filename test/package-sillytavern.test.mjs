import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, copyFile, cp, writeFile, readFile, readdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";

const execute = promisify(execFile);
const repository = fileURLToPath(new URL("../", import.meta.url));
const script = fileURLToPath(new URL("../scripts/package-sillytavern.mjs", import.meta.url));
const packageName = "vertex-anti-truncation";
const integration = "integrations/sillytavern";
const backendSources = ["abort", "account-pool", "anti-truncation", "completion-integrity", "completion-stream", "config",
  "gateway", "gemini-compat", "gemini4", "image-input", "meow-compat", "model-profiles", "optimized-input", "pricing",
  "region-retry", "sillytavern", "soliumbra", "tag-stop", "tag-stop-rule", "transport-tool-name", "unicode-input", "unsupported-params",
  "vertex-auth", "vertex-locations", "vertex-long-decode", "vertex-native", "vertex-partial-args", "vertex-protocol",
  "vertex-schema", "vertex-text-stream", "wire"].map(name => `src/${name}.mjs`);
const excludedBackendSources = ["current", "console-server", "model-discovery", "network-config", "settings-store", "tauritavern"]
  .map(name => `src/${name}.mjs`);

async function packagingRepo(t) {
  const temporary = await mkdtemp(path.join(tmpdir(), "vertex-package-test-"));
  const root = path.join(temporary, "repo");
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const temporaryScript = path.join(root, "scripts/package-sillytavern.mjs");
  await mkdir(path.dirname(temporaryScript), { recursive: true });
  await copyFile(script, temporaryScript);
  return { root, temporary, run: () => execute(process.execPath, [temporaryScript]) };
}

async function fixture(t) {
  const repo = await packagingRepo(t);
  const { root } = repo;
  const files = ["package-lock.json", "package.json", "public/region-editor.js", "public/region-editor.css",
    "assets/fonts/NotoSansCJKsc-Regular.otf", "assets/fonts/OFL.txt", "assets/fonts/NotoColorEmoji.ttf", "assets/fonts/NotoEmoji-OFL.txt",
    ...["index.js", "preset-input.js", "chat-floor-input.js", "contract.js", "shared.js", "meow-stream-preview.js", "paygo.js", "optimized-input.js",
      "style.css", "server.mjs", "server-entry.mjs", "google-usage-estimate.mjs", "diagnostic-fields.js", "diagnostic-stream.js",
      "diagnostics-ui.js", "backend-status.js", "server-diagnostics.mjs", "installer/install.mjs", "installer/install-windows.cmd",
      "installer/install.sh", "installer/README.txt"].map(file => `${integration}/${file}`),
    ...backendSources, ...excludedBackendSources, "LICENSE", "NOTICE.md", "LICENSES/Antigravity-gateway-MIT.txt", "docs/SILLYTAVERN.md",
    ...["chat-floor-input", "chat-database-input", "preset-exclusion", "encoding-choice-monitor"].map(file => `patches/sillytavern/${file}.patch`)];
  const contents = new Map(files.map(file => [file, `fixture ${file}\n`]));
  contents.set("manifest.json", '{"display_name":"Repository manifest"}\n');
  contents.set(`${integration}/manifest.json`, '{"display_name":"SillyTavern manifest"}\n');
  for (const [file, content] of contents) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), content);
  }
  return { ...repo, contents };
}

async function filesIn(directory, prefix = "") {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    if (entry.isDirectory()) result.push(...await filesIn(path.join(directory, entry.name), relative + "/"));
    else result.push(relative);
  }
  return result;
}

test("SillyTavern packages contain only current whitelisted files and preserve neighboring files", async t => {
  const { root, contents, run } = await fixture(t);
  const output = path.join(root, "dist/sillytavern");
  await mkdir(path.join(output, "server/vertex-anti-truncation/src"), { recursive: true });
  await writeFile(path.join(output, "server/vertex-anti-truncation/src/obsolete.mjs"), "stale source");
  await writeFile(path.join(output, "old-release.txt"), "stale artifact");
  await writeFile(path.join(root, "dist/keep.txt"), "other artifact");
  await run();
  const hashes = JSON.parse(await readFile(path.join(output, "SHA256.json"), "utf8"));
  assert.deepEqual((await filesIn(output)).sort(), [...Object.keys(hashes), "SHA256.json"].sort());
  assert.ok(!Object.keys(hashes).some(file => file.includes("obsolete") || file.includes("old-release")));
  for (const [file, digest] of Object.entries(hashes)) {
    assert.equal(createHash("sha256").update(await readFile(path.join(output, file))).digest("hex"), digest);
  }
  const server = new Set(await filesIn(path.join(output, "server", packageName)));
  const extension = new Set(await filesIn(path.join(output, "extension", packageName)));
  assert.deepEqual([...server].filter(file => file.startsWith("src/")).sort(), [...backendSources].sort());
  for (const file of ["contract.js", "diagnostic-fields.js"]) {
    assert.ok(server.has(`${integration}/${file}`), `Server package is missing ${file}`);
  }
  for (const file of ["shared.js", "optimized-input.js", "diagnostic-stream.js"]) {
    assert.ok(!server.has(`${integration}/${file}`), `Server package includes ${file}`);
  }
  assert.ok(extension.has(`${integration}/contract.js`), "Extension package is missing contract.js");
  for (const kind of ["server", "extension"]) {
    assert.equal(await readFile(path.join(output, kind, packageName, "manifest.json"), "utf8"), contents.get(`${integration}/manifest.json`));
  }
  for (const [file, content] of contents) assert.equal(await readFile(path.join(root, file), "utf8"), content);
  assert.equal(await readFile(path.join(root, "dist/keep.txt"), "utf8"), "other artifact");
  assert.deepEqual((await readdir(path.join(root, "dist"))).sort(), ["keep.txt", "sillytavern"]);
  await run();
  assert.deepEqual(JSON.parse(await readFile(path.join(output, "SHA256.json"), "utf8")), hashes);
});

test("SillyTavern packages contain the relative ESM dependency closures of their entries", async t => {
  const { root, run } = await packagingRepo(t);
  const inputs = ["src", integration, "assets/fonts", "public/region-editor.js", "public/region-editor.css", "patches/sillytavern",
    "docs/SILLYTAVERN.md", "LICENSES", "LICENSE", "NOTICE.md", "package.json", "package-lock.json", "manifest.json"];
  await Promise.all(inputs.map(file => cp(path.join(repository, file), path.join(root, file), { recursive: true })));
  await run();

  // These adapters resolve from the SillyTavern installation at plugin startup.
  const hostImports = new Set(["../../../../src/prompt-converters.js", "../../../../src/endpoints/secrets.js", "../../../../src/constants.js"]);
  const entries = {
    server: [`${integration}/server-entry.mjs`, `${integration}/server.mjs`, "src/gateway.mjs", "src/anti-truncation.mjs"],
    extension: [`${integration}/index.js`],
  };
  // Match static imports and re-exports, plus dynamic imports of string literals or new URL literals.
  const staticImports = /^\s*(?:import\s*|(?:import|export)\s+[\w$\s{},*]+\s+from\s*)(["'])([^"'\r\n]+)\1/gm;
  const dynamicImports = /\bimport\s*\(\s*(?:new\s+URL\s*\(\s*)?(["'`])([^"'`\r\n]+)\1/g;
  for (const [kind, entryFiles] of Object.entries(entries)) {
    const directory = path.join(root, "dist/sillytavern", kind, packageName);
    const packaged = new Set(await filesIn(directory));
    const modules = new Set(entryFiles);
    for (const file of modules) {
      assert.ok(packaged.has(file), `${kind} package is missing entry ${file}`);
      const source = await readFile(path.join(root, file), "utf8");
      for (const [, , specifier] of [...source.matchAll(staticImports), ...source.matchAll(dynamicImports)]) {
        if (!/^\.\.?\//.test(specifier)) continue;
        if (kind === "server" && file === `${integration}/server.mjs` && hostImports.has(specifier)) continue;
        const target = fileURLToPath(new URL(specifier, pathToFileURL(path.join(directory, file))));
        const relative = path.relative(directory, target).split(path.sep).join("/");
        assert.ok(packaged.has(relative), `${kind} package is missing ${relative} (imported by ${file})`);
        if (/\.[cm]?js$/.test(relative)) modules.add(relative);
      }
    }
  }
});

test("SillyTavern packaging refuses an output link before touching its target", async t => {
  const { root, temporary, run } = await fixture(t);
  const outside = path.join(temporary, "outside");
  await mkdir(outside);
  await writeFile(path.join(outside, "keep.txt"), "protected");
  await mkdir(path.join(root, "dist"));
  try { await symlink(outside, path.join(root, "dist/sillytavern"), process.platform === "win32" ? "junction" : "dir"); }
  catch (error) { if (error.code === "EPERM") return t.skip("Creating directory links is not permitted"); throw error; }
  await assert.rejects(run(), /Package output directory must not be a link/);
  assert.equal(await readFile(path.join(outside, "keep.txt"), "utf8"), "protected");
});
