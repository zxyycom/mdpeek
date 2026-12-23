import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { probe, read } from "../dist/actions.mjs";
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
    "A.md": "# 入口\r\n\r  保留缩进\n[索引](unread.md)\n",
    "unread.md": "[下一步](A.md)",
  });
  const { stdout, stderr } = run(root, ["--links", "0", "--show-root-links"]);
  assert.equal(stdout, "# 入口\n\n  保留缩进\n[索引](unread.md)\n");
  assert.equal(stderr, "");
  const numbered = run(root, ["--line-numbers", "--links", "0"]);
  assert.equal(numbered.stdout, "L1  # 入口\nL2  \nL3    保留缩进\nL4  [索引](unread.md)\n");
  assert.equal(numbered.stderr, "");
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
  const body = ["[索引](B.md)", "[缺](lost.md)"];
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
  const root = project(t, {});
  const { stdout, stderr } = run(root, [], 1);
  assert.equal(stdout, "");
  assert.match(stderr, /A\.md.*不存在/);
  const none = run(root, ["B.md", "--probe", "2"], 1);
  assert.equal(none.stdout, "");
  assert.match(none.stderr, /A\.md.*不存在\n.*B\.md.*不存在/);
});

test("入口按真实路径去重，越界、网络和非 Markdown 入口不阻断其他正文与探测", t => {
  const root = project(t, {
    "docs/A.md": "\uFEFF正文\r\n[不探查](unread.md)",
    "other.txt": "不能读取",
    "../sibling/private.md": "不能读取",
  });
  const kind = process.platform === "win32" ? "junction" : "dir";
  symlinkSync(join(root, "docs"), join(root, "alias"), kind);
  symlinkSync(join(dirname(root), "sibling"), join(root, "escape"), kind);
  const same = ["alias/A.md", "./docs/A.md", join(root, "docs", "A.md")];
  const single = invoke(root, cli, [...same, "--links", "0"]);
  assert.equal(single.stdout, "正文\n[不探查](unread.md)\n");
  assert.equal(single.stderr, "");

  const inputs = ["missing.md", ...same, "../sibling/private.md", "escape/private.md",
    "//mdpeek.invalid/share/net.md", "other.txt"];
  const direct = invoke(root, cli, [...inputs, "--links", "0"], 1);
  assert.equal(direct.stdout, "[正文 docs/A.md]\n" + single.stdout);
  assert.match(direct.stderr, /missing\.md.*不存在/);
  assert.match(direct.stderr, /sibling\/private\.md.*越出/);
  assert.match(direct.stderr, /escape\/private\.md.*越出/);
  assert.match(direct.stderr, /net\.md.*网络/);
  assert.match(direct.stderr, /other\.txt.*Markdown/);
  const probe = invoke(root, cli, [...inputs, "--probe", "0"], 1);
  assert.equal(probe.stderr, direct.stderr);
  assert.deepEqual(JSON.parse(probe.stdout), [{ depth: 0, ...sizeOf(direct), links: 0, newLinks: 0, targets: 0 }]);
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
  for (const option of ["--budget", "--probe", "--links", "--show-root-links", "--line-numbers"]) {
    assert.ok(help.stdout.includes(option), option);
  }
  const { stdout, stderr } = invoke(root, standalone, ["A.md", "--links", "2"]);
  assert.equal(stderr, "");
  assert.equal(stdout, [
    "# 开始", "请看[指南](B.md)。", "",
    "[1 2 → B.md]", "1 @1 安装\tC.md#安装", "2 @1 重新部署", "2 @1", "",
    "[2 1:1 → C.md#安装]", "# 安装", "2 验证\tD.md", "",
  ].join("\n"));
  const pair = invoke(root, standalone, ["A.md", "D.md", "--links", "0"]);
  assert.equal(pair.stderr, "");
  assert.equal(pair.stdout, [
    "[正文 A.md]", "# 开始", "请看[指南](B.md)。", "",
    "[正文 D.md]", "# 验证", "打开本地预览，应能看到首页。", "",
  ].join("\n"));
  const probe = invoke(root, standalone, ["A.md", "--probe", "5"]);
  assert.equal(probe.stderr, "");
  assert.deepEqual(JSON.parse(probe.stdout).map(p => [p.depth, p.newLinks]), [[0, 0], [1, 3], [2, 1], [3, 0]]);
  const shown = invoke(root, standalone, ["A.md", "--probe", "5", "--show-root-links"]);
  assert.equal(shown.stderr, "");
  assert.equal(JSON.parse(shown.stdout)[1].newLinks, 4);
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
  assert.match(invoke(root, cli, [], 2).stderr, /入口/);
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
    [["--line-numbers", "--line-numbers"], /--line-numbers.*重复/],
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

test("多入口共享完整层、目标和预算，按各自目录及来源行定位，退层撤销跨层编号", t => {
  const root = project(t, {
    "A.md": "[共享](B.md)[另一个入口](docs/A.md)[本地](docs/B.md)\n[缺](lost.md)",
    "docs/A.md": "# 另册\n[共享](../B.md)[缺](lost.md)",
    "B.md": "[继续](C.md)",
    "docs/B.md": "[返回](../A.md)",
    "C.md": "[返回](A.md)",
  });
  const inputs = ["docs/A.md", "./A.md", "docs/A.md"];
  const probe = invoke(root, cli, [...inputs, "--probe", "2"]);
  assert.equal(probe.stderr, "");
  const direct = [0, 1, 2].map(depth => invoke(root, cli, [...inputs, "--links", String(depth)]));
  const counts = [[0, 0, 0], [2, 2, 2], [3, 1, 2]];
  assert.deepEqual(JSON.parse(probe.stdout), counts.map(([links, newLinks, targets], depth) => ({
    depth, ...sizeOf(direct[depth]), links, newLinks, targets,
  })));
  const [body, one, two] = direct;
  assert.equal(body.stderr, "");
  assert.equal(body.stdout, [
    "[正文 docs/A.md]", "# 另册", "[共享](../B.md)[缺](lost.md)", "",
    "[正文 A.md]", "[共享](B.md)[另一个入口](docs/A.md)[本地](docs/B.md)", "[缺](lost.md)", "",
  ].join("\n"));
  assert.equal(one.stdout, body.stdout + [
    "", "[docs/A.md:L2 → B.md]", "1 继续\tC.md", "", "[A.md:L1 → docs/B.md]", "1 返回\tA.md", "",
  ].join("\n"));
  assert.match(one.stderr, /docs\/A\.md:L2 → docs\/lost\.md.*\nmdpeek: A\.md:L2 → lost\.md/);
  assert.match(two.stdout, /\[3 1:1 → C\.md\]\n1 @1\n$/);
  const limited = invoke(root, cli, [...inputs, "--budget", `bytes=${sizeOf(one).bytes}`]);
  assert.equal(limited.stdout, one.stdout);
  assert.ok(limited.stderr.startsWith(one.stderr));
  assert.match(limited.stderr, /第 2 层.*bytes.*第 1 层/);
  const over = invoke(root, cli, [...inputs, "--budget", `lines=${sizeOf(body).lines - 1}`], 1);
  assert.equal(over.stdout, "");
  assert.match(over.stderr, /正文超出预算/);
});

test("CLI 与动作逐篇重置行号、共用入口引用编号，探测计入两种显示选项", async t => {
  const previous = process.cwd();
  t.after(() => process.chdir(previous));
  const root = project(t, {
    "docs/A.md": "# 另册\n[共享](../B.md)",
    "A.md": "[共享](B.md)[另一个入口](docs/A.md)",
    "B.md": "正文",
  });
  const options = ["docs/A.md", "A.md", "--show-root-links", "--line-numbers"];
  const shown = invoke(root, cli, [...options, "--links", "1"]);
  assert.equal(shown.stderr, "");
  assert.match(shown.stdout, /\[正文 docs\/A\.md\]\nL1  # 另册\nL2  /);
  assert.match(shown.stdout, /\[正文 A\.md\]\nL1  \[共享\]/);
  assert.match(shown.stdout, /\[入口 docs\/A\.md\]\n2 @1 共享\tB\.md/);
  assert.match(shown.stdout, /\[入口 A\.md\]\n1 @1\n1 另一个入口\tdocs\/A\.md/);
  const report = invoke(root, cli, [...options, "--probe", "1"]);
  assert.equal(report.stderr, "");
  assert.deepEqual(JSON.parse(report.stdout)[1], { depth: 1, ...sizeOf(shown), links: 3, newLinks: 3, targets: 2 });

  process.chdir(root);
  const slot = { upstream: "request" };
  const ctx = {
    signal: new AbortController().signal,
    async get(value) {
      assert.deepEqual(value, slot);
      return { files: ["docs/A.md", "A.md"], depth: 1, lineNumbers: true, showRootLinks: true };
    },
  };
  assert.deepEqual(await read({ source: slot }, ctx), { text: shown.stdout, diagnostics: shown.stderr });
  assert.deepEqual(await probe({ source: slot }, ctx), JSON.parse(report.stdout));
});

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
      assert.equal(direct.stdout, "𠮷\n[索引](B.md)\n[缺](lost.md)\n");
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
  assert.equal(body.stdout, "[入口](unread.md)\n" + "行\n".repeat(500));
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
  assert.equal(auto.stdout, "[入口](B.md)\n\n[1 → B.md]\n1 深入\tC.md\n");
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
  assert.equal(broken.stdout, "[缺](lost.md)\n");
  assert.match(broken.stderr, /^.*A\.md:L1.*lost\.md.*不存在.*\n$/);
});
