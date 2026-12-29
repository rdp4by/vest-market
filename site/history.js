/* Страница «История» в двух видах: покупки адреса с полученными по ним порциями (#history) и его продажи (#sales).
 * Суммы знает сам рынок, они верны всегда. Дату, цену и комиссию каждой операции показывает поиск по транзакциям, а он есть не у всех узлов и помнит
 * не всё. Поэтому найденное сверяем с суммами рынка: чего не хватило, идёт одной строкой без даты, а нашлось лишнее - поиску не верим. */
(function () {
  'use strict';
  if (!App.S) return; // страница открыта внутри чужой, каркас её уже закрыл
  const { $, S, cfg, net, put } = App, C = VestCore, M = VestMarket;
  const ROWS = 10;            // строк в таблице, пока её не раскрыли
  const WAIT = 2000;          // не всё нашлось - ищем снова через 2, 8, 18 с и дальше всё реже: узел мог отстать от блока
  const PATIENCE = 3;         // после стольких поисков показываем то, что есть

  let side = 'buys';          // что показываем: 'buys' - покупки и порции, 'sales' - продажи
  let back = '';              // с какой страницы пришли
  let found;                  // что показал поиск: {buys, pays, sales}
  let job = {};               // последний поиск: {key, tries, at, busy}
  let hunting = false;        // ещё ищем
  const whole = new Set();    // таблицы, раскрытые целиком
  let several = false;        // на рынке не один майнер

  const sum = (list, f) => list.reduce((s, x) => s + f(x), 0n);
  const newest = (list) => list.sort((a, b) => (b.time || 0) - (a.time || 0) || (a.key < b.key ? -1 : 1)); // в одном блоке - по хешу: ответы узлов приходят вразнобой
  const cost = (x) => x.paid ?? x.price + x.fee;
  /* Какие из найденных операций относятся к награде, сколько GNK в одной и сколько их всего по счёту рынка */
  const KIND = {
    buys: [(x, p) => x.slotId === p.slotId, cost, (p) => p.paid],
    pays: [(x, p) => x.vault === p.slot.vault, (x) => x.amount, (p) => p.received],
    sales: [(x, s) => x.slotId === s.id, (x) => x.price, (s) => s.proceeds],
  };
  function count(kind, p) {
    const [fits, worth, total] = KIND[kind], list = found[kind].filter((x) => fits(x, p)), all = total(p);
    return { list, all, lack: all - sum(list, worth) };
  }
  /* Операции награды; rest(сколько не хватает, что нашли) - строка на недостающее */
  function checked(kind, p, rest) {
    const { list, all, lack } = count(kind, p);
    if (!lack || (hunting && lack > 0n)) return list;
    return lack > 0n ? [...list, rest(lack, list)] : [rest(all, [])];
  }

  /* Ищем только то, что не сошлось. key меняется вместе с суммами: случилось новое - терпение сначала */
  async function look(who, gaps, key) {
    if (job.key !== key) job = { key, tries: 0, at: 0 };
    const my = job; if (my.busy || Date.now() < my.at + WAIT * my.tries ** 2) return;
    my.busy = true; my.tries++;
    const deals = async (kind, as) => { const list = gaps[kind].length && await net.deals(who, as); if (list && my === job) { found[kind] = list; App.draw(); } };
    /* порции могли приходить и на другой адрес, если его назначили */
    const queue = gaps.pays.flatMap((p) => [...new Set([who, p.recipient])].map((to) => [p.slot.vault, to]));
    const got = [], pays = async () => { for (let x; my === job && (x = queue.shift());) { const [vault, to] = x, list = await net.payouts(vault, to); if (list) got.push([vault, to, list]); } };
    await Promise.allSettled([deals('buys', 'buyer'), deals('sales', 'miner'), pays(), pays()]); // узлы держат немного запросов сразу
    my.busy = false; my.at = Date.now(); if (my !== job) return;
    /* все порции разом: у одного «Забрать» из многих наград сумма сразу полная */
    for (const [vault, to, list] of got) found.pays = found.pays.filter((y) => y.vault !== vault || y.to !== to).concat(list);
    App.draw(); setTimeout(() => { if (my === job) App.draw(); }, WAIT * my.tries ** 2 + 50);
  }

  /* ---------- показ ---------- */
  function draw() {
    several = new Set((S.slots || []).map((s) => s.miner)).size > 1;
    const slots = new Map((S.slots || []).map((s) => [s.id, s])), ready = !!(S.key && S.slots && S.me), me = S.key && S.key.address;
    const mine = ready ? S.me.positions.filter((p) => slots.has(p.slotId)).map((p) => ({ ...p, slot: slots.get(p.slotId) })) : [], sold = ready ? S.slots.filter((s) => s.miner === me && s.proceeds) : [];
    const paid = sum(mine, (p) => p.paid), got = sum(mine, (p) => p.received), earned = sum(sold, (s) => s.proceeds), ripe = sum(mine, (p) => p.claimable);
    const shop = side === 'buys';
    const gaps = { buys: shop ? mine.filter((p) => count('buys', p).lack) : [], pays: shop ? mine.filter((p) => count('pays', p).lack) : [], sales: shop ? [] : sold.filter((s) => count('sales', s).lack) }, full = !gaps.buys.length && !gaps.pays.length && !gaps.sales.length;
    if (!full) look(me, gaps, [me, side, paid, got, earned].join());
    hunting = !full && (job.tries < PATIENCE || (job.tries === PATIENCE && job.busy));

    const buys = !shop ? [] : newest(mine.flatMap((p) => checked('buys', p, (rest, list) => ({ paid: rest, shares: p.shares - list.reduce((n, x) => n + x.shares, 0) })).map((x) => ({ ...x, of: x, key: (x.hash || '') + p.slotId, slot: p.slot }))));
    const sales = shop ? [] : newest(sold.flatMap((s) => checked('sales', s, (price) => ({ price })).map((x) => ({ ...x, of: x, key: (x.hash || '') + s.id, slot: s }))));
    const pays = shop ? portions(mine, me) : [];

    const row = App.row, counted = new Set(buys.map((x) => x.hash)), network = sum([...buys, ...pays.filter((x) => !counted.has(x.hash))], (x) => x.network || 0n); /* покупка и вывод бывают одной транзакцией */
    App.text('hTitle', shop ? 'История покупок' : 'История продаж');
    $('hRows').replaceChildren(...!shop ? (sold.length ? [row('Получено от продаж', App.gnk(earned))] : []) : !mine.length ? [] : [row('Заплачено за покупки', spent(paid) + '\u00a0GNK'), row('Комиссии сети', hunting ? '…' : full ? spent(network) + '\u00a0GNK' : '—'), row('Получено порциями', App.gnk(got)),
      ...ripe ? [row('Накопилось', App.gnk(ripe))] : [], row('Придёт порциями', App.gnk(sum(mine, coming)))]);
    App.text('hNote', !me ? '' : !ready ? 'Загружаю…' : shop && !mine.length ? 'Покупок пока нет' : !shop && !sold.length ? 'Продаж пока нет' : full || hunting ? '' : 'Узлы сети показали не все транзакции. Суммы верны'); App.show('hNote', !!$('hNote').textContent);
    App.button('hGo', ''); App.show('hGo', !me);
    $('hBack').href = '#' + (back || (shop ? 'buyer' : 'miner'));
    list('hBuys', BUYS, buys, shop && mine.length); list('hPays', PAYS, pays, shop && got); list('hSales', SALES, sales, !shop && sold.length);
  }
  /* Одно нажатие «Забрать» - одна строка, сколько бы наград в нём ни было. Порции раздаёт и бот автора рынка, тогда за вывод платит он */
  function portions(mine, me) {
    const rows = new Map();
    for (const p of mine) for (const x of checked('pays', p, (amount) => ({ amount }))) {
      const key = x.hash || p.slotId, r = rows.get(key) || { of: x, key, hash: x.hash, time: x.time, amount: 0n, slots: [], network: x.hash && (x.fee.by === me ? x.fee.sum : 0n) };
      r.amount += x.amount; if (!r.slots.includes(p.slot)) r.slots.push(p.slot); rows.set(key, r);
    }
    return newest([...rows.values()]);
  }
  function list(id, columns, rows, on) {
    const all = whole.has(id);
    App.show(id, !!on);
    App.table(id + 'List', columns, all ? rows : rows.slice(0, ROWS), on ? 'Загружаю…' : '');
    App.show(id + 'All', rows.length > ROWS); App.button(id + 'All', all ? 'Свернуть' : put('Показать все {n}', { n: rows.length }));
    $(id + 'All').onclick = () => { if (all) whole.delete(id); else whole.add(id); draw(); if (all) $(id).scrollIntoView(); };
  }

  /* ---------- ячейки ---------- */
  const coming = (x) => M.nominal(x.slot.locked, x.shares);
  const two = (value, more) => App.el('span', { class: 'hTwo' }, value, more ? App.el('small', {}, more) : null);
  const link = (href, name, title) => App.el('a', { href, title, target: '_blank', rel: 'noopener' }, name);
  /* Дата и время - по часам читателя. Год пишем, только когда без него не понять */
  const local = (t, o) => C.date(t, { timeZone: undefined, ...o }), clock = (t) => new Date(t).toTimeString().slice(0, 5);
  const when = (x) => two(link(cfg.explorer.tx + x.hash, local(x.time, { day: 'numeric', month: 'long', ...(Date.now() - x.time > 300 * 864e5 && { year: 'numeric' }) })), clock(x.time));
  /* Адрес - как на странице покупателя: только когда майнеров на рынке несколько */
  const reward = (slot) => App.el('span', { class: 'bName' }, put('эпоха {n}', { n: slot.epoch }), several && slot.miner !== S.key.address ? App.el('small', { title: slot.miner }, App.short(slot.miner)) : null);
  function rewards(slots) {
    const epochs = [...new Set(slots.map((s) => s.epoch))].sort((a, b) => a - b);
    return slots.length === 1 ? reward(slots[0]) : put(epochs.length > 1 ? 'эпохи {list}' : 'эпоха {n}', { list: App.list(epochs), n: epochs[0] });
  }
  /* День последней порции - по расписанию ящика; пока оно в пути, места под день нет */
  function last(slot) {
    const flows = App.schedule(slot.vault), i = flows ? M.withFlows(slot, flows).flows.findLastIndex((x) => x > 0n) : -1;
    return i < 0 ? '' : put('до {day}', { day: App.day(i + S.epoch.toUnlock / S.epoch.len) });
  }
  const known = (x, f) => x.hash ? f(x) : '—';
  /* Уже уплаченное - до ближайшей сотой: округляй мы вверх, как перед подписью, столбец не сошёлся бы с числом наверху */
  const spent = (v) => { const d = v < C.UNIT / 100n ? 4 : 2; return C.formatGnk(v + 10n ** BigInt(9 - d) / 2n, d); };

  /* Ссылки живут от показа к показу: новая на том же месте сбрасывала бы фокус */
  const WHEN = { name: 'Когда', cell: (x) => known(x, () => x.of.when ??= when(x)) };
  const OFF = { name: 'Скидка', cell: (x) => known(x, () => App.pct(M.discount(x.rate, x.n) * 100)) };
  const NETWORK = { name: 'Комиссия сети, GNK', num: true, cell: (x) => known(x, () => spent(x.network)) };
  const BUYS = [WHEN,
    { name: 'Награда', cell: (x) => reward(x.slot) },
    { name: 'Куплено (V)GNK', num: true, cell: (x) => known(x, () => C.formatGnk(x.nominal)) },
    OFF,
    { name: 'Заплачено GNK', num: true, cell: (x) => two(spent(cost(x)), x.hash ? put(x.site ? 'из них рынку {a}, другому сайту {b}' : 'из них рынку {a}', { a: spent(x.fee - x.site), b: spent(x.site) }) : '') },
    NETWORK,
    { name: 'Придёт порциями GNK', num: true, cell: (x) => coming(x) ? two(C.formatGnk(coming(x)), last(x.slot)) : '0' },
  ];
  const PAYS = [WHEN,
    { name: 'Награда', cell: (x) => rewards(x.slots) },
    { name: 'Получено GNK', num: true, cell: (x) => C.formatGnk(x.amount) },
    NETWORK,
  ];
  const SALES = [WHEN,
    { name: 'Награда', cell: (x) => reward(x.slot) },
    { name: 'Продано (V)GNK', num: true, cell: (x) => known(x, () => C.formatGnk(x.nominal)) },
    OFF,
    { name: 'Получено GNK', num: true, cell: (x) => C.formatGnk(x.price) },
    { name: 'Покупатель', cell: (x) => known(x, () => x.of.who ??= link(cfg.explorer.address + x.buyer, App.short(x.buyer), x.buyer)) },
  ];

  const clear = () => { found = { buys: [], pays: [], sales: [] }; job = {}; };
  clear();
  $('hGo').onclick = () => App.connect('hSay');
  /* одна страница под двумя адресами: со страницы покупателя - покупки, со страницы майнера - продажи */
  const view = (which) => ({ draw() { side = which; draw(); }, enter(was) { side = which; back = was === 'buyer' || was === 'miner' ? was : ''; whole.clear(); job = {}; }, reset() { clear(); whole.clear(); App.say('hSay', ''); } });
  App.role('history', view('buys')); App.role('sales', view('sales'));
})();
