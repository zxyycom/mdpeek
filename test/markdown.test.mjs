import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMarkdown, snippet } from '../dist/markdown.js';

test('GFM 表格分隔符不占前 20 个可见字符，保留否定条件', () => {
  const { lines } = parseMarkdown([
    '|条件|操作|',
    '|---|---|',
    '|不允许对生产环境直接执行以下操作步骤|[继续](../C.md)|',
    '|默认不允许对生产环境直接执行以下操作步骤|[核对](../C.md)|',
  ].join('\n'));
  const rows = lines.map(row => snippet(row, () => 'link'));
  assert.match(rows[0], /不允许对生产环境直接执行以下操作步骤.*\[继续\]\(link\)/);
  assert.match(rows[1], /默认不允许对生产环境直接执行以下操作步骤.*\[核对\]\(link\)/);
});

test('跨行行内代码的条件只跟随本行引用，不串行也不丢失', () => {
  const { lines } = parseMarkdown('[甲](../C.md)`仅测试\n仅生产`[乙](../C.md)');
  assert.deepEqual(lines.map(row => [row.number, snippet(row, () => 'link')]), [
    [1, '[甲](link)仅测试'],
    [2, '仅生产[乙](link)'],
  ]);
});
