import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { basename, dirname, join, relative, sep } from "node:path";
import { build } from "esbuild";
import manifest from "./package.json" with { type: "json" };

function readLicense(root) {
  const directory = join(import.meta.dirname, root);
  const file = readdirSync(directory).find(name => /^license(?:\.md|\.txt)?$/i.test(name));
  const text = file && readFileSync(join(directory, file), "utf8").trim();
  if (!text) throw new Error(`Missing license: ${root}`);
  return text;
}

function licenseFooter(inputs) {
  const roots = new Set();
  for (const input of Object.keys(inputs)) {
    const root = input.match(/^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0];
    if (root) roots.add(root);
  }
  const notices = [];
  for (const [license, packages] of Map.groupBy([...roots].sort(), readLicense)) {
    const names = packages.map(root => root.split("node_modules/").at(-1));
    notices.push(`${names.join(", ")}\n\n${license}`);
  }
  const licenses = notices.join("\n\n").replaceAll("*/", "* /");
  return Buffer.from(`/*! Third-party licenses\n\n${licenses}\n*/\n`);
}

const cli = manifest.bin.mdpeek;
const entryPoints = { [basename(cli, ".mjs")]: "src/cli.ts", actions: "src/actions.ts" };
const { outputFiles, metafile } = await build({
  absWorkingDir: import.meta.dirname,
  entryPoints,
  outdir: dirname(cli),
  outExtension: { ".js": ".mjs" },
  platform: "node",
  target: "node22",
  format: "esm",
  bundle: true,
  minify: true,
  charset: "utf8",
  legalComments: "eof",
  metafile: true,
  write: false,
});

// Validate both standalone entries and their own licenses before writing either file.
const bundles = outputFiles.map(file => {
  const name = relative(import.meta.dirname, file.path).split(sep).join("/");
  const output = metafile.outputs[name];
  if (!output?.entryPoint) throw new Error(`Unexpected build output: ${name}`);
  for (const { path } of output.imports) {
    if (!isBuiltin(path)) throw new Error(`${name}: unexpected runtime dependency: ${path}`);
  }
  return { path: file.path, contents: Buffer.concat([file.contents, licenseFooter(output.inputs)]) };
});
mkdirSync(join(import.meta.dirname, dirname(cli)), { recursive: true });
for (const { path, contents } of bundles) {
  writeFileSync(path, contents, { mode: 0o755 });
}
