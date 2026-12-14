import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { exceeded, parseBudget } from "../src/budget.ts";
import { project } from "./project.mjs";

const cli = join(import.meta.dirname, "..", "dist", "mdpeek.min.mjs");
const guard = new URL("./guard-io.mjs", import.meta.url).href;
const permission = process.allowedNodeEnvironmentFlags.has("--permission")
  ? "--permission" : "--experimental-permission";

function invoke(root, executable, args, expectedStatus = 0) {
  const result = spawnSync(process.execPath, [
    permission, "--disable-warning=ExperimentalWarning", `--allow-fs-read=${executable}`,
    `--allow-fs-read=${import.meta.dirname}`, `--allow-fs-read=${dirname(root)}`,
    "--import", guard, executable, ...args,
  ], {
    cwd: root, encoding: "utf8", windowsHide: true, timeout: 10_000,
    env: { SystemRoot: process.env.SystemRoot, NO_COLOR: "1" },
  });
  assert.ifError(result.error);
  assert.equal(result.status, expectedStatus, `${args.join(" ")}: ${result.stderr || result.signal || ""}`);
  return result;
}

function run(root, args = [], expectedStatus = 0) {
  return invoke(root, cli, ["A.md", ...args], expectedStatus);
}

test("--links 0 和 --probe 0 即使另列入口也不探查目标，计量保留空行和缩进", t => {
  const root = project(t, {
    "A.md": "# 入口\n\n  保留缩进\n[索引](unread.md)\n",
    "unread.md": "[下一步](A.md)",
  });
  const { stdout, stderr } = run(root, ["--links", "0", "--show-root-links"]);
  assert.equal(stdout, "L1  # 入口\nL2  \nL3    保留缩进\nL4  [索引](unread.md)\n");
  assert.equal(stderr, "");
  const probe = run(root, ["--probe", "0", "--show-root-links"]);
  assert.equal(probe.stderr, "");
  assert.deepEqual(JSON.parse(probe.stdout), [
    { depth: 0, ...sizeOf({ stdout, stderr }), links: 0, newLinks: 0, targets: 0 },
  ]);
});

test("默认和仅加 --show-root-links 都自动预读多层，入口断链提示按可见性分流", t => {
  const root = project(t, {
    "A.md": "[索引](B.md)\n[缺](lost.md)",
    "B.md": "[安装](C.md)",
    "C.md": "[更深](A.md)",
  });
  const body = ["L1  [索引](B.md)", "L2  [缺](lost.md)"];
  const index = ["[1 1 → B.md]", "1 安装\tC.md", "[2 1:1 → C.md]", "1 更深\tA.md"];
  const hidden = run(root);
  assert.deepEqual(hidden.stdout.split(/\r?\n/).filter(Boolean), [...body, ...index]);
  assert.match(hidden.stderr, /^.*A\.md:L2.*lost\.md.*不存在.*\n$/);

  const shown = run(root, ["--show-root-links"]);
  assert.deepEqual(shown.stdout.split(/\r?\n/).filter(Boolean), [
    ...body, "[入口 A.md]", "1 索引\tB.md", "2 缺\tlost.md (文件不存在)", ...index,
  ]);
  assert.equal(shown.stderr, "");
});

test("--links 2 不读取外部、网络、根外、符号链接越界及非 Markdown 目标，仍展示本地第二层", t => {
  const root = project(t, {
    "A.md": "[入口](B.md)",
    "B.md": [
      "[外部](https://mdpeek.invalid/web.md)", "[网络](//mdpeek.invalid/share/net.md)",
      "[根外](../outside.md)", "[跳转](alias/private.md)", "[文本](other.txt?v=1#说明)",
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
  assert.match(stdout, /^1 外部\thttps:\/\/mdpeek\.invalid\/web\.md$/m);
  assert.match(stdout, /^2 网络\t\/\/mdpeek\.invalid\/share\/net\.md.*网络/m);
  assert.match(stdout, /^3 根外\t\.\.\/outside\.md.*越出/m);
  assert.match(stdout, /^4 跳转\talias\/private\.md.*越出/m);
  assert.match(stdout, /^5 文本\tother\.txt\?v=1#说明$/m);
  assert.doesNotMatch(stdout, /不应出现/);
  assert.equal(stderr, "");
  assert.match(stdout, /\[2 1:6 → C\.md\]\n1 下一步\tA\.md/);
});

test("入口缺失以 1 退出，只在 stderr 标明入口和原因", t => {
  const { stdout, stderr } = run(project(t, {}), [], 1);
  assert.equal(stdout, "");
  assert.match(stderr, /A\.md.*不存在/);
});

test("独立单文件无需项目依赖即可显示帮助并完整输出 README 两层示例", t => {
  const root = project(t, {
    "A.md": "# 开始\n请看[指南](B.md)。",
    "B.md": "首次使用看[安装](C.md#安装)。\n换机看[重新部署](./C.md#安装)，也可重看[安装](C.md#安装)。",
    "C.md": "## 安装\n装好后看[验证](D.md)。",
    "D.md": "# 验证\n打开本地预览，应能看到首页。",
  });
  const standalone = join(project(t, {}), "mdpeek.min.mjs");
  copyFileSync(cli, standalone);
  const help = invoke(root, standalone, ["--help"]);
  assert.equal(help.stderr, "");
  for (const option of ["--budget", "--probe", "--links", "--show-root-links"]) {
    assert.ok(help.stdout.includes(option), option);
  }
  const { stdout, stderr } = invoke(root, standalone, ["A.md", "--links", "2"]);
  assert.equal(stderr, "");
  assert.equal(stdout, [
    "L1  # 开始", "L2  请看[指南](B.md)。", "",
    "[1 2 → B.md]", "1 @1 安装\tC.md#安装", "2 @1 重新部署", "2 @1", "",
    "[2 1:1 → C.md#安装]", "# 安装", "2 验证\tD.md", "",
  ].join("\n"));
});

test("预算拒绝空项、未知或重复指标、负数及不安全或非十进制整数", () => {
  for (const spec of [
    "", "lines=1,", ",bytes=0", "invalid=2", "tokens=0,tokens=1", "bytes=",
    "lines=1=", "tokens=-1", "chars=2.5", "bytes=1e2", "lines= 5", "chars=9007199254740992",
    "depth=0,depth=1", "depth=-1", "depth=9007199254740992",
  ]) {
    assert.equal(parseBudget(spec), undefined, spec);
  }
  assert.deepEqual(parseBudget("depth=0,chars=0,bytes=9007199254740991"), {
    depth: 0, limits: new Map([["chars", 0], ["bytes", Number.MAX_SAFE_INTEGER]]),
  });
});

test("四项预算同时生效，等于上限可选，任一项差一即超限，tokens 采用混合估值", () => {
  const size = { chars: 12, bytes: 30, lines: 2, tokens: { mixed: 7, bytes: 10 } };
  const { limits } = parseBudget("chars=12,bytes=30,lines=2,tokens=7");
  assert.deepEqual(limits, new Map([["chars", 12], ["bytes", 30], ["lines", 2], ["tokens", 7]]));
  assert.equal(exceeded(limits, size), undefined);
  for (const [key, limit] of limits) {
    const smaller = new Map(limits).set(key, limit - 1);
    assert.match(exceeded(smaller, size), new RegExp(key));
  }
});

test("无效值、互斥或重复选项在探查入口前以 2 退出，只在 stderr 报参数错误", t => {
  const root = project(t, { "unread.md": "不应探查" });
  for (const [args, reason] of [
    [["--links", "1.5"], /--links.*非负整数/],
    [["--probe", "9007199254740992"], /--probe.*安全/],
    [["--budget="], /--budget.*指标/],
    [["--probe", "1", "--links", "1"], /互斥/],
    [["--budget", "lines=1", "--probe", "0"], /互斥/],
    [["--links", "3", "--budget", "tokens=8000"], /互斥/],
    [["--budget", "bytes=1", "--budget", "lines=1"], /--budget.*重复/],
    [["--probe", "0", "--probe", "0"], /--probe.*重复/],
    [["--show-root-links", "--show-root-links"], /--show-root-links.*重复/],
  ]) {
    const { stdout, stderr } = invoke(root, cli, ["unread.md", ...args], 2);
    assert.equal(stdout, "");
    assert.match(stderr, reason, args.join(" "));
  }
});

function sizeOf({ stdout, stderr }) {
  const text = stdout + stderr;
  const chars = Array.from(text).length;
  const bytes = new TextEncoder().encode(text).length;
  const lines = text.split("\n").length - 1;
  return { chars, bytes, lines, tokens: { mixed: Math.ceil((chars + bytes) / 6), bytes: Math.ceil(bytes / 3) } };
}

test("探测逐层等于实际双通道输出，跨层重排编号并在首个无新增层停止", t => {
  const root = project(t, {
    "A.md": "𠮷\r\n[索引](B.md)\r\n[缺](lost.md)",
    "B.md": "[下一层](C.md#安装)[旁支](A.md)",
    "C.md": "## 安装\n[回到入口](./A.md)[失锚](B.md#absent)",
  });
  const { stdout, stderr } = run(root, ["--probe", String(Number.MAX_SAFE_INTEGER)]);
  assert.equal(stderr, "");
  const counts = [[0, 0, 0], [2, 2, 2], [4, 2, 3], [4, 0, 3]];
  const expected = counts.map(([links, newLinks, targets], depth) => {
    const direct = run(root, ["--links", String(depth)]);
    if (depth === 0) {
      assert.equal(direct.stderr, "");
      assert.equal(direct.stdout, "L1  𠮷\nL2  [索引](B.md)\nL3  [缺](lost.md)\n");
    } else {
      assert.match(direct.stderr, /^.*A\.md:L3.*lost\.md.*不存在.*\n$/);
    }
    if (depth === 1) assert.doesNotMatch(direct.stdout, /@1/);
    if (depth === 2) assert.match(direct.stdout, /1 @1 旁支\tA\.md/);
    return { depth, ...sizeOf(direct), links, newLinks, targets };
  });
  assert.deepEqual(JSON.parse(stdout), expected);
});

test("探测和预算都计入入口组，深度或容量用尽后不打开下一层", t => {
  const root = project(t, {
    "A.md": "[外部](https://mdpeek.invalid)[附件](other.txt)[附件](./other.txt)[入口](B.md)",
    "B.md": "[下一层](leaf.md)",
    "leaf.md": "[不应读取](unread.md)",
  });
  const hidden = run(root, ["--links", "1"]);
  assert.equal(hidden.stderr, "");
  const { stdout, stderr } = run(root, ["--probe", "1", "--show-root-links"]);
  assert.equal(stderr, "");
  const direct = run(root, ["--links", "1", "--show-root-links"]);
  assert.equal(direct.stderr, "");
  const body = run(root, ["--links", "0", "--show-root-links"]);
  assert.deepEqual(JSON.parse(stdout), [
    { depth: 0, ...sizeOf(body), links: 0, newLinks: 0, targets: 0 },
    { depth: 1, ...sizeOf(direct), links: 5, newLinks: 5, targets: 4 },
  ]);
  const limited = run(root, ["--show-root-links", "--budget", `chars=${sizeOf(hidden).chars}`]);
  assert.equal(limited.stdout, body.stdout);
  assert.match(limited.stderr, /^.*第 1 层.*chars.*第 0 层.*\n$/);
});

test("整层预算计入两通道，退层还原编号和诊断，不读取第三层", t => {
  const root = project(t, {
    "A.md": "[入口](B.md)\n[缺](lost.md)",
    "B.md": "[深入](C.md)[旁支](A.md)",
    "C.md": "[返回](A.md)[更深](leaf.md)",
    "leaf.md": "[不应读取](unread.md)",
  });
  const one = run(root, ["--links", "1"]);
  const two = run(root, ["--links", "2"]);
  assert.match(one.stderr, /^.*A\.md:L2.*lost\.md.*不存在.*\n$/);
  assert.equal(two.stderr, one.stderr);
  assert.match(one.stdout, /^1 旁支\tA\.md$/m);
  assert.match(two.stdout, /^1 @1 旁支\tA\.md$/m);
  const { lines, tokens } = sizeOf(two);
  const exact = run(root, ["--budget", `depth=2,lines=${lines},tokens=${tokens.mixed}`]);
  assert.equal(exact.stdout, two.stdout);
  assert.equal(exact.stderr, two.stderr);
  const { stdout, stderr } = run(root, ["--budget", `lines=${lines},tokens=${tokens.mixed - 1}`]);
  assert.equal(stdout, one.stdout);
  assert.ok(stderr.startsWith(one.stderr));
  assert.match(stderr.slice(one.stderr.length), /^.*第 2 层.*tokens.*第 1 层.*\n$/);
});

test("正文超过默认行数仍完整返回，显式同额则拒绝，两者均不探查目标", t => {
  const root = project(t, { "A.md": "[入口](unread.md)\n" + "行\n".repeat(500) });
  const body = run(root, ["--budget", "depth=0"]);
  assert.match(body.stdout, /^L1  \[入口\][\s\S]*L501  行\n$/);
  assert.equal(body.stderr, "");
  const auto = run(root);
  assert.equal(auto.stdout, body.stdout);
  assert.match(auto.stderr, /^.*默认预算.*lines=501 > 500.*\n$/);
  const strict = run(root, ["--budget", "lines=500"], 1);
  assert.equal(strict.stdout, "");
  assert.match(strict.stderr, /^.*正文.*lines=501 > 500.*\n$/);
  assert.doesNotMatch(strict.stderr, /unread/);
  const { chars, bytes, lines, tokens } = sizeOf(body);
  for (const metric of [`chars=${chars}`, `bytes=${bytes}`, `lines=${lines}`, `tokens=${tokens.mixed}`]) {
    assert.match(strict.stderr, new RegExp(`\\b${metric}\\b`));
  }
});

test("默认预算整层退回；纯深度和仅限行数均不继承默认 token 上限", t => {
  const label = "x".repeat(24000);
  const root = project(t, {
    "A.md": "[入口](B.md)",
    "B.md": "[深入](C.md)",
    "C.md": `[${label}](A.md)`,
  });
  const auto = run(root);
  assert.equal(auto.stdout, "L1  [入口](B.md)\n\n[1 → B.md]\n1 深入\tC.md\n");
  assert.match(auto.stderr, /^.*第 2 层.*tokens=.*> 8000.*第 1 层.*\n$/);
  const direct = run(root, ["--links", "2"]);
  assert.ok(direct.stdout.includes(label));
  assert.equal(direct.stderr, "");
  for (const spec of ["depth=2", "lines=500"]) {
    const result = run(root, ["--budget", spec]);
    assert.equal(result.stdout, direct.stdout);
    assert.equal(result.stderr, "");
  }
});

test("无新增时预算停在上一完整层；只有入口断链也不吞掉诊断", t => {
  const root = project(t, { "A.md": "[索引](B.md)", "B.md": "[返回](A.md)" });
  const one = run(root, ["--links", "1"]);
  const { stdout, stderr } = run(root, ["--budget", `bytes=${sizeOf(one).bytes}`]);
  assert.equal(stdout, one.stdout);
  assert.equal(stderr, "");
  const broken = run(project(t, { "A.md": "[缺](lost.md)" }), ["--budget", "lines=2"]);
  assert.equal(broken.stdout, "L1  [缺](lost.md)\n");
  assert.match(broken.stderr, /^.*A\.md:L1.*lost\.md.*不存在.*\n$/);
});
