import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
const engines = scripts.filter(([, attrs]) => /\bid\s*=\s*(["'])orderbook-engine\1/i.test(attrs));
assert.equal(engines.length, 1, '页面应有且只有一个 #orderbook-engine');
const context = vm.createContext({});
vm.runInContext(engines[0][2], context, { filename: 'index.html#orderbook-engine' });
const { validateQuantity, matchSell } = vm.runInContext('OrderBookEngine', context);

// 每行依次给出试卖数量、三档成交件数、三档成交额和各项验收值。
const examples = [
  // 数量    各档件数      各档金额          总额  均价  滑点   滑点比例  成交  取消  买一估算  差额
  [1,      [1, 0, 0],   [100, 0, 0],       100, 100,   0,    0,      1,   0,   100,      0],
  [2,      [2, 0, 0],   [200, 0, 0],       200, 100,   0,    0,      2,   0,   200,      0],
  [5,      [2, 3, 0],   [200, 270, 0],     470,  94,  -6,   -0.06,   5,   0,   500,    -30],
  [10,     [2, 5, 3],   [200, 450, 240],   890,  89, -11,   -0.11,  10,   0,  1000,   -110],
  [11,     [2, 5, 3],   [200, 450, 240],   890,  89, -11,   -0.11,  10,   1,  1000,   -110],
  [15,     [2, 5, 3],   [200, 450, 240],   890,  89, -11,   -0.11,  10,   5,  1000,   -110],
];

for (const [quantity, fills, amounts, total, average, slippage, slippageRate, filled, cancelled, estimate, difference] of examples) {
  test(`试卖 ${quantity} 件的分档成交、滑点、金额对比和 IOC 余量`, () => {
    const input = validateQuantity(String(quantity));
    assert.equal(input.ok, true);
    assert.equal(input.quantity, quantity);
    const result = matchSell(input.quantity);
    assert.deepEqual(Array.from(result.levels, level => level.price), [100, 90, 80]);
    assert.deepEqual(Array.from(result.levels, level => level.available), [2, 5, 3]);
    assert.deepEqual(Array.from(result.levels, level => level.filled), fills);
    assert.deepEqual(Array.from(result.levels, level => level.amount), amounts);
    const expected = { quantity, total, average, slippage, slippageRate, filled, cancelled, estimate, difference };
    for (const [key, value] of Object.entries(expected)) {
      assert.equal(result[key], value, key);
    }
  });
}

test('非法输入有中文提示，不能生成成交结果', () => {
  for (const bad of ['', '0', 0, '-1', -1, '2.5', 2.5, '16', 16, 'abc', NaN]) {
    const input = validateQuantity(bad);
    assert.equal(input.ok, false, String(bad));
    assert.match(input.message, /\p{Script=Han}/u);
    assert.throws(() => matchSell(bad), { name: 'RangeError' });
  }
});

test('1 → 5 → 1 回到完全相同的成交结果', () => {
  const first = structuredClone(matchSell(1));
  assert.equal(matchSell(5).total, 470);
  assert.deepEqual(structuredClone(matchSell(1)), first);
});

test('卖 3 件保留 290/3 的精度，滑点按未舍入均价计算', () => {
  const result = matchSell(3);
  assert.equal(result.average, 290 / 3);
  assert.ok(Math.abs(result.slippage - (-10 / 3)) < 1e-12);
  assert.ok(Math.abs(result.slippageRate - (-1 / 30)) < 1e-14);
});
