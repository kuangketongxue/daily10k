// 缺期补写测试（不联网、不需要真实密钥）
// 背景：workflow 注释一直写着「缺期补写」，但脚本里从没实现，
// 当天一旦失败那一天就永久空着（2026-12-03 就是这么缺的）。
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pickTarget } from '../scripts/generate.mjs';

let pass = 0, fail = 0;
const check = (n, c, d) => {
  if (c) { pass++; console.log('PASS ' + n); }
  else { fail++; console.log('FAIL ' + n + (d ? '  ≪' + d + '≫' : '')); }
};

const dir = mkdtempSync(join(tmpdir(), 'd10k-'));
const make = (...dates) => { for (const d of dates) writeFileSync(join(dir, `${d}.json`), '{}'); };
const clear = () => rmSync(dir, { recursive: true, force: true });

delete process.env.TARGET_DATE;

// ① 今天没有稿 → 写今天
check('今天无稿写今天', pickTarget('2026-12-03', false, dir) === '2026-12-03');

// ② 今天有稿、昨天没有 → 补昨天
make('2026-12-03');
check('今天有稿补昨天', pickTarget('2026-12-03', false, dir) === '2026-12-02');

// ③ 今天和昨天都有、前天没有 → 补前天
make('2026-12-02');
check('连续两天有稿补前天', pickTarget('2026-12-03', false, dir) === '2026-12-01');

// ④ 今天 + 前两天都有 → 继续找第 3 天前的最新空档
make('2026-12-01');
check('连续三天有稿补第 3 天前', pickTarget('2026-12-03', false, dir) === '2026-11-30');

// ⑤ 最近 14 天全齐 → 回到今天（v6 把窗口从 3 天放宽到 14 天）
make('2026-11-30');
for (let i = 4; i <= 14; i++) {
  const d = new Date(Date.parse('2026-12-03T00:00:00Z') - i * 86400000).toISOString().slice(0, 10);
  make(d);
}
check('14 天都齐返回今天', pickTarget('2026-12-03', false, dir) === '2026-12-03');

// ⑥ force 时即使有稿也重写今天
check('force 强制今天', pickTarget('2026-12-03', true, dir) === '2026-12-03');

// ⑦ 显式日期优先
process.env.TARGET_DATE = '2026-11-30';
check('显式日期优先', pickTarget('2026-12-03', false, dir) === '2026-11-30');

// ⑧ 显式日期格式错误要报错
process.env.TARGET_DATE = '2026/11/30';
let threw = false;
try { pickTarget('2026-12-03', false, dir); } catch { threw = true; }
check('非法日期报错', threw);

delete process.env.TARGET_DATE;
clear();

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);