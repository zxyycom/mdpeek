import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pkg from "./package.json" with { type: "json" };

if (process.argv.length !== 3 || !process.argv[2] || !process.env.npm_execpath) {
  throw new Error("用法：npm run pack:jr -- <新输出目录>");
}
const out = resolve(process.argv[2]);
if (existsSync(out)) throw new Error(`输出目录已存在：${out}`);
using lab = mkdtempDisposableSync(join(tmpdir(), "mdpeek-release-"));
const dir = join(lab.path, "package");
const stage = join(lab.path, "release");
mkdirSync(stage);
const env = { ...process.env, JR_HOME: join(lab.path, "home"), pnpm_config_offline: "true" };
function jr(...args) {
  // Windows 的 .cmd 需要命令解释器。只传下方固定参数，不让它解析用户路径。
  const options = { cwd: dir, env, encoding: "utf8", windowsHide: true };
  const stdout = process.platform === "win32"
    ? execFileSync(process.env.ComSpec || "cmd.exe", ["/d", "/c", "global-jr", ...args], options)
    : execFileSync("global-jr", args, options);
  return JSON.parse(stdout);
}

// JR pack 使用 pnpm，不能在 npm 锁所在目录运行。只复用 npm 实际选入的文件。
execFileSync(process.execPath, [process.env.npm_execpath, "pack", "--offline", "--pack-destination", stage], { env, stdio: "inherit" });
const archive = join(stage, `${pkg.name}-${pkg.version}.tgz`);
execFileSync("tar", ["-xzf", archive], { cwd: lab.path });
const plugin = jr("pack", "../release/mdpeek.tgz");
jr("build", "../release/build");
const release = jr("publish", "../release/build", "../release/mdpeek");
for (const result of [plugin, release]) {
  assert.equal(result.name, pkg.name);
  assert.equal(result.version, pkg.version);
}

const record = JSON.parse(readFileSync(join(stage, "build/build.json"), "utf8"));
assert.deepEqual(Object.keys(record.exports.actions).sort(), ["probe", "read"]);
for (const [file, entry] of [["mdpeek.mjs", pkg.bin.mdpeek], ["actions.mjs", "dist/actions.mjs"]]) {
  const original = readFileSync(join(dir, entry), "utf8");
  const license = original.match(/\/\*! Third-party licenses\n[\s\S]+?\*\//)?.[0];
  assert(license && license.includes("mdast-util-from-markdown"), entry);
  const artifact = readFileSync(join(stage, "mdpeek", pkg.version, file));
  assert(artifact.includes(license), file + " 丢失第三方许可");
  const hash = createHash("sha256").update(artifact).digest("hex");
  assert.equal(hash, record.files[file].sha256);
  console.log(file, hash);
}
// 以实际创建为准，打包期间出现的同名目录也不接管。
mkdirSync(out);
cpSync(stage, out, { recursive: true, force: false, errorOnExist: true });
console.log(join(out, "mdpeek/jr.yaml"), join(out, "mdpeek.tgz"));
