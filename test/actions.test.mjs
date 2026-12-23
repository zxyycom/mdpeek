import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import test from "node:test";
import { read, probe } from "../dist/actions.mjs";
import { project } from "./project.mjs";

const ctx = { get: async value => value, signal: new AbortController().signal };

function inProject(t, files) {
  const previous = process.cwd();
  t.after(() => process.chdir(previous));
  process.chdir(project(t, files));
}

test("动作批读按真实路径去重，探测计入行号和诊断，预算回退不丢正文", async t => {
  inProject(t, { "a.md": "[缺](missing.md)", "b.md": "# B" });
  const source = { files: ["a.md", "b.md", "./a.md"], lineNumbers: true };
  const body = "[正文 a.md]\nL1  [缺](missing.md)\n\n[正文 b.md]\nL1  # B\n";
  const direct = await read({ source: { ...source, depth: 1 } }, ctx);
  assert.equal(direct.text, body);
  assert.match(direct.diagnostics, /a\.md:L1.*missing\.md.*不存在\n$/);
  const layers = await probe({ source: { ...source, depth: 1 } }, ctx);
  assert.deepEqual(layers.map(row => row.bytes), [Buffer.byteLength(body), Buffer.byteLength(body + direct.diagnostics)]);
  const limited = await read({ source: { ...source, budget: "lines=5" } }, ctx);
  assert.equal(limited.text, body);
  assert.match(limited.diagnostics, /返回第 0 层/);
  const visible = await read({ source: { ...source, showRootLinks: true } }, ctx);
  assert.match(visible.text, /\[入口 a\.md\][\s\S]*missing\.md.*不存在/);
  assert.equal(visible.diagnostics, "");
});

test("新请求读取修订后的正文，默认超限保留正文，显式超限拒绝", async t => {
  inProject(t, { "b.md": "原文" });
  const source = { file: "b.md" };
  assert.equal((await read({ source }, ctx)).text, "原文\n");
  const long = "一行\n".repeat(501);
  writeFileSync("b.md", long);
  const changed = await read({ source }, ctx);
  assert.equal(changed.text, long);
  assert.match(changed.diagnostics, /正文超出默认预算/);
  await assert.rejects(read({ source: { ...source, budget: "lines=500" } }, ctx), /正文超出预算/);
});

test("入口缺失或部分越界都令动作失败，不能把可读部分当成成功结果", async t => {
  inProject(t, { "a.md": "可读" });
  await assert.rejects(probe({ source: { file: "missing.md", depth: 0 } }, ctx), /missing\.md.*不存在/);
  const source = { files: ["a.md", "../b.md"], depth: 0 };
  for (const action of [read, probe]) {
    await assert.rejects(action({ source }, ctx), /入口 \.\.\/b\.md.*越出读取根/);
  }
});

test("按 source 槽位实际取值校验路径、深度、预算和显示选项", async () => {
  await assert.rejects(read({}, ctx), /缺少 source/);
  const file = "a.md";
  for (const [action, source, reason] of [
    [read, null, /source.*对象/],
    [read, { file, files: ["b.md"] }, /互斥/],
    [read, { files: [] }, /非空/],
    [read, { files: [file, ""] }, /非空/],
    [read, { files: Array(1) }, /非空/],
    [probe, { file }, /depth/],
    [probe, { file, depth: 1, budget: "lines=2" }, /budget/],
    [read, { file, depth: 0, budget: "depth=1" }, /budget/],
    [read, { file, budget: "lines=-1" }, /budget/],
    [read, { file, budget: 100 }, /budget/],
    [read, { file, depth: 1.5 }, /depth/],
    [read, { file, showRootLinks: 1 }, /布尔/],
    [read, { file, lineNumbers: null }, /布尔/],
  ]) {
    const upstream = { ...ctx, get: async () => source };
    await assert.rejects(action({ source: {} }, upstream), reason);
  }
});
