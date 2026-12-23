import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import pkg from "./package.json" with { type: "json" };

function destination(args) {
  if (args.length !== 1 || !args[0] || !process.env.npm_execpath) {
    throw new Error("用法：npm run pack:jr -- <新输出目录>");
  }
  const out = resolve(args[0]);
  if (lstatSync(out, { throwIfNoEntry: false })) throw new Error(`输出目录已存在：${out}`);
  if (!statSync(dirname(out), { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`请先创建输出目录的上级目录：${dirname(out)}`);
  }
  if (process.env.npm_config_ignore_scripts === "true") {
    throw new Error("请关闭 npm 的 ignore-scripts，打包需要 prepack 重新构建两个入口");
  }
  return out;
}

function run(step, command, args, options) {
  try {
    return execFileSync(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "inherit"], ...options });
  } catch (error) {
    const reason = error.code === "ENOENT" ? "找不到命令，请检查 PATH" : error.code ?? error.signal ?? error.status;
    throw new Error(`${step} 执行失败（${reason}）`);
  }
}

function pack(lab, stage) {
  const dir = join(lab, "package");
  const env = { ...process.env, JR_HOME: join(lab, "home"), pnpm_config_offline: "true" };
  function jr(...args) {
    // Windows 的 .cmd 只接收固定命令和相对路径，用户指定的路径由 Node 处理。
    const step = `global-jr ${args[0]}`;
    const options = { cwd: dir, env, encoding: "utf8" };
    const stdout = process.platform === "win32"
      ? run(step, process.env.ComSpec || "cmd.exe", ["/d", "/c", "global-jr", ...args], options)
      : run(step, "global-jr", args, options);
    try {
      return JSON.parse(stdout);
    } catch {
      throw new Error(`${step} 未返回有效 JSON`);
    }
  }

  // JR pack 使用 pnpm，不能在 npm 锁所在目录运行。只复用 npm 实际选入的文件。
  const args = [process.env.npm_execpath, "pack", "--offline", "--pack-destination", stage];
  run("npm pack", process.execPath, args, { env, stdio: "inherit" });
  run("tar 解开 npm 包", "tar", ["-xzf", join(stage, `${pkg.name}-${pkg.version}.tgz`)], { cwd: lab });
  const plugin = jr("pack", "../release/mdpeek.tgz");
  jr("build", "../release/build");
  const release = jr("publish", "../release/build", "../release/mdpeek");
  for (const [step, result] of [["pack", plugin], ["publish", release]]) {
    if (result?.name !== pkg.name || result.version !== pkg.version) {
      throw new Error(`global-jr ${step} 的项目名或版本与 package.json 不符`);
    }
  }
  verify(dir, stage);
}

function verify(dir, stage) {
  const record = JSON.parse(readFileSync(join(stage, "build/build.json"), "utf8"));
  const { cli, actions } = record.exports ?? {};
  assert.equal(cli?.mdpeek?.module, "mdpeek.mjs", "build.json 缺少 mdpeek 命令入口");
  assert.deepEqual(Object.keys(actions ?? {}).sort(), ["probe", "read"], "build.json 动作声明不符");
  for (const [name, action] of Object.entries(actions)) {
    assert.equal(action?.module, `actions.mjs#${name}`, `${name} 动作入口不符`);
    assert.equal(action.readOnly, true, `${name} 必须只读`);
    assert.deepEqual(action.slots, ["/source"], `${name} 缺少 source 槽位`);
  }

  // 插件包沿用 npm 文件，目录发行版则由 JR 重新构建。
  for (const path of ["jr.yaml", join(pkg.version, "jr.yaml")]) {
    assert(statSync(join(stage, "mdpeek", path), { throwIfNoEntry: false })?.isFile(), `缺少发行清单：${path}`);
  }
  const entries = [["mdpeek.mjs", pkg.bin.mdpeek], ["actions.mjs", "dist/actions.mjs"]];
  for (const entry of ["jr.yaml", ...entries.map(([, path]) => path)]) {
    const packed = run(`tar 读取插件包 ${entry}`, "tar", ["-xOzf", join(stage, "mdpeek.tgz"), `package/${entry}`]);
    assert(packed.equals(readFileSync(join(dir, entry))), `插件包中的 ${entry} 与 npm 包不一致`);
  }
  for (const [file, entry] of entries) {
    const original = readFileSync(join(dir, entry), "utf8");
    const license = original.match(/\/\*! Third-party licenses\n[\s\S]+?\*\//)?.[0];
    assert(license, `${entry} 缺少第三方许可`);
    const artifact = readFileSync(join(stage, "mdpeek", pkg.version, file));
    assert(artifact.includes(license), `${file} 丢失第三方许可`);
    const hash = createHash("sha256").update(artifact).digest("hex");
    assert.equal(hash, record.files?.[file]?.sha256, `${file} 摘要与 build.json 不符`);
    console.log(file, hash);
  }
}

function main() {
  const out = destination(process.argv.slice(2));
  const lab = mkdtempSync(join(tmpdir(), "mdpeek-release-"));
  try {
    const stage = join(lab, "release");
    mkdirSync(stage);
    pack(lab, stage);
    // 打包期间新出现的同名目录也不接管。
    mkdirSync(out);
    cpSync(stage, out, { recursive: true, force: false, errorOnExist: true });
    console.log(join(out, "mdpeek/jr.yaml"), join(out, "mdpeek.tgz"));
  } finally {
    rmSync(lab, { recursive: true, force: true, maxRetries: 3 });
  }
}

try {
  main();
} catch (error) {
  console.error(`pack:jr: ${error.message}`);
  process.exitCode = 1;
}
