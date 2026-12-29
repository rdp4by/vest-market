/* Перевод при сборке. Исходники на русском, переводы - в words/<часть>.json: {"русская надпись": ["english", "中文"]}.
 * Надпись - это строка '…' или "…" в коде целиком, кусок текста между тегами или значение атрибута. Пробелы по краям сохраняются.
 * В шаблонных строках `…` русский текст не ищется: сборка остановится и покажет его.
 *   node site/i18n.cjs             какие надписи не переведены и какие переводы лишние
 *   node site/i18n.cjs --zh-chars  знаки для китайского шрифта (make-zh-font.sh) */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const RU = /[А-Яа-яЁё]/;
/* Метки сборки похожи на комментарии, но остаются на месте: их заменит build.cjs */
const MARK = /^\/\*(?:THEME|APPCSS|CORE|MARKET|WALLET|ART|APP|BUYER|MINER|HISTORY|CONFIG|CSP)\*\/$/;
/* Куски кода, которые нельзя спутать: комментарии, регулярное выражение, строки трёх видов */
const CODE = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|(?<=(?:^|[=(,:[!&|?{};+\n]|=>|\breturn)\s*)\/(?![*/])(?:[^\\/[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*|`(?:[^`\\]|\\[\s\S])*`|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g;

/* Неразрывный пробел и перенос строки в разметке - тот же пробел: ключ словаря от них не зависит */
const keyOf = (text) => text.replace(/&nbsp;|\u00a0/g, ' ').replace(/[ ]*\n\s*/g, ' ');
const unquote = (s) => s.slice(1, -1).replace(/\\(?:u([0-9a-f]{4})|x([0-9a-f]{2})|([\s\S]))/gi, (_, u, x, c) => u || x ? String.fromCharCode(parseInt(u || x, 16)) : { n: '\n', t: '\t' }[c] || c);
const inside = (text, f) => { const [, before, body, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text); return before + f(body) + after; };

/* f(надпись) -> перевод. Комментарии по дороге выбрасываются: на страницах их нет ни на одном языке. */
function script(source, f) {
  return source.replace(CODE, (all) => {
    if (all.startsWith('/*')) return MARK.test(all) ? all : all.includes('\n') ? '\n' : ' ';
    if (all.startsWith('//')) return '';
    if (!/^['"]/.test(all) || !RU.test(all)) return all;
    const text = unquote(all);
    /* разметка внутри строки переводится по кускам */
    const out = /[<>]/.test(text) ? text.replace(/(^|>|=")([^<>"]*[А-Яа-яЁё][^<>"]*)/g, (_, edge, t) => edge + inside(t, f)) : inside(text, f);
    return out === text ? all : JSON.stringify(out);
  });
}
function page(source, f) {
  return source.split(/(<script>[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>)/).map((part) => {
    if (part.startsWith('<script>')) return '<script>' + script(part.slice(8, -9), f) + '</script>';
    if (part.startsWith('<style>')) return part.replace(/\/\*[\s\S]*?\*\//g, (all) => MARK.test(all) ? all : '');
    return part.replace(/<!--(?!(?:art|PART|CALC):\w+-->|LANGS-->)[\s\S]*?-->/g, '')
      .replace(/>([^<>]+)(?=<)/g, (all, t) => RU.test(t) ? '>' + inside(t, f) : all)
      .replace(/(\s[\w-]+=")([^"]+)(?=")/g, (all, at, t) => RU.test(t) ? at + inside(t, f).replace(/"/g, '&quot;') : all);
  }).join('');
}
const walk = (source, f, isScript) => (isScript ? script : page)(source, f);

/* Словари по частям в один. Одна надпись с двумя разными переводами - ошибка: одна вещь называется везде одинаково. */
function dictionary(dir = path.join(__dirname, 'words')) {
  const all = {}, from = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    for (const [ru, to] of Object.entries(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')))) {
      if (!Array.isArray(to) || to.length !== 2 || to.some((t) => typeof t !== 'string' || !t.trim() || RU.test(t))) throw new Error(`words/${file}: нужны два перевода без русских букв: ${ru}`);
      if (all[ru] && String(all[ru]) !== String(to)) throw new Error(`words/${file} и words/${from[ru]} по-разному переводят: ${ru}`);
      all[ru] = to; from[ru] = file;
    }
  }
  return { all, from };
}
function translate(source, lang, isScript) {
  if (lang === 'ru') return walk(source, (t) => t, isScript);
  const { all } = dictionary(), n = { en: 0, zh: 1 }[lang];
  const out = walk(source, (t) => { const to = all[keyOf(t)]; if (!to) throw new Error('нет перевода: ' + keyOf(t)); return to[n]; }, isScript);
  const left = out.split('\n').find((line) => RU.test(line));
  if (left) throw new Error('осталось по-русски, перевод ищет только строки \'…\' и "…": ' + left.trim().slice(0, 200));
  return out;
}
/* Надписи файла в порядке появления */
function texts(file) {
  const found = new Set();
  walk(fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\r\n/g, '\n'), (t) => { found.add(keyOf(t)); return t; }, file.endsWith('.js'));
  return [...found];
}
/* Знаки для китайского шрифта. Год, месяц и день пишет сам браузер, в переводах их может не быть. */
const zhChars = () => [...new Set(Object.values(dictionary().all).map((to) => to[1]).join('') + '年月日')].filter((c) => c > '\u2e7f').sort().join('');
module.exports = { translate, dictionary, texts, zhChars };

if (require.main === module) {
  if (process.argv[2] === '--zh-chars') console.log(zhChars());
  else {
    const { all, from } = dictionary(), { TEXTS } = require('./build.cjs'), used = new Set(TEXTS), missing = TEXTS.filter((t) => !all[t]).map((t) => 'build.cjs: ' + t);
    for (const file of fs.readdirSync(__dirname).filter((f) => /\.(html|js)$/.test(f)).sort()) for (const t of texts(file)) { used.add(t); if (!all[t]) missing.push(file + ': ' + t); }
    const extra = Object.keys(all).filter((t) => !used.has(t)).map((t) => 'words/' + from[t] + ': ' + t);
    console.log(`Без перевода: ${missing.length}\n${missing.map((t) => '  ' + t + '\n').join('')}Лишние переводы: ${extra.length}\n${extra.map((t) => '  ' + t + '\n').join('')}`);
    process.exitCode = missing.length ? 1 : 0;
  }
}
