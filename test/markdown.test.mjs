import assert from "node:assert/strict";
import test from "node:test";
import { parseMarkdown } from "../dist/markdown.js";

function references(source) {
  return parseMarkdown(source).links.map(({ number, label, href }) => [number, label, href]);
}

test("表格同行逐处保留可见名称，引用式链接采用首个定义", () => {
  const source = [
    "|条件|操作|",
    "|---|---|",
    "|仅测试|[**安装** `CLI`][guide]或[核对](../C.md#结果)|",
    "",
    "[guide]: ../B.md",
    "[guide]: ignored.md",
  ].join("\n");
  assert.deepEqual(references(source), [
    [3, "安装 CLI", "../B.md"],
    [3, "核对", "../C.md#结果"],
  ]);
});

test("行内代码和围栏代码里的示例不产生引用，正文中的链接仍按原行定位", () => {
  const source = "`[示例](a.md)`\n\n```\n[样本](b.md)\n```\n\n[正文](c.md)";
  assert.deepEqual(references(source), [[7, "正文", "c.md"]]);
});

test("跨行显示名折为一行，按链接起始行定位，保留原编码锚点", () => {
  assert.deepEqual(references("[安装\n步骤](C.md#%E5%AE%89)`仅测试\n仅生产`[乙](D.md)"), [
    [1, "安装 步骤", "C.md#%E5%AE%89"],
    [3, "乙", "D.md"],
  ]);
});
