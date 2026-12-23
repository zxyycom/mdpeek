import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join } from "node:path";
import { build } from "esbuild";
import manifest from "./package.json" with { type: "json" };

function readLicense(root) {
  const directory = join(import.meta.dirname, root);
  const file = readdirSync(directory).find(name => /^license(?:\.md|\.txt)?$/i.test(name));
  const text = file && readFileSync(join(directory, file), "utf8").trim();
  if (!text) throw new Error(`Missing license: ${root}`);
  return text;
}

async function bundle(entry, outfile) {
  const { outputFiles, metafile } = await build({
    absWorkingDir: import.meta.dirname,
    entryPoints: [entry],
    outfile,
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

  const output = metafile.outputs[outfile];
  if (outputFiles.length !== 1 || !output) throw new Error(`Expected a single output: ${outfile}`);
  for (const { path } of output.imports) {
    if (!isBuiltin(path)) throw new Error(`Unexpected runtime dependency: ${path}`);
  }

  // Include standalone licenses only for packages in the final bundle.
  const roots = new Set();
  for (const input of Object.keys(output.inputs)) {
    const root = input.match(/^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0];
    if (root) roots.add(root);
  }
  const notices = [];
  for (const [license, packages] of Map.groupBy([...roots].sort(), readLicense)) {
    const names = packages.map((root) => root.split("node_modules/").at(-1));
    notices.push(`${names.join(", ")}\n\n${license}`);
  }
  const licenses = notices.join("\n\n").replaceAll("*/", "* /");
  const footer = Buffer.from(`/*! Third-party licenses\n\n${licenses}\n*/\n`);
  const [bundle] = outputFiles;
  mkdirSync(dirname(bundle.path), { recursive: true });
  writeFileSync(bundle.path, Buffer.concat([bundle.contents, footer]), { mode: 0o755 });
}

await bundle("src/cli.ts", manifest.bin.mdpeek);
await bundle("src/actions.ts", "dist/actions.mjs");
