/* Числа и картинки страницы вопросов: на месте <!--CALC:имя--> в faq.html.
 * Считает VestMarket, тот же код, что и в приложении: ответ на странице не расходится с кнопкой. Расход сети - из cfg.gas.
 * Каждая функция: (VestMarket, cfg) => html сразу на языке cfg.lang. Её надписи - в .head, переводы - в words/faq.json, {a} - место числа.
 * Подставляет их build.cjs. */
'use strict';
const { dictionary } = require('./i18n.cjs'), art = require('./art.js');

const UNIT = 1000000000n;
/* Пример на всей странице один: скидка 10 %, покупка на 100 GNK */
const DISCOUNT = 0.1, SPEND = 100;

/* ---------- запись чисел и слов ---------- */
const lang = (cfg) => cfg.lang || 'ru';
/* запятая тысяч - кодом: иначе сборка примет её за русскую десятичную */
const group = (cfg, whole) => whole.replace(/\B(?=(\d{3})+$)/g, lang(cfg) === 'ru' ? '\u00a0' : '&#44;');
const num = (cfg, x, digits) => { const [whole, part] = x.toFixed(digits).split('.'); return group(cfg, whole) + (part ? (lang(cfg) === 'ru' ? ',' : '.') + part : ''); };
const short = (cfg, x, digits) => num(cfg, Number(x.toFixed(digits)), (String(Number(x.toFixed(digits))).split('.')[1] || '').length);
/* 44 %, 1,5 %, 0,06 %: у малых долей важны знаки после запятой */
const percent = (cfg, x) => short(cfg, x, x >= 2 ? 0 : x >= 0.1 ? 1 : 2) + (lang(cfg) === 'ru' ? '\u00a0%' : '%');
const gnk = (v) => Number(v) / 1e9;
function say(cfg, text, values = {}) {
  let to = text;
  if (lang(cfg) !== 'ru') {
    const pair = dictionary().all[text];
    if (!pair) throw new Error('faq-calc.cjs: нет перевода: ' + text);
    to = pair[lang(cfg) === 'en' ? 0 : 1];
  }
  /* число не отрывается от своей единицы, тире не начинает строку, «кто-то» не рвётся */
  return to.replace(/\{(\w+)\}/g, (_, k) => values[k]).replace(/(\d) (?=GNK|\(V\)GNK|эпох|epochs)/g, '$1\u00a0').replace(/ — /g, '\u00a0— ').replace('кто-то', 'кто-\u2060то');
}

/* ---------- счёт ---------- */
/* Комиссия сети за один вызов. Вверх до сотых, как на кнопках приложения. */
const fee = (M, cfg, call) => num(cfg, Math.ceil(Number(M.about(call, 1, cfg)) / 1e7) / 100, 2);
const rate = (M, cfg) => M.rateFor(DISCOUNT, cfg.vesting);
/* Покупка на spend GNK сразу после открытия продажи, у одного предложения. Награда взята большой, чтобы её хватило на любую строку таблицы. */
function purchase(M, cfg, spend) {
  const slot = { id: 1, epoch: 1, opened: 2, forSale: true, free: 1000000, rate: rate(M, cfg), locked: 2000n * UNIT, n: cfg.vesting };
  const plan = M.plan(M.offers([slot], null, cfg), { spend: BigInt(spend) * UNIT }, cfg);
  if (plan.picks.length !== 1 || plan.short) throw new Error(`faq-calc.cjs: покупка на ${spend} GNK не посчиталась`);
  return plan;
}
/* Сколько набегает на такой покупке за столько-то дней */
const grown = (M, cfg, days) => gnk(purchase(M, cfg, SPEND).nominal) / cfg.vesting * days * 24 / cfg.epochHours;

/* ---------- что стоит на странице ---------- */
const CALC = {};
const add = (name, head, f) => { CALC[name] = Object.assign(f, { head }); };

/* Куда уходят 100 GNK */
add('bill', ['майнеру', 'автору контракта', 'этому сайту'], (M, cfg) => {
  const { price, fee: market } = purchase(M, cfg, SPEND).picks[0];
  return [price, market, 0n].map((v, i) => `<li><b>${short(cfg, gnk(v), 1)} <small>GNK</small></b><span>${say(cfg, CALC.bill.head[i])}</span></li>`).join('');
});

/* Шкала из 180 лучей, светится один */
add('dial', [], (M, cfg) => {
  const lit = Math.floor(cfg.vesting / 2), rays = Array.from({ length: cfg.vesting }, (_, i) => i === lit ? { h: 1, c: 'one' } : { h: 0.62, c: 'rest' });
  return `<svg viewBox="8 8 624 346" aria-hidden="true">${art.dialRays(rays)}<text x="320" y="312">1/${cfg.vesting}</text></svg>`;
});
add('portion', ['Купили {a} (V)GNK — за эпоху готово {b} GNK.'], (M, cfg) => {
  const { nominal } = purchase(M, cfg, SPEND);
  return say(cfg, CALC.portion.head[0], { a: short(cfg, gnk(nominal), 0), b: num(cfg, gnk(nominal) / cfg.vesting, 2) });
});

/* Комиссия сети */
add('feeQuestion', ['Почему комиссия сети {a} GNK, если перевод почти бесплатный?'], (M, cfg) => say(cfg, CALC.feeQuestion.head[0], { a: fee(M, cfg, 'buy') }));
add('fees', ['Покупка из одной награды стоит около {a} GNK, вывод около {b} GNK, какой бы ни была сумма. Наград несколько — сеть берёт за каждую.'], (M, cfg) => say(cfg, CALC.fees.head[0], { a: fee(M, cfg, 'buy'), b: fee(M, cfg, 'claim') }));
add('feeBuy', [], (M, cfg) => fee(M, cfg, 'buy'));
add('feeClaim', [], (M, cfg) => fee(M, cfg, 'claim'));

/* С какой суммы есть смысл покупать. Прибыль и годовые - если забирать раз в столько эпох, сколько выгоднее всего. */
const every = (cfg, p) => Math.round(cfg.vesting / p.times.length);
add('amounts', ['эпох'], (M, cfg) => [10, 50, 100, 500, 1000].map((spend) => {
  const p = purchase(M, cfg, spend), profit = gnk(p.profit);
  return `<tr><td>${num(cfg, spend, 0)} <small>GNK</small></td><td>${num(cfg, every(cfg, p), 0)} <small>${say(cfg, CALC.amounts.head[0])}</small></td><td>${profit < 0 ? '\u2212' : '+'}${num(cfg, Math.abs(profit), 1)}</td><td>${percent(cfg, p.apr)}</td></tr>`;
}).join(''));

/* Как часто забирать: комиссия одна и та же, а набежавшее растёт. Оранжевый кусок на обеих полосах одной длины. */
const part = (M, cfg, days) => gnk(M.about('claim', 1, cfg)) / grown(M, cfg, days) * 100;
add('often', ['Каждый вывод стоит около {a} GNK: при покупке на {b} GNK это {c} от того, что набежало за неделю, и {d} от того, что набежало за месяц.'], (M, cfg) =>
  say(cfg, CALC.often.head[0], { a: fee(M, cfg, 'claim'), b: SPEND, c: percent(cfg, part(M, cfg, 7)), d: percent(cfg, part(M, cfg, 30)) }));
add('bars', ['за неделю', 'за месяц'], (M, cfg) => [7, 30].map((days, i) =>
  `<span>${say(cfg, CALC.bars.head[i])}</span><i style="width:${(days / 30 * 100).toFixed(2)}%"><u style="width:${part(M, cfg, days).toFixed(2)}%"></u></i><b>${percent(cfg, part(M, cfg, days))}</b>`).join(''));

add('pace', ['Больше всего годовых: при покупке на {a} GNK — раз в {b} эпох, на {c} GNK — раз в {d}. Больше всего GNK — один вывод в конце.'], (M, cfg) => {
  const [a, c] = [100, 1000];
  return say(cfg, CALC.pace.head[0], { a: num(cfg, a, 0), b: every(cfg, purchase(M, cfg, a)), c: num(cfg, c, 0), d: every(cfg, purchase(M, cfg, c)) });
});

/* Скидка по времени */
const MOMENTS = [180, 90, 10];
const discounts = (M, cfg) => MOMENTS.map((n) => percent(cfg, M.discount(rate(M, cfg), n) * 100));
add('discounts', ['Осталось 180 эпох — {a}, 90 эпох — {b}, 10 эпох — {c}.'], (M, cfg) => {
  const [a, b, c] = discounts(M, cfg);
  return say(cfg, CALC.discounts.head[0], { a, b, c });
});
add('wedge', ['180 эпох', '90 эпох', '10 эпох'], (M, cfg) => {
  const n = cfg.vesting, r = rate(M, cfg), full = M.discount(r, n), H = 200;
  const bars = Array.from({ length: n }, (_, i) => { const h = M.discount(r, n - i) / full * H; return `<rect x="${i * 4}" y="${(H - h).toFixed(2)}" width="3" height="${h.toFixed(2)}"${MOMENTS.includes(n - i) ? ' class="on"' : ''}/>`; }).join('');
  /* последняя подпись стоит у правого края, над более высокими полосами */
  const marks = discounts(M, cfg).map((text, i) => `<b style="--x:${((n - MOMENTS[i]) / n * 100).toFixed(2)}%;--y:${Math.max(20, M.discount(r, MOMENTS[i]) / full * 100).toFixed(2)}%">${text}</b>`).join('');
  return `<div class="plot"><svg viewBox="0 0 ${n * 4 - 1} ${H}" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>${marks}</div><p>${CALC.wedge.head.map((t) => `<span>${say(cfg, t)}</span>`).join('')}</p>`;
});

/* Майнеру: сколько сразу за 1 (V)GNK */
add('price', [], (M, cfg) => num(cfg, 1 - M.discount(rate(M, cfg), cfg.vesting), 2));
add('gets', ['При скидке 10 % — {a} GNK за каждый (V)GNK, в той же транзакции, в которой кто-то купил.'], (M, cfg) => say(cfg, CALC.gets.head[0], { a: CALC.price(M, cfg) }));
/* Забрать без всякого сайта. Номер слота и имя ключа человек подставляет сам: с самими словами SLOT и KEY программа ничего не отправит. */
add('claim', [], (M, cfg) => {
  const fees = M.about('claim', 1, cfg);
  const ask = ['inferenced query wasm contract-state smart \\\n' + cfg.market.address, `'{"positions":{"holder":"<b>ADDRESS</b>","limit":100}}'`, `--node ${cfg.rpc}`].join(' \\\n  ');
  return ask + '\n\n' + ['inferenced tx wasm execute \\\n' + cfg.market.address, `'{"claim":{"slot_id":<b>SLOT</b>}}'`, '--from <b>KEY</b>', '--keyring-backend file', `--gas ${fees / BigInt(cfg.gas.wasmPrice)}`,
    `--fees ${fees}${cfg.market.config.denom}`, `--chain-id ${cfg.chainId}`, `--node ${cfg.rpc}`].join(' \\\n  ');
});

/* Купленное и выставленное раньше лежит на прежнем рынке: у него свой адрес, нынешний о нём не знает */
add('former', ['Этот сайт работает с двумя рынками. Повторите команды с адресом прежнего: {a}'], (M, cfg) => say(cfg, CALC.former.head[0], { a: `<b>${cfg.earlier[0].address}</b>` }));

module.exports = CALC;
