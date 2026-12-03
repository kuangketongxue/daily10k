// JSON 容错解析测试（不联网、不需要真实密钥）
// 背景：2026-12-03 连续 4 个生成批次都挂在
// "Expected ',' or ']' after array element"，整篇重试也修不回来。
// 这里守住三件事：① 合法 JSON 不被改坏；② 漏逗号/尾逗号能救回来；
// ③ 真截断（括号没闭合）仍然报错，不把半篇文章当成功。
import { extractJson, addMissingCommas } from '../scripts/generate.mjs';

let pass = 0, fail = 0;
const check = (n, c, d) => {
  if (c) { pass++; console.log('PASS ' + n); }
  else { fail++; console.log('FAIL ' + n + (d ? '  ≪' + d + '≫' : '')); }
};

// ① 合法 JSON 不受影响
const ok = '{"sections":[{"heading":"1 a","blocks":[{"type":"p","text":"正常段落"},{"type":"list","items":["一","二"]}]}]}';
const okParsed = extractJson(ok);
check('合法 JSON 原样解析', okParsed.sections[0].blocks[0].text === '正常段落');
check('合法 JSON 不被补逗号', addMissingCommas(ok) === ok);

// ② blocks 里的对象之间漏逗号（本次线上报错的主要形态）
const missObj = '{"sections":[{"heading":"1 a","blocks":[{"type":"p","text":"上段"}{"type":"p","text":"下段"}]}]}';
const mo = extractJson(missObj);
check('对象之间漏逗号可修复', mo.sections[0].blocks.length === 2 && mo.sections[0].blocks[1].text === '下段');

// ③ 数组里的字符串之间漏逗号
const missStr = '{"items":["一" "二" "三"]}';
const ms = extractJson(missStr);
check('数组字符串漏逗号可修复', Array.isArray(ms.items) && ms.items.length === 3);

// ④ 对象键值之间漏逗号
const missKey = '{"title":"标题" "category":"标签"}';
const mk = extractJson(missKey);
check('对象键之间漏逗号可修复', mk.title === '标题' && mk.category === '标签');

// ⑤ 尾随逗号
const trailing = '{"a":"1","b":["x",]}';
check('尾随逗号可修复', extractJson(trailing).b[0] === 'x');

// ⑥ 字符串内部的 { } [ ] 不能被当成结构
const inStr = '{"text":"看 { } 和 [x] 都只是字面","ok":true}';
const is = extractJson(inStr);
check('字符串内括号不被误判', is.text === '看 { } 和 [x] 都只是字面' && is.ok === true);

// ⑦ 代码块里的花括号
const code = '{"type":"code","code":"if (x) { y(); }","caption":"示例"}';
check('代码块花括号不破坏解析', extractJson(code).code === 'if (x) { y(); }');

// ⑧ 带围栏和前后废话
const fenced = '好的，这是结果：\n```json\n{"a":1}\n```\n以上。';
check('围栏与前后文字可剥离', extractJson(fenced).a === 1);

// ⑨ 真截断必须报错（不能把半篇当成功）
let threw = false;
try { extractJson('{"sections":[{"heading":"1 a","blocks":[{"type":"p","text":"写到一半'); }
catch { threw = true; }
check('截断输出仍然报错', threw);

// ⑩ 合法转义不被动
const escaped = '{"text":"他说 \\"你好\\""}';
check('合法转义保持原样', extractJson(escaped).text === '他说 "你好"');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);