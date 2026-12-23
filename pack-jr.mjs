import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pkg from "./package.json" with { type: "json" };

if (process.argv.length !== 4 || !process.env.npm_execpath) {
  throw new Error("用法：npm run pack:jr -- <JR 的 src/cli.ts> <新输出目录>");
}
const cli = resolve(process.argv[2]);
const out = resolve(process.argv[3]);
mkdirSync(out);
using lab = mkdtempDisposableSync(join(tmpdir(), "mdpeek-release-"));
const dir = join(lab.path, "package");
const env = { ...process.env, JR_INVOKED_AS: "global-jr", JR_HOME: join(lab.path, "home"), pnpm_config_offline: "true" };
function jr(...args) {
  return JSON.parse(execFileSync(process.execPath, [cli, ...args], { cwd: dir, env, encoding: "utf8" }));
}

// JR pack 使用 pnpm，不能在 npm 锁所在目录运行。只复用 npm 实际选入的文件。
execFileSync(process.execPath, [process.env.npm_execpath, "pack", "--offline", "--pack-destination", out], { stdio: "inherit" });
const archive = join(out, `${pkg.name}-${pkg.version}.tgz`);
execFileSync("tar", ["-xzf", archive], { cwd: lab.path });
const plugin = jr("pack", join(out, "mdpeek.tgz"));
const build = join(out, "build");
jr("build", build);
const feed = join(out, "mdpeek");
const release = jr("publish", build, feed);
for (const result of [plugin, release]) {
  assert.equal(result.name, pkg.name);
  assert.equal(result.version, pkg.version);
}

const record = JSON.parse(readFileSync(join(build, "build.json"), "utf8"));
assert.deepEqual(Object.keys(record.exports.actions).sort(), ["probe", "read"]);
for (const [file, entry] of [["mdpeek.mjs", pkg.bin.mdpeek], ["actions.mjs", "dist/actions.mjs"]]) {
  const original = readFileSync(join(dir, entry), "utf8");
  const license = original.match(/\/\*! Third-party licenses\n[\s\S]+?\*\//)?.[0];
  assert(license && license.includes("mdast-util-from-markdown"), entry);
  const artifact = readFileSync(join(feed, pkg.version, file));
  assert(artifact.includes(license), file + " 丢失第三方许可");
  const hash = createHash("sha256").update(artifact).digest("hex");
  assert.equal(hash, record.files[file].sha256);
  console.log(file, hash);
}
console.log(release.manifest, plugin.file);
