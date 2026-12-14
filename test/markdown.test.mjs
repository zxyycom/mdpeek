import assert from "node:assert/strict";
import test from "node:test";
import { parseMarkdown, snippet } from "../dist/markdown.js";

function snippets(source) {
  return parseMarkdown(source).lines.map(row => [row.number, snippet(row, () => "link")]);
}

test("同行窗口重叠只显示一次，间隔 30 字相接，31 和 100 字只在跳字处省略", () => {
  const left = "0123456789";
  const right = "abcdefghijklmnopqrst";
  const rows = snippets([
    "[甲](a.md)或[乙](b.md)",
    `[甲](a.md)${left}${right}[乙](b.md)`,
    `[甲](a.md)${left}删${right}[乙](b.md)`,
    `[甲](a.md)${left}${"略".repeat(70)}${right}[乙](b.md)`,
  ].join("\n"));
  assert.deepEqual(rows, [
    [1, "[甲](link)或[乙](link)"],
    [2, `[甲](link)${left}${right}[乙](link)`],
    [3, `[甲](link)${left}…${right}[乙](link)`],
    [4, `[甲](link)${left}…${right}[乙](link)`],
  ]);
});

test("只计前 20 后 10 个可见字符，长显示名完整，地址和强调标记不占窗口", () => {
  const label = "这是一段超过二十个可见字符且需要完整保留的链接文字";
  const before = "𠮷abcdefghijklmnopqrs";
  const after = "123456789𠮷";
  const source = `删**${before}**[${label}](a/long/destination.md)**${after}**删`;
  const [[, text]] = snippets(source);
  assert.equal(text.replaceAll("**", ""), `${before}[${label}](link)${after}`);
});

test("行内代码和围栏代码里的示例不产生引用，正文中的链接仍按原行定位", () => {
  const source = "`[示例](a.md)`\n\n```\n[样本](b.md)\n```\n\n[正文](c.md)";
  assert.deepEqual(snippets(source), [[7, "[正文](link)"]]);
});

test("GFM 表格分隔符不占窗口，保留否定条件和第 20 个字符", () => {
  const rows = snippets([
    "|条件|操作|",
    "|---|---|",
    "|不允许对生产环境直接执行以下操作步骤|[继续](../C.md)|",
    "|默认不允许对生产环境直接执行以下操作步骤|[核对](../C.md)|",
  ].join("\n"));
  assert.match(rows[0][1], /不允许对生产环境直接执行以下操作步骤.*\[继续\]\(link\)/);
  assert.match(rows[1][1], /默认不允许对生产环境直接执行以下操作步骤.*\[核对\]\(link\)/);
});

test("跨行行内代码的条件只跟随本行引用，不混入另一行也不丢失", () => {
  assert.deepEqual(snippets("[甲](../C.md)`仅测试\n仅生产`[乙](../C.md)"), [
    [1, "[甲](link)仅测试"],
    [2, "仅生产[乙](link)"],
  ]);
});
