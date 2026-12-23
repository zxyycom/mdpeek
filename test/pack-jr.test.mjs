import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { project } from "./project.mjs";

const root = join(import.meta.dirname, "..");

test("CLI 和动作各自包含实际使用的 Markdown 解析器许可全文", () => {
  const license = readFileSync(join(root, "node_modules/mdast-util-from-markdown/license"), "utf8").trim();
  for (const entry of ["dist/mdpeek.min.mjs", "dist/actions.mjs"]) {
    assert(readFileSync(join(root, entry), "utf8").includes(license), entry);
  }
});

test("pack:jr 拒绝错误参数、已有目录、缺少上级目录和跳过构建，失败不写出制品", t => {
  const cwd = project(t, { "existing/keep": "原样" });
  // 即使前置检查失效，子进程也无法调用真正的 npm 或 JR。
  const env = {
    SystemRoot: process.env.SystemRoot, TEMP: cwd, TMP: cwd, TMPDIR: cwd,
    npm_execpath: join(cwd, "missing-npm.cjs"),
  };
  for (const [args, reason, ignoreScripts] of [
    [["extra", "out"], /用法/],
    [["existing"], /输出目录已存在/],
    [["missing/out"], /上级目录/],
    [["out"], /ignore-scripts/, "true"],
    [["out"], /npm pack.*失败/],
  ]) {
    const result = spawnSync(process.execPath, [join(root, "pack-jr.mjs"), ...args], {
      cwd, encoding: "utf8", windowsHide: true, timeout: 10_000,
      env: { ...env, npm_config_ignore_scripts: ignoreScripts },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, reason);
    assert.deepEqual(readdirSync(cwd), ["existing"]);
    assert.deepEqual(readdirSync(join(cwd, "existing")), ["keep"]);
    assert.equal(readFileSync(join(cwd, "existing/keep"), "utf8"), "原样");
  }
});
