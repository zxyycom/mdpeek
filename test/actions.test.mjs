import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { read, probe } from "../dist/actions.mjs";
import { project } from "./project.mjs";

const ctx = { get: async value => value, signal: new AbortController().signal };

test("动作按调用目录批读，探测计入行号和诊断，预算回退不丢正文", async t => {
  const previous = process.cwd();
  t.after(() => process.chdir(previous));
  const root = project(t, { "a.md": "[缺](missing.md)", "b.md": "# B" });
  process.chdir(root);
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
  assert.match(visible.text, /\[入口 a.md\][\s\S]*missing\.md.*不存在/);
  assert.equal(visible.diagnostics, "");

  const long = "一行\n".repeat(501);
  writeFileSync(join(root, "b.md"), long);
  const changed = await read({ source: { file: "b.md" } }, ctx);
  assert.equal(changed.text, long);
  assert.match(changed.diagnostics, /正文超出默认预算/);
  await assert.rejects(read({ source: { file: "b.md", budget: "lines=500" } }, ctx), /正文超出预算/);
  await assert.rejects(probe({ source: { file: "../b.md", depth: 0 } }, ctx), /越出读取根/);
});

test("按 source 槽位实际取值校验深度、预算和显示选项", async () => {
  for (const [action, options, reason] of [
    [probe, {}, /depth/], [probe, { depth: 1, budget: "lines=2" }, /budget/],
    [read, { depth: 0, budget: "depth=1" }, /budget/], [read, { budget: "lines=-1" }, /budget/],
    [read, { depth: 1.5 }, /depth/], [read, { showRootLinks: 1 }, /布尔/],
    [read, { files: ["b.md"] }, /互斥/],
  ]) {
    const upstream = { ...ctx, get: async () => ({ file: "a.md", ...options }) };
    await assert.rejects(action({ source: {} }, upstream), reason);
  }
});
