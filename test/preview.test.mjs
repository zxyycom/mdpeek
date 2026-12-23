import assert from "node:assert/strict";
import test from "node:test";
import { readEntries } from "../src/files.ts";
import { previewLayers } from "../src/preview.ts";
import { project } from "./project.mjs";

function previewGroups(t, files, depth = 1, showRoot = false) {
  const batch = readEntries(project(t, files), ["A.md"]);
  assert.deepEqual(batch.failures, []);
  const [{ groups, warnings }] = previewLayers({ ...batch, depth, showRoot }, "final");
  assert.deepEqual(warnings, []);
  return groups;
}

test("入口无引用或中间页没有下一跳时不留空组", t => {
  assert.deepEqual(previewGroups(t, { "A.md": "只有正文。" }), []);
  assert.deepEqual(previewGroups(t, { "A.md": "[索引](B.md)", "B.md": "结束。" }), []);
});

test("只有可见入口参与编号，根组不占用外层组号", t => {
  const files = {
    "A.md": "[导航](B.md)[直达](C.md)",
    "B.md": "[转到](C.md)",
    "C.md": "[返回](A.md)",
  };
  assert.deepEqual(previewGroups(t, files, 2), ["[1 1 → B.md]\n1 转到\tC.md", "[2 1 → C.md]\n1 返回\tA.md"]);
  assert.deepEqual(previewGroups(t, files, 2, true), [
    "[入口 A.md]\n1 导航\tB.md\n1 @1 直达\tC.md",
    "[1 1 → B.md]\n1 @1 转到",
    "[2 1 → C.md]\n1 返回\tA.md",
  ]);
});

test("两层使用父组和来源行，跳过空页，按各自目录解析路径并止于第二层", t => {
  const groups = previewGroups(t, {
    "A.md": "[空](empty.md)" + "\n".repeat(7) + "请看[索引](B.md)。",
    "empty.md": "无后续链接",
    "B.md": "不展示这一行\n部署见[安装](guide/C.md#安装)。",
    "guide/C.md": "# 安装\n确认[结果](../D.md)。",
    "D.md": "[更深](A.md)",
  }, 2);
  assert.deepEqual(groups, [
    "[1 8 → B.md]\n2 安装\tguide/C.md#安装",
    "[2 1:2 → guide/C.md#安装]\n2 结果\tD.md",
  ]);
});

test("只给重复目标按首现顺序编号，同行逐条输出，只有与首名相同时才省名", t => {
  const groups = previewGroups(t, {
    "A.md": "[导航](B.md)",
    "B.md": [
      "[另册](D.md#one)和[初装](C.md#one)或[升级](C.md#two)",
      "[升级](./C.md#two)[重装](./C.md#one)",
      "[重装](C.md#one)[初装](C.md#one)",
    ].join("\n"),
    "C.md": "# one\n\n# two",
    "D.md": "# one",
  });
  assert.deepEqual(groups, [[
    "[1 → B.md]",
    "1 另册\tD.md#one",
    "1 @1 初装\tC.md#one",
    "1 @2 升级\tC.md#two",
    "2 @2", "2 @1 重装", "3 @1 重装", "3 @1",
  ].join("\n")]);
});

test("各组按最近小标题共享语境，H1 清空语境，重叠章节不重复或占用组号", t => {
  const groups = previewGroups(t, {
    "A.md": "[全文](B.md)[局部](B.md#setup)[同级](C.md)",
    "B.md": "## **Set**`up`\n[一](D.md)\n[二](D.md)\n# 新篇\n[三](D.md)",
    "C.md": "[进入](E.md)",
    "D.md": "无引用",
    "E.md": "[一](D.md)",
  }, 2);
  assert.deepEqual(groups, [
    "[1 1 → B.md]\n# Setup\n2 @1 一\tD.md\n3 @1 二\n5 @1 三",
    "[2 1 → C.md]\n1 进入\tE.md",
    "[3 2:1 → E.md]\n1 @1",
  ]);
});

test("空显示名和形似编号或含制表符的名称不会被读作别名或额外字段", t => {
  const groups = previewGroups(t, {
    "A.md": "[导航](B.md)",
    "B.md": "[@1 指南](C.md)[](D.md)[甲&#9;乙](E.md)",
    "C.md": "", "D.md": "", "E.md": "",
  });
  assert.deepEqual(groups, [
    "[1 → B.md]\n1 \"@1 指南\"\tC.md\n1 \"\"\tD.md\n1 \"甲\\t乙\"\tE.md",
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
  assert.deepEqual(groups, [
    "[1 1 → B.md]\n1 初装\tC.md#install\n2 再装\tC.md#install-1",
    "[2 1:1 → C.md#install]\n# install\n4 @1 首次\tD.md\n# check\n6 @1 核对",
    "[3 1:2 → C.md#install-1]\n# install\n10 @1 再次\n11 页内\tC.md#outside",
  ]);
});

test("失锚不退回全文，断链仅首项提示，后续有效分支和回环只展示一次", t => {
  const groups = previewGroups(t, {
    "A.md": "[入口](B.md)",
    "B.md": "[失锚](closed.md#absent)\n[断链](lost.md)[重试](./lost.md)\n[继续](C.md)",
    "closed.md": "# other\n[禁止全文展开](C.md)",
    "C.md": "[返回](B.md)",
  }, 3);
  assert.deepEqual(groups, [
    "[1 1 → B.md]\n1 失锚\tclosed.md#absent (未找到锚点)\n2 @1 断链\tlost.md (文件不存在)\n2 @1 重试\n3 继续\tC.md",
    "[2 1:3 → C.md]\n1 返回\tB.md",
  ]);
});

test("缺失的 docs/C.md 和有效的 C.md 分别显示根相对地址", t => {
  const groups = previewGroups(t, {
    "A.md": "[索引](docs/B.md)",
    "docs/B.md": "[缺](C.md)[实](../C.md)",
    "C.md": "完成",
  });
  assert.deepEqual(groups, ["[1 → docs/B.md]\n1 缺\tdocs/C.md (文件不存在)\n1 实\tC.md"]);
});

test("目录写法 ../D.md/ 不展开，只有 ../D.md 能展开同名普通文件", t => {
  const groups = previewGroups(t, {
    "A.md": "[索引](docs/B.md)",
    "docs/B.md": "[目录](../D.md/)\n[文件](../D.md)",
    "D.md": "[返回](A.md)",
  }, 2);
  assert.deepEqual(groups, [
    "[1 1 → docs/B.md]\n1 目录\tD.md/ (目录路径，不是普通文件)\n2 文件\tD.md",
    "[2 1:2 → D.md]\n1 返回\tA.md",
  ]);
});
