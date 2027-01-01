#!/usr/bin/env node
/* Собирает сайт: node site/build.cjs site/mainnet.json dist [--only=index.html,faq/index.html]
 *   dist/index.html        главная
 *   dist/app/index.html    приложение
 *   dist/faq/index.html    вопросы
 *   dist/en, dist/zh       то же по-английски и по-китайски, переводы - в words/
 * Картинки и код лежат внутри страниц, шрифты рядом, в папке fonts. Ссылки относительные, сервер не нужен: подходит для IPFS.
 * Адрес рынка и узлы вшиваются при сборке. Подменить их ссылкой нельзя. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const art = require('./art.js'), CALC = require('./faq-calc.cjs'), { translate, dictionary, texts, zhChars } = require('./i18n.cjs');

const at = (f) => path.join(__dirname, f);
const read = (f) => fs.readFileSync(at(f), 'utf8').replace(/\r\n/g, '\n');
const sha = (x, as) => crypto.createHash('sha256').update(x).digest(as);
/* Понятная остановка: текст для человека, без следа вызовов */
const fail = (text) => { throw Object.assign(new Error(text), { plain: true }); };

/* ---------- из чего состоят страницы ---------- */
const PAGES = { 'index.html': 'landing.html', 'app/index.html': 'app.html', 'faq/index.html': 'faq.html' };
/* Метки внутри страниц: разметка ролей <!--PART:buyer--> (или коротко <!--BUYER-->), код и стили приложения */
const PARTS = { buyer: 'buyer.html', miner: 'miner.html', history: 'history.html', CORE: 'core.js', MARKET: 'market.js', WALLET: 'wallet.js', ART: 'art.js', APP: 'app.js', BUYER: 'buyer.js', MINER: 'miner.js', HISTORY: 'history.js', APPCSS: 'app.css' };
const PART = /<!--(?:PART:)?(buyer|miner|history)-->|\/\*(CORE|MARKET|WALLET|ART|APP|BUYER|MINER|HISTORY|APPCSS)\*\//gi;
/* Заголовок и описание для поисковиков и карточек ссылок. Свои <title> и description страницы важнее. */
const SITE = 'Рынок вестинга', TONE = 'Тёмная тема';
const ABOUT = {
  'index.html': [SITE, 'Майнер Gonka продаёт запертую награду и сразу получает GNK. Покупатель получает её порциями, со скидкой.'],
  'app/index.html': [SITE + ': приложение', 'Продать награду майнера Gonka или купить её со скидкой.'],
  'faq/index.html': [SITE + ': вопросы', 'Куда уходят GNK, когда приходят порции, что стоит комиссия и чего нельзя отменить.'],
};
const LANGS = { ru: ['ru', 'ru_RU', 'RU', 'Русский'], en: ['en', 'en_US', 'EN', 'English'], zh: ['zh-CN', 'zh_CN', '中文', '中文'] };
const PICTURES = { ru: 'preview.png', en: 'preview-en.png', zh: 'preview-zh.png' };

/* Страница со вставленными частями и список её файлов. Чего нет - говорим сразу всё. */
function assemble(to) {
  const files = [PAGES[to]], missing = [];
  const put = (f, isCode) => {
    files.push(f);
    if (!fs.existsSync(at(f))) { missing.push('site/' + f); return ''; }
    return isCode ? read(f).replace(/<\/script/gi, '<\\/script') : read(f);
  };
  if (!fs.existsSync(at(PAGES[to]))) missing.push('site/' + PAGES[to]);
  const html = missing.length ? '' : read(PAGES[to]).replace(PART, (_, markup, code) => markup ? put(PARTS[markup.toLowerCase()]) : put(PARTS[code], true));
  if (missing.length) fail(`для ${to} нет файлов: ${missing.join(', ')}. Одну страницу собирает ключ, например --only=index.html`);
  return { html, files };
}

/* ---------- настройки ---------- */
function settings(file) {
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8')), need = (ok, text) => ok || fail('настройки: ' + text);
  for (const k of ['chainId', 'rest', 'rpc', 'market', 'earlier', 'epochHours', 'epochBlocks', 'vesting', 'gas', 'keepForFees', 'refreshSeconds', 'guardBlocks', 'maxBuys']) need(cfg[k] != null, 'нет ' + k);
  /* market - рынок, на котором сайт покупает и продаёт, earlier - прежние: с них только забирают купленное и непроданное */
  const { isAddress } = require('./core.js'), places = [cfg.market, ...cfg.earlier], terms = ({ buy_guards, fixed_term, fixed_recipient, partial_payouts, ...rest }) => JSON.stringify(rest);
  for (const { address, codeId, vaultChecksum, config } of places) {
    need(isAddress(address, 32), 'адрес рынка неверный');
    need(Number.isInteger(codeId) && config, 'market.codeId и market.config обязательны: по ним страница узнаёт свой рынок');
    /* По контрольной сумме кода ящика страница сама считает адрес ящика. Без неё майнер мог бы направить награду не туда. */
    need(/^[0-9a-f]{64}$/.test(vaultChecksum), 'market.vaultChecksum - 64 знака 0-9a-f');
    /* Комиссия, код ящика и срок на страницах одни на все рынки */
    need(terms(config) === terms(cfg.market.config) && vaultChecksum === cfg.market.vaultChecksum, 'у прежнего рынка другие условия: страницы считают их одинаковыми');
  }
  need(new Set(places.map((x) => x.address)).size === places.length, 'адреса рынков повторяются');
  need(cfg.market.config.buy_guards === true && cfg.market.config.fixed_term === true, 'market - рынок с пределами покупки и постоянным сроком: без них покупка не защищена');
  /* Эти значения страница вставляет в команды для терминала: только безопасный вид */
  need(/^[\w.-]{1,64}$/.test(cfg.chainId), 'имя сети неверное');
  const url = /^https:\/\/[\w.:/-]+$|^http:\/\/(127\.0\.0\.1|localhost)[\w.:/-]*$/;
  for (const u of [cfg.rpc, ...cfg.rest]) need(url.test(u), 'адрес узла неверный: ' + u);
  need(cfg.contractSource && cfg.audit?.ru && cfg.audit.en && cfg.siteSource?.ru && cfg.siteSource.en, 'contractSource - код контракта, audit - отчёт: {ru, en}, siteSource - как поднять такой же сайт: {ru, en}');
  for (const u of [cfg.siteUrl, cfg.contractSource, ...Object.values(cfg.audit), ...Object.values(cfg.siteSource), ...Object.values(cfg.explorer || {})]) need(!u || url.test(u), 'адрес страницы неверный: ' + u);
  if (cfg.intents) for (const k of ['url', 'site']) need(url.test(cfg.intents[k]), `intents.${k} - откуда брать намерения купить и чей это сайт`);
  for (const k of ['wasmPrice', 'plainPrice', 'factor', 'extra', 'max', 'base']) need(cfg.gas[k] > 0, 'gas.' + k);
  need(cfg.gas.large?.length === 2 && cfg.gas.large.every((x) => x > 0), 'gas.large - два числа: множитель и прибавка');
  for (const [k, use] of Object.entries(cfg.gas.use)) need([0, 1].every((i) => use[i] >= 0 && cfg.gas.limit[k]?.[i] >= use[i]), `gas.limit.${k} меньше обычного расхода`);
  return cfg;
}

/* Надписи, которых нет в самих страницах: сборки и чисел для вопросов (faq-calc.cjs) */
const TEXTS = [SITE, TONE, ...Object.values(ABOUT).flat(), ...Object.values(CALC).flatMap((c) => c.head)];

/* ---------- вид ---------- */
const RANGES = { cyrillic: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116', latin: 'U+0000-00FF,U+2000-206F,U+2190-2193,U+2212' };
const FACES = { 'Sofia Sans': 'sofia-sans', 'Sofia Sans Extra Condensed': 'sofia-sans-extra-condensed' };
const fonts = new Map();
/* up - путь от страницы до корня сайта. Без него шрифт вшивается: так нужно картинкам для ссылок. Имя файла меняется вместе с содержимым. */
function font(file, up) {
  const data = fs.readFileSync(at(`fonts/${file}.woff2`));
  if (up == null) return 'data:font/woff2;base64,' + data.toString('base64');
  const name = `fonts/${file}-${sha(data, 'hex').slice(0, 8)}.woff2`;
  fonts.set(name, data);
  return (up || './') + name;
}
function themeFor(lang, up) {
  const face = (family, file, more) => `@font-face{font-family:"${family}";font-display:block;src:url(${font(file, up)}) format("woff2")${more}}`;
  const base = Object.entries(FACES).flatMap(([family, file]) => Object.entries(RANGES).map(([set, range]) => face(family, `${file}-${set}`, `;font-weight:1 1000;unicode-range:${range}`)));
  const zh = lang === 'zh' ? [face('GNK SC', 'noto-sc-500', ';font-weight:1 650'), face('GNK SC', 'noto-sc-900', ';font-weight:651 1000')] : [];
  return [...zh, ...base, face('GNK NAV', 'noto-sc-nav', '')].join('\n') + '\n' + read('theme.css') +
    (lang === 'zh' ? '\n:root{--mono:ui-monospace,Consolas,"GNK SC",monospace;--display:"Sofia Sans Extra Condensed","GNK SC","PingFang SC","Microsoft YaHei",sans-serif;--text:"Sofia Sans","GNK SC","PingFang SC","Microsoft YaHei",sans-serif}h1,h2,h3{line-height:1.1}' : '');
}
const preload = (lang, up) => ['sofia-sans-latin', 'sofia-sans-extra-condensed-latin', ...(lang === 'ru' ? ['sofia-sans-cyrillic', 'sofia-sans-extra-condensed-cyrillic'] : lang === 'zh' ? ['noto-sc-500', 'noto-sc-900'] : [])]
  .map((f) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="${font(f, up)}">\n`).join('');
/* Браузеры до 2022 года не знают svh, высоты окна без полосы адреса: им вместо неё vh. Замена одна на всю страницу, поэтому при сборке svh пишется через --svh. В условиях @media var() не работает: их не трогаем */
const SVH_JS = `if(!(window.CSS&&CSS.supports&&CSS.supports('height','1svh')))document.documentElement.style.setProperty('--svh','1vh')`;
/* Шаг и просвет полос на графике (faq.html, .comb) - целое число точек экрана. Дробный просвет браузер рисует то в одну точку, то в две, и по графику идут пятна. Сменили масштаб - счёт заново */
const BARS_JS = `(function(){function f(){var d=window.devicePixelRatio||1,n=Math.max(4,Math.round(7.3*d)),s=document.documentElement.style;s.setProperty('--bar',n/d+'px');s.setProperty('--gap',Math.max(1,Math.round(n*.24))/d+'px')}f();addEventListener('resize',f)})()`;
const heights = (css) => css.split(/(@media[^{]*\{)/).map((part) => part.startsWith('@media') ? part : part.replace(/(-?\d*\.?\d+)svh\b/g, 'calc($1*var(--svh,1svh))')).join('');
/* Тема ставится до показа страницы, чтобы не мигало белым. Выбор запоминается, без выбора тема светлая. */
const TONE_JS = `(function(){var d=document,r=d.documentElement,k='vest-tone';function set(v){if(v)r.dataset.tone='dark';else delete r.dataset.tone;var b=d.querySelector('.tone');if(b)b.setAttribute('aria-pressed',v)}
var on=false;try{on=localStorage.getItem(k)==='dark'}catch(e){}set(on);d.addEventListener('DOMContentLoaded',function(){set(on)});
addEventListener('storage',function(e){if(e.key===k)set(on=e.newValue==='dark')});
d.addEventListener('click',function(e){if(!e.target.closest||!e.target.closest('.tone'))return;set(on=!on);try{localStorage.setItem(k,on?'dark':'light')}catch(x){}})})();`;
/* Русская версия лежит в корне. Кто пришёл впервые с другим языком браузера или уже выбрал другой, попадает на свою.
 * Страницы на других языках подгружаются, когда список открыт: смена языка не ждёт сети. */
const langJs = (lang) => `(function(){var d=document,m=d.querySelector('.langs'),k='vest-lang',s=null;try{s=localStorage.getItem(k)}catch(e){}
if('${lang}'==='ru'){var b=(s||navigator.language||'ru').toLowerCase(),to=/^(ru|uk|be|kk)/.test(b)?'ru':/^zh/.test(b)?'zh':'en';if(to!=='ru'){location.replace(m.querySelector('[data-lang='+to+']').href+location.search+location.hash);return}}
d.addEventListener('keydown',function(e){if(m.open&&e.key==='Escape'){m.open=false;m.firstChild.focus()}});
d.addEventListener('click',function(e){if(m.open&&!m.contains(e.target))m.open=false;var a=e.target.closest&&e.target.closest('.langs a');if(!a)return;e.preventDefault();try{localStorage.setItem(k,a.dataset.lang)}catch(x){}location.href=a.href+location.hash});
m.addEventListener('toggle',function(){if(m.open)[].forEach.call(m.querySelectorAll('a:not([aria-current])'),function(a){fetch(a.href).catch(function(){})})},{once:true})})();`;

const say = (text, lang) => lang === 'ru' ? text : dictionary().all[text][lang === 'en' ? 0 : 1];
/* Тема и язык в шапке страницы. Сразу за ними - переход на свой язык: он не ждёт остальной страницы. */
function tools(to, lang, up) {
  const dir = to.replace('index.html', ''), link = (l) => `<a href="${(up + (l === 'ru' ? '' : l + '/') + dir) || './'}" lang="${LANGS[l][0]}" data-lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${LANGS[l][3]}</a>`;
  return `<button class="tone" type="button" aria-label="${say(TONE, lang)}" aria-pressed="false"></button>
  <details class="langs"><summary aria-label="Language: ${LANGS[lang][3]}">${LANGS[lang][2]}</summary><nav aria-label="Language">${Object.keys(LANGS).map(link).join('')}</nav></details><script>${langJs(lang)}</script>`;
}
/* Значок вкладки - три файла, как принято: favicon.ico для старых браузеров и сервисов, icon.svg для новых, icon.png для телефонов Apple.
 * Картинка для ссылок - отдельный файл: мессенджеры берут её по полному адресу из siteUrl. */
function head(to, lang, up, siteUrl, html) {
  const own = (re, i) => (re.exec(html) || [])[1] || say(ABOUT[to][i], lang), q = (s) => s.replace(/"/g, '&quot;');
  const title = own(/<title>([^<]+)<\/title>/, 0), about = own(/<meta name="description" content="([^"]+)"/, 1);
  const root = (siteUrl || '').replace(/\/$/, ''), page = (l) => `${root}/${l === 'ru' ? '' : l + '/'}${to.replace('index.html', '')}`;
  return `<title>${title}</title>\n<meta name="description" content="${q(about)}">\n<link rel="icon" href="${up || './'}favicon.ico" sizes="32x32">\n<link rel="icon" href="${up || './'}icon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="${up || './'}icon.png">\n<meta name="theme-color" content="#ff7a2f">
<meta property="og:type" content="website">\n<meta property="og:locale" content="${LANGS[lang][1]}">\n<meta property="og:site_name" content="${q(say(SITE, lang))}">\n<meta property="og:title" content="${q(title)}">\n<meta property="og:description" content="${q(about)}">\n` +
    (root ? `<meta property="og:url" content="${page(lang)}">\n<meta property="og:image" content="${root}/${PICTURES[lang]}">\n<meta property="og:image:type" content="image/png">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta property="og:image:alt" content="${q(say(SITE, lang))}">\n<meta name="twitter:card" content="summary_large_image">\n` +
      Object.keys(LANGS).map((l) => `<link rel="alternate" hreflang="${LANGS[l][0]}" href="${page(l)}">\n`).join('') : '');
}
/* Числа без слов в разметке: 0,90, 1 053 и 0 % - для других языков 0.90, 1,053 и 0%. Числа внутри фраз пишет переводчик. */
const digits = (html) => html.split(/(<script>[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>)/).map((part) => /^<s(cript|tyle)>/.test(part) ? part :
  part.replace(/&nbsp;/g, '\u00a0').replace(/>([^<>А-Яа-яЁё]*\d[^<>А-Яа-яЁё]*)(?=<)/g, (_, t) => '>' + t.replace(/(\d),(\d)/g, '$1.$2').replace(/(\d)[ \u00a0](\d{3})\b/g, '$1,$2').replace(/(\d)[ \u00a0]%/g, '$1%'))).join('');

/* Ссылки наружу: в разметке href="@audit", адреса - в настройках. Отчёта и описания сайта по-китайски нет, там английские. */
const outside = (cfg) => ({ audit: cfg.audit[cfg.lang] || cfg.audit.en, source: cfg.contractSource, site: cfg.siteSource[cfg.lang] || cfg.siteSource.en });

/* ---------- одна страница на одном языке ---------- */
function page(to, lang, cfg) {
  const up = '../'.repeat((lang === 'ru' ? 0 : 1) + to.split('/').length - 1);
  /* <!--IF:intents-->…<!--END--> - разметка, которой без этой настройки нет на странице */
  let html = assemble(to).html.replace(/<!--IF:(\w+)-->([\s\S]*?)<!--END-->/g, (_, name, part) => cfg[name] ? part : '');
  for (const mark of ['<html lang="ru">', '<meta http-equiv="Content-Security-Policy" content="/*CSP*/">', '<meta name="referrer"', '/*THEME*/', '</head>', '<!--LANGS-->']) if (!html.includes(mark)) fail(`${PAGES[to]}: нет ${mark}`);
  html = translate((lang === 'ru' ? html : digits(html)).replace('/*THEME*/', () => themeFor(lang, up)), lang);
  const intro = preload(lang, up) + head(to, lang, up, cfg.siteUrl, html);
  html = html.replace(/<title>[^<]*<\/title>\n?|<meta name="description"[^>]*>\n?/g, '')
    .replace('<html lang="ru">', `<html lang="${LANGS[lang][0]}">`)
    .replace(/<style>([\s\S]*?)<\/style>/g, (_, css) => `<style>${heights(css)}</style>`)
    .replace('</head>', () => `<script>${SVH_JS}</script>\n${html.includes('.comb{') ? `<script>${BARS_JS}</script>\n` : ''}<script>${TONE_JS}</script>\n</head>`)
    .replace('<meta name="referrer"', () => intro + '<meta name="referrer"')
    .replace(/<!--art:(\w+)-->/g, (_, name) => art[name] ? art[name]() : fail(`${PAGES[to]}: нет рисунка ${name}`))
    .replace(/<!--CALC:(\w+)-->/g, (_, name) => CALC[name] ? CALC[name](require('./market.js'), cfg) : fail(`${PAGES[to]}: faq-calc.cjs не знает ${name}`))
    .replace(/ href="@(\w+)"/g, (_, name) => ` href="${outside(cfg)[name] || fail(`${PAGES[to]}: нет адреса ${name}`)}" target="_blank" rel="noopener"`)
    .replace('<!--LANGS-->', () => tools(to, lang, up))
    .replaceAll('/*CONFIG*/null', () => JSON.stringify(cfg).replace(/</g, '\\u003c'));
  const left = /<!--[\w:]+-->|\/\*[A-Z]+\*\/(?!")|<script\s/.exec(html.replace('content="/*CSP*/"', ''));
  if (left) fail(`${PAGES[to]}: метка или скрипт не разобраны: ${left[0]}`);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  for (const js of scripts) try { new vm.Script(js); } catch (e) { fail(`${PAGES[to]}: код не разбирается (${e.message}): ${String(e.stack).split('\n')[1].trim().slice(0, 200)}`); }
  /* Исполняется только код, который был при сборке; запросы - только к узлам из настроек, а из приложения ещё за намерениями купить */
  const asks = [...cfg.rest, ...cfg.intents && to.startsWith('app/') ? [cfg.intents.url] : []];
  const csp = `default-src 'none'; script-src ${scripts.map((js) => `'sha256-${sha(js, 'base64')}'`).join(' ')}; style-src 'unsafe-inline'; font-src 'self' data:; connect-src 'self' ${[...new Set(asks.map((u) => new URL(u).origin))].join(' ')}; img-src 'self' data:; base-uri 'none'; form-action 'none'`;
  return html.replace('/*CSP*/', () => csp);
}

/* ---------- запуск ---------- */
function build(cfgFile, out, wanted) {
  const files = [...new Set(wanted.flatMap((to) => assemble(to).files))], cfg = settings(cfgFile);
  const { all } = dictionary(), missing = [...TEXTS.map((t) => ['build.cjs', t]), ...files.filter((f) => !f.endsWith('.css')).flatMap((f) => texts(f).map((t) => [f, t]))].filter(([, t]) => !all[t]);
  if (missing.length) fail(`нет перевода (${missing.length}):\n${missing.map(([f, t]) => `  ${f}: ${t}`).join('\n')}`);
  /* запомненное в браузере годится только той же версии страниц */
  const seen = cfg.market.address.slice(-6) + sha(files.map(read).join(''), 'hex').slice(0, 8), result = new Map();
  for (const lang of Object.keys(LANGS)) for (const to of wanted) result.set((lang === 'ru' ? '' : lang + '/') + to, page(to, lang, { ...cfg, lang, seen }));
  /* пишем, только когда собралось всё: половины сайта в папке не бывает */
  const write = (name, data) => { const file = path.resolve(out, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); };
  for (const [name, html] of result) { write(name, html); console.log(name, Math.round(Buffer.byteLength(html) / 1024), 'КБ'); }
  for (const [name, data] of fonts) write(name, data);
  write('fonts/OFL.txt', read('fonts/OFL.txt'));
  for (const f of [...Object.values(PICTURES), 'icon.png', 'favicon.ico']) if (fs.existsSync(at(f))) write(f, fs.readFileSync(at(f)));
  write('icon.svg', art.icon(14));
  const lost = newChars();
  if (lost) console.error(`ВНИМАНИЕ: в китайском шрифте нет ${lost.length} знаков (${lost.slice(0, 20)}…), соберите его: bash site/make-zh-font.sh`);
  /* шрифты прошлой сборки в той же папке */
  for (const f of fs.readdirSync(path.resolve(out, 'fonts'))) if (/-[0-9a-f]{8}\.woff2$/.test(f) && !fonts.has('fonts/' + f)) fs.rmSync(path.resolve(out, 'fonts', f));
}
/* Китайские знаки переводов, которых ещё нет в шрифте */
function newChars() {
  const have = fs.existsSync(at('fonts/zh-chars.txt')) ? read('fonts/zh-chars.txt') : '';
  return [...zhChars()].filter((c) => !have.includes(c)).join('');
}
module.exports = { TEXTS, PICTURES, themeFor, read, newChars };

if (require.main === module) {
  const args = process.argv.slice(2), only = args.filter((a) => a.startsWith('--only=')).flatMap((a) => a.slice(7).split(',')), [cfgFile, out] = args.filter((a) => !a.startsWith('--'));
  try {
    if (!cfgFile || !out) fail('node site/build.cjs настройки.json папка [--only=index.html]');
    for (const to of only) if (!PAGES[to]) fail(`нет страницы ${to}, есть ${Object.keys(PAGES).join(', ')}`);
    build(cfgFile, out, only.length ? only : Object.keys(PAGES));
  } catch (e) { console.error(e.plain ? 'Сборка остановлена: ' + e.message : e); process.exit(1); }
}
