import assert from "node:assert/strict";
import test from "node:test";
import { readEntry } from "../dist/files.js";
import { preview } from "../dist/preview.js";
import { project } from "./project.mjs";

function previewGroups(t, files, depth = 1) {
  const document = readEntry(project(t, files), "A.md");
  const { groups, warnings } = preview({ ...document, depth, showRoot: false });
  assert.deepEqual(warnings, []);
  return groups;
}

test("入口无引用或中间页没有下一跳时不留空组和地址表", t => {
  assert.deepEqual(previewGroups(t, { "A.md": "只有正文。" }), []);
  assert.deepEqual(previewGroups(t, { "A.md": "[索引](B.md)", "B.md": "结束。" }), []);
});

test("两层预读串起完整来源行，按各自目录解析相对路径，止于第二层", t => {
  const groups = previewGroups(t, {
    "A.md": "\n".repeat(7) + "请看[索引](B.md)。",
    "B.md": "不展示这一行\n部署见[安装](guide/C.md)。",
    "guide/C.md": "确认[结果](../D.md)。",
    "D.md": "[更深](A.md)",
  }, 2);
  assert.deepEqual(groups, [
    "A.md:L8 → B.md\nL2  部署见[安装](link1)。",
    "A.md:L8 → B.md:L2 → guide/C.md\nL1  确认[结果](link2)。",
    "link1 → guide/C.md\nlink2 → D.md",
  ]);
});

test("同址异名保留每处语境且都回指首项，不合并其他路径或锚点", t => {
  const groups = previewGroups(t, {
    "A.md": "[导航](B.md)",
    "B.md": "[初装](C.md#one)或[升级](C.md#two)\n[重装](./C.md#one)和[换机](C.md#one)\n[另册](D.md#one)",
    "C.md": "# one\n\n# two",
    "D.md": "# one",
  });
  assert.deepEqual(groups[0].split("\n"), [
    "A.md:L1 → B.md", "L1  [初装](link1)或[升级](link2)",
    "L2  [重装](link3)和[换机](link4)", "L3  [另册](link5)",
  ]);
  assert.deepEqual(groups[1].split("\n"), [
    "link1 → C.md#one (L1)", "link2 → C.md#two (L3)",
    "link3 = link1", "link4 = link1", "link5 → D.md#one (L1)",
  ]);
});

test("重名标题分别展开到同级或上级，包含子节，页内跳转不扩大范围", t => {
  const groups = previewGroups(t, {
    "A.md": "[索引](B.md)",
    "B.md": "[初装](C.md#install)\n[再装](C.md#install-1)",
    "C.md": [
      "# 手册", "[前言干扰](D.md)",
      "## install", "[首次](D.md)", "### check", "[核对](D.md)",
      "## skip", "[同级干扰](D.md)",
      "## install", "[再次](D.md)", "[页内](#outside)",
      "# outside", "[上级干扰](D.md)",
    ].join("\n"),
    "D.md": "完成",
  }, 3);
  assert.equal(groups[1], "A.md:L1 → B.md:L1 → C.md#install\nL4  [首次](link3)\nL6  [核对](link4)");
  assert.equal(groups[2], "A.md:L1 → B.md:L2 → C.md#install-1\nL10  [再次](link5)\nL11  [页内](link6)");
  assert.match(groups.at(-1), /link1 → C\.md#install \(L3\)\nlink2 → C\.md#install-1 \(L9\)/);
  assert.doesNotMatch(groups.join("\n"), /干扰/);
});

test("失锚不退回全文，断链仅首项提示，后续有效分支和回环只展示一次", t => {
  const groups = previewGroups(t, {
    "A.md": "[入口](B.md)",
    "B.md": "[失锚](closed.md#absent)\n[断链](lost.md)[重试](./lost.md)\n[继续](C.md)",
    "closed.md": "# other\n[禁止全文展开](C.md)",
    "C.md": "[返回](B.md)",
  }, 3);
  assert.deepEqual(groups.slice(0, -1), [
    "A.md:L1 → B.md\nL1  [失锚](link1)\nL2  [断链](link2)[重试](link3)\nL3  [继续](link4)",
    "A.md:L1 → B.md:L3 → C.md\nL1  [返回](link5)",
  ]);
  assert.match(groups.at(-1), /^link1 → closed\.md#absent.*锚点/m);
  assert.match(groups.at(-1), /^link2 → lost\.md.*不存在.*\nlink3 = link2$/m);
});

test("缺失的 docs/C.md 和有效的 C.md 保留不同编号和根相对地址", t => {
  const groups = previewGroups(t, {
    "A.md": "[索引](docs/B.md)",
    "docs/B.md": "[缺](C.md)[实](../C.md)",
    "C.md": "完成",
  });
  assert.equal(groups[0], "A.md:L1 → docs/B.md\nL1  [缺](link1)[实](link2)");
  assert.match(groups[1], /^link1 → docs\/C\.md.*不存在.*\nlink2 → C\.md$/);
});

test("目录写法 ../D.md/ 不展开，只有 ../D.md 能展开同名普通文件", t => {
  const groups = previewGroups(t, {
    "A.md": "[索引](docs/B.md)",
    "docs/B.md": "[目录](../D.md/)\n[文件](../D.md)",
    "D.md": "[返回](A.md)",
  }, 2);
  assert.doesNotMatch(groups.join("\n"), /docs\/B\.md:L1 →/);
  assert.equal(groups[1], "A.md:L1 → docs/B.md:L2 → D.md\nL1  [返回](link3)");
  assert.match(groups.at(-1), /^link1 → D\.md\/.*目录.*\nlink2 → D\.md$/m);
});
