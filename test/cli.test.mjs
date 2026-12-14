import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import dns from 'node:dns';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../', import.meta.url));
const cli = join(app, 'dist', 'cli.js');

function project(t, files) {
  const sandbox = fs.mkdtempSync(join(tmpdir(), 'mdpeek-'));
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true, maxRetries: 3 }));
  const root = join(sandbox, 'project');
  fs.mkdirSync(root);
  for (const [name, text] of Object.entries(files)) {
    const path = join(root, name);
    fs.mkdirSync(dirname(path), { recursive: true });
    fs.writeFileSync(path, text);
  }
  return root;
}

// Preload only in the CLI process. An attempted read must fail the test even if
// the CLI catches I/O errors and continues with the next link.
function guardIO() {
  function forbidden() {
    fs.writeSync(2, 'Unexpected network access or forbidden fixture read\n');
    process.exit(97);
  }
  globalThis.fetch = forbidden;
  net.Socket.prototype.connect = forbidden;
  dns.lookup = dns.promises.lookup = forbidden;
  const zero = process.argv.includes('--links') && process.argv.includes('0');
  function guarded(original, readsContent) {
    function check(path, ...args) {
      const name = String(path);
      // Even a metadata lookup on a UNC path can initiate network I/O.
      if (/mdpeek\.invalid/i.test(name)) forbidden();
      if (readsContent && /outside\.md|private\.md|other\.txt/i.test(name)) forbidden();
      if (zero && name.endsWith('B.md')) forbidden();
      return original.call(this, path, ...args);
    }
    if (original.native) check.native = guarded(original.native, readsContent);
    return check;
  }
  for (const api of [fs, fs.promises]) {
    for (const key of ['readFile', 'readFileSync', 'open', 'openSync', 'createReadStream']) {
      if (api[key]) api[key] = guarded(api[key], true);
    }
    for (const key of ['stat', 'lstat', 'realpath', 'access', 'exists', 'readlink']) {
      if (api[key]) api[key] = guarded(api[key], false);
      const sync = `${key}Sync`;
      if (api[sync]) api[sync] = guarded(api[sync], false);
    }
  }
  syncBuiltinESMExports();
}

function run(root, ...args) {
  const permission = process.allowedNodeEnvironmentFlags.has('--permission')
    ? '--permission' : '--experimental-permission';
  const result = spawnSync(process.execPath, [
    permission, `--allow-fs-read=${app}`, `--allow-fs-read=${dirname(root)}`,
    '--import', `${import.meta.url}?guard`, cli, 'A.md', ...args,
  ], {
    cwd: root, encoding: 'utf8', windowsHide: true, timeout: 10_000,
    env: { SystemRoot: process.env.SystemRoot, NO_COLOR: '1' },
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.notEqual(result.status, 97, result.stderr);
  return result;
}

function preview(root, ...args) {
  const { status, stdout, stderr } = run(root, ...args);
  assert.equal(status, 0, stderr);
  // Ignore separators, never trim the original lines or their indentation.
  return { lines: stdout.split(/\r?\n/).filter(Boolean), stderr };
}

function expectAddressWarning({ lines, stderr }, target, reason) {
  const address = lines.find(line => /^link\d+ → /.test(line) && line.includes(target));
  assert.ok(address, `地址表缺少 ${target}：\n${lines.join('\n')}`);
  assert.match(address, reason);
  assert.ok(!stderr.includes(target), stderr);
}

const chain = {
  'A.md': '# 入口\n\n  保留缩进\n一\n二\n三\n四\n请看[索引](B.md)。',
  'B.md': '不要预览这一行\n部署见[安装](guide/C.md)。',
  'guide/C.md': '确认[结果](../D.md)。',
  'D.md': '完成',
};
const body = [
  'L1  # 入口', 'L2  ', 'L3    保留缩进', 'L4  一',
  'L5  二', 'L6  三', 'L7  四', 'L8  请看[索引](B.md)。',
];
const first = ['A.md:L8 → B.md', 'L2  部署见[安装](link1)。'];

if (import.meta.url.endsWith('?guard')) {
  guardIO();
} else {
  test('--links 0 逐行保留入口原文，不读取 B', t => {
    assert.deepEqual(preview(project(t, chain), '--links', '0').lines, body);
  });

  for (const args of [[], ['--links', '1']]) {
    test(`${args.join(' ') || '默认深度'} 只补无标题中间页的引用`, t => {
      const { lines } = preview(project(t, chain), ...args);
      assert.deepEqual(lines, [...body, ...first, 'link1 → guide/C.md']);
    });
  }

  test('--links 2 串起来源行，按各自目录解析相对链接', t => {
    const { lines } = preview(project(t, chain), '--links', '2');
    assert.deepEqual(lines.filter(line => !line.startsWith('link')), [
      ...body, ...first, 'A.md:L8 → B.md:L2 → guide/C.md', 'L1  确认[结果](link2)。',
    ]);
    assert.deepEqual(lines.filter(line => line.startsWith('link')), [
      'link1 → guide/C.md', 'link2 → D.md',
    ]);
  });

  test('--show-root-links 另列入口引用，保留默认预览和唯一编号', t => {
    const { lines } = preview(project(t, chain), '--show-root-links');
    assert.deepEqual(lines.slice(0, body.length), body);
    const extra = lines.slice(body.length);
    assert.deepEqual(extra.filter(line => /^L\d/.test(line)), [
      'L8  请看[索引](link1)。', 'L2  部署见[安装](link2)。',
    ]);
    assert.deepEqual(extra.filter(line => line.startsWith('link')), [
      'link1 → B.md', 'link2 → guide/C.md',
    ]);
    assert.ok(extra.includes('A.md:L8 → B.md'));
  });

  test('无链接的入口不产生附录', t => {
    const root = project(t, { 'A.md': '只有正文。' });
    assert.deepEqual(preview(root).lines, ['L1  只有正文。']);
  });

  test('代码中的链接不是引用，无可预览内容不留空组', t => {
    const root = project(t, { 'A.md': '[示例](B.md)', 'B.md': '`[样本](C.md)`' });
    assert.deepEqual(preview(root).lines, ['L1  [示例](B.md)']);
  });

  test('同行间隔 1、100、30、31：仅跳字处省略，八处语境只复用四个地址', t => {
    const left = '0123456789';
    const right = 'abcdefghijklmnopqrst';
    const root = project(t, {
      'A.md': '[导航](B.md)',
      'B.md': [
        '[首次部署](p.md)或[升级](q.md)',
        `[重装](./p.md)${left}${'略'.repeat(70)}${right}[安装](p.md#one)${left}${right}[恢复](p.md#two)`,
        `[更新](q.md)**${left}**删${right}[回滚](./p.md#two)`,
        '另见[这是一段超过二十个可见字符且需要完整保留的链接文字](p.md)',
      ].join('\n'),
      'p.md': '# one\n\n# two',
      'q.md': '升级说明',
    });
    // The emphasis itself is optional; it must not consume the visible window.
    assert.deepEqual(preview(root).lines.map(line => line.replaceAll('**', '')), [
      'L1  [导航](B.md)', 'A.md:L1 → B.md',
      'L1  [首次部署](link1)或[升级](link2)',
      `L2  [重装](link3)${left}…${right}[安装](link4)${left}${right}[恢复](link5)`,
      `L3  [更新](link6)${left}…${right}[回滚](link7)`,
      'L4  另见[这是一段超过二十个可见字符且需要完整保留的链接文字](link8)',
      'link1 → p.md', 'link2 → q.md', 'link3 = link1',
      'link4 → p.md#one (L1)', 'link5 → p.md#two (L3)',
      'link6 = link2', 'link7 = link5', 'link8 = link1',
    ]);
  });

  test('同文件重名标题分别定位，包含子节，止于同级或上级；页内跳转不扩大范围', t => {
    const root = project(t, {
      'A.md': '[索引](guide/B.md)',
      'guide/B.md': '[初装](../C.md#install)\n[再装](../C.md#install-1)',
      'C.md': [
        '# 手册', '[前言干扰](D.md)',
        '## install', '[首次](D.md)', '### check', '[核对](D.md)',
        '## skip', '[同级干扰](D.md)',
        '## install', '[再次](D.md)', '[页内](#outside)',
        '# outside', '[上级干扰](D.md)',
      ].join('\n'),
      'D.md': '完成',
    });
    const { lines } = preview(root, '--links', '3');
    assert.ok(lines.includes('link1 → C.md#install (L3)'));
    assert.ok(lines.includes('link2 → C.md#install-1 (L9)'));
    const text = lines.join('\n');
    assert.match(text, /guide\/B\.md:L1 → C\.md.*\nL4 +\[首次\]\(link\d+\)\nL6 +\[核对\]\(link\d+\)/);
    assert.match(text, /guide\/B\.md:L2 → C\.md.*\nL10 +\[再次\]\(link\d+\)/);
    assert.doesNotMatch(text, /干扰/);
  });

  test('缺失锚点不退回全文，断链不阻断有效分支，回环不重复展开', t => {
    const root = project(t, {
      'A.md': '[入口](B.md)',
      'B.md': '[失锚](closed.md#absent)\n[断链](lost.md)\n[继续](C.md)',
      'closed.md': '# other\n[禁止全文展开](C.md)',
      'C.md': '[返回](B.md)',
    });
    const result = preview(root, '--links', '5');
    expectAddressWarning(result, 'closed.md#absent', /锚点/);
    expectAddressWarning(result, 'lost.md', /不存在/);
    const text = result.lines.join('\n');
    assert.doesNotMatch(text, /禁止全文展开/);
    assert.match(text, /B\.md:L3 → C\.md\nL1 +\[返回\]\(link\d+\)/);
    assert.equal(text.match(/\[继续\]\(link\d+\)/g)?.length, 1);
  });

  test('隐藏入口引用表时，断链只在 stderr 提示来源行、目标和原因', t => {
    const root = project(t, { 'A.md': '正文\n[缺](lost.md)' });
    const { lines, stderr } = preview(root);
    assert.deepEqual(lines, ['L1  正文', 'L2  [缺](lost.md)']);
    assert.match(stderr, /A\.md:L2.*lost\.md.*不存在/);
  });

  test('同名目标按来源目录区分：缺失的 docs/C.md 不与有效的 C.md 混淆', t => {
    const root = project(t, {
      'A.md': '[索引](docs/B.md)',
      'docs/B.md': '[缺](C.md)[实](../C.md)',
      'C.md': '完成',
    });
    const { lines, stderr } = preview(root);
    const text = lines.join('\n');
    assert.match(text, /^L1 +\[缺\]\(link1\)\[实\]\(link2\)$/m);
    assert.match(text, /^link1 → docs\/C\.md.*不存在/m);
    assert.match(text, /^link2 → C\.md$/m);
    assert.doesNotMatch(stderr, /C\.md/);
  });

  test('带尾斜杠的 ../D.md/ 不展开，只有 ../D.md 能展开同名普通文件', t => {
    const root = project(t, {
      'A.md': '[索引](docs/B.md)',
      'docs/B.md': '[目录](../D.md/)\n[文件](../D.md)',
      'D.md': '[返回](A.md)',
    });
    const result = preview(root, '--links', '2');
    const text = result.lines.join('\n');
    assert.doesNotMatch(text, /docs\/B\.md:L1 →/);
    assert.match(text, /docs\/B\.md:L2 → D\.md\nL1 +\[返回\]\(link\d+\)/);
    expectAddressWarning(result, 'D.md/', /目录|普通文件/);
  });

  test('外部、网络路径、根外、真实落点越界和非 Markdown 不读取，仍能展开本地链接', t => {
    const root = project(t, {
      'A.md': '[入口](B.md)',
      'B.md': [
        '[外部](https://mdpeek.invalid/web.md)', '[网络](//mdpeek.invalid/share/net.md)',
        '[根外](../outside.md)', '[跳转](alias/private.md)', '[文本](other.txt)',
        '[本地](C.md)',
      ].join('\n'),
      '../outside.md': '[不应出现](bad.md)',
      '../sibling/private.md': '[不应出现](bad.md)',
      'other.txt': '[不应出现](bad.md)',
      'C.md': '[下一步](D.md)',
      'D.md': '完成',
    });
    fs.symlinkSync(join(dirname(root), 'sibling'), join(root, 'alias'),
      process.platform === 'win32' ? 'junction' : 'dir');
    const result = preview(root, '--links', '2');
    expectAddressWarning(result, 'web.md', /外部/);
    expectAddressWarning(result, 'net.md', /网络/);
    expectAddressWarning(result, 'outside.md', /越出|越界/);
    expectAddressWarning(result, 'private.md', /越出|越界/);
    expectAddressWarning(result, 'other.txt', /Markdown/);
    const text = result.lines.join('\n');
    assert.doesNotMatch(text, /不应出现/);
    assert.match(text, /B\.md:L6 → C\.md\nL1 +\[下一步\]\(link\d+\)/);
  });

  test('入口不可读时明确失败，而非作为分支提示继续', t => {
    const { status, stdout, stderr } = run(project(t, {}));
    assert.notEqual(status, 0);
    assert.equal(stdout, '');
    assert.match(stderr, /A\.md/);
  });
}
