import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { project } from "./project.mjs";

const app = fileURLToPath(new URL("../", import.meta.url));
const guard = new URL("./guard-io.mjs", import.meta.url).href;
const permission = process.allowedNodeEnvironmentFlags.has("--permission")
  ? "--permission" : "--experimental-permission";

function run(root, args = [], expectedStatus = 0) {
  const result = spawnSync(process.execPath, [
    permission, `--allow-fs-read=${app}`, `--allow-fs-read=${dirname(root)}`,
    "--import", guard, join(app, "dist", "cli.js"), "A.md", ...args,
  ], {
    cwd: root, encoding: "utf8", windowsHide: true, timeout: 10_000,
    env: { SystemRoot: process.env.SystemRoot, NO_COLOR: "1" },
  });
  assert.ifError(result.error);
  assert.equal(result.status, expectedStatus, result.stderr || result.signal);
  return result;
}

test("--links 0 优先于 --show-root-links，保留空行和缩进且不探查目标", t => {
  const root = project(t, {
    "A.md": "# 入口\n\n  保留缩进\n[索引](unread.md)\n",
    "unread.md": "[下一步](A.md)",
  });
  const { stdout, stderr } = run(root, ["--links", "0", "--show-root-links"]);
  assert.equal(stdout, "L1  # 入口\nL2  \nL3    保留缩进\nL4  [索引](unread.md)\n");
  assert.doesNotMatch(stderr, /unread\.md/);
});

test("默认和显式一层都继续正常分支，入口断链随 --show-root-links 从 stderr 移到地址表", t => {
  const root = project(t, {
    "A.md": "[索引](B.md)\n[缺](lost.md)",
    "B.md": "[安装](leaf.md)",
    "leaf.md": "[更深](A.md)",
  });
  const body = ["L1  [索引](B.md)", "L2  [缺](lost.md)"];
  const hidden = run(root);
  assert.deepEqual(hidden.stdout.split(/\r?\n/).filter(Boolean), [
    ...body, "A.md:L1 → B.md", "L1  [安装](link1)", "link1 → leaf.md",
  ]);
  assert.match(hidden.stderr, /A\.md:L2.*lost\.md.*不存在/);

  const shown = run(root, ["--links", "1", "--show-root-links"]);
  assert.deepEqual(shown.stdout.split(/\r?\n/).filter(Boolean), [
    ...body, "A.md", "L1  [索引](link1)", "L2  [缺](link2)",
    "A.md:L1 → B.md", "L1  [安装](link3)",
    "link1 → B.md", "link2 → lost.md (文件不存在)", "link3 → leaf.md",
  ]);
  assert.doesNotMatch(shown.stderr, /lost\.md/);
});

test("--links 2 不读取外部、网络、根外、符号链接越界及非 Markdown 目标，仍展示本地第二层", t => {
  const root = project(t, {
    "A.md": "[入口](B.md)",
    "B.md": [
      "[外部](https://mdpeek.invalid/web.md)", "[网络](//mdpeek.invalid/share/net.md)",
      "[根外](../outside.md)", "[跳转](alias/private.md)", "[文本](other.txt)",
      "[本地](C.md)",
    ].join("\n"),
    "../outside.md": "[不应出现](bad.md)",
    "../sibling/private.md": "[不应出现](bad.md)",
    "other.txt": "[不应出现](bad.md)",
    "C.md": "[下一步](A.md)",
  });
  symlinkSync(join(dirname(root), "sibling"), join(root, "alias"),
    process.platform === "win32" ? "junction" : "dir");
  const { stdout, stderr } = run(root, ["--links", "2"]);
  assert.match(stdout, /^link\d+ → .*web\.md.*外部/m);
  assert.match(stdout, /^link\d+ → .*net\.md.*网络/m);
  assert.match(stdout, /^link\d+ → .*outside\.md.*越出/m);
  assert.match(stdout, /^link\d+ → .*private\.md.*越出/m);
  assert.match(stdout, /^link\d+ → other\.txt.*Markdown/m);
  assert.doesNotMatch(stdout, /不应出现/);
  assert.doesNotMatch(stderr, /web\.md|net\.md|outside\.md|private\.md|other\.txt/);
  assert.match(stdout, /B\.md:L6 → C\.md\nL1 +\[下一步\]\(link\d+\)/);
});

test("非法深度以 2 退出，只在 stderr 说明参数要求", t => {
  const { stdout, stderr } = run(project(t, { "A.md": "可读" }), ["--links", "1.5"], 2);
  assert.equal(stdout, "");
  assert.match(stderr, /--links.*非负整数/);
});

test("入口缺失以 1 退出，只在 stderr 标明入口和原因", t => {
  const { stdout, stderr } = run(project(t, {}), [], 1);
  assert.equal(stdout, "");
  assert.match(stderr, /A\.md.*不存在/);
});
