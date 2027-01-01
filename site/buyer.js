/* Роль «Покупатель»: форма покупки, мои покупки, все предложения.
 * Что даёт каркас - в начале app.js, счёт денег - в market.js, порции берутся из расписания ящика: срок по счёту контракта бывает не настоящим. */
(function () {
  'use strict';
  if (!App.S) return; // страница открыта внутри чужой, каркас её уже закрыл
  const { $, S, cfg, net, put } = App, C = VestCore, M = VestMarket, CENT = C.UNIT / 100n;
  const most = (...kinds) => Math.floor(cfg.gas.max / kinds.reduce((sum, k) => sum + cfg.gas.limit[k][0], 0)); // больше наград в одну транзакцию не помещается
  const MOST_CLAIMS = most('claim'), MOST_RETURNS = most('claim', 'set_delivery');
  const PHONE = matchMedia('(max-width:820px)');

  let by = 'bSpend';   // поле, в котором пишут; второе считается
  let picked = null;   // номер выбранной награды; null - режим «Авто», подбор из всех
  let more = false;    // форма открыта поверх покупок
  let all = false;     // таблица предложений раскрыта целиком
  let several = false; // на рынке не один майнер
  let pool = [];       // из чего подбираем
  let waiting = true;  // подбирать пока не из чего: ответ сети ещё идёт
  let plan = null;     // покупка, которую видит человек; null - купить нельзя
  let worth = [];      // покупки, из которых есть смысл забирать
  let scale = null;    // ползунок суммы: края и остановки (M.scale)
  let scaled = '';     // из чего они посчитаны
  let own = null;      // сколько даёт «Всё»; null - не хватит и на наименьшую покупку (M.afford)
  let held = null;     // ручку ползунка держат: {moved - сдвинули, told - за это время сайт сам сменил режим}

  /* ---------- мелочи ---------- */
  const sum = (list, f) => list.reduce((s, x) => s + f(x), 0n);
  /* Сколько человек отдаёт - вверх до сотых: на экране не меньше, чем спишется */
  const cost = (v) => C.formatGnk(v + CENT - 1n, 2);
  /* В поле - без запятых между тысячами: с ними английское число нельзя дописать */
  const field = (s) => cfg.lang === 'ru' ? s : s.replace(/,/g, '');
  /* День, когда придёт порция i. Нулевая - ближайшая, до неё toUnlock блоков. */
  const dayOf = (i) => App.day(i + S.epoch.toUnlock / S.epoch.len);

  /* ---------- порции ---------- */
  /* Контракт помнит один срок на всю награду и считает её порции равными. Как они придут на самом деле, знает только расписание ящика (flows).
   * Купить без него нельзя. А в таблице, пока оно в пути, ровной по полям слота награде хватает счёта контракта. */
  const even = (slot) => slot.end === slot.opened + cfg.vesting && slot.opened - slot.epoch <= 2 && !slot.extra;
  const asked = new Set();
  const ask = (slot) => { asked.add(slot.vault); App.schedule(slot.vault); };
  const askNext = (slots) => slots.filter((s) => s.locked && !s.flows).slice(0, 3).forEach(ask); // по три: узлы не любят много запросов сразу
  function real(slot) {
    if (!even(slot)) ask(slot);
    /* Порция эпохи уже пришла, а номер её ещё прежний: показываем цену для n - 1, по которой и будем платить (orders) */
    const s = S.epoch.window ? { ...slot, n: Math.max(1, slot.n - 1) } : slot, list = App.schedule(s.vault, asked.has(s.vault)); // их могла уже спросить страница майнера
    return list && list.length ? M.withFlows(s, list) : s;
  }
  const known = (slot) => !!slot.flows || even(slot);
  /* Номер последней порции; -1 - ждать больше нечего */
  const lastIn = (flows) => flows.findLastIndex((x) => x > 0n);
  const lastOf = (slot) => slot.flows ? lastIn(slot.flows) : slot.n - 1;

  /* ---------- показ ---------- */
  function draw() {
    const me = S.key && S.key.address, mine = purchases(), onSale = (S.slots || []).filter((s) => !s.old && s.opened != null && s.forSale && s.free && s.locked);
    const offers = M.offers(onSale.map(real), null, cfg).sort((a, b) => known(b) - known(a)); // чью доходность ещё не знаем - в конец
    const active = mine.some((p) => p.coming || pays(p)), form = more || !active;
    const chosen = offers.find((o) => o.id === picked);
    if (picked && S.slots && !S.busy && !(chosen && chosen.miner !== me)) {
      picked = null; if (held) held.told = true;
      App.say('bSay', chosen ? 'Свою награду купить нельзя. Снова включён режим «Авто»' : 'Выбранная награда больше не продаётся. Снова включён режим «Авто»');
    }
    const others = offers.filter((o) => o.miner !== me), ready = others.filter(known), good = ready.filter((o) => o.apr > 0);
    pool = picked ? ready.filter((o) => o.id === picked) : good.length ? good : ready; // убыточное - только если выбрали его или другого нет
    waiting = !S.slots || !pool.length && others.length > 0;
    plan = null;
    several = new Set(S.slots && S.slots.map((s) => s.miner)).size > 1;
    App.show('bForm', form); App.show('bHave', !form); App.show('bBack', active);
    if (form) drawForm(offers); else drawHave(mine);
    const listed = active ? !form && mine.length > 1 : mine.length > 0; /* всё получено - таблица остаётся, иначе покупка пропала бы с глаз */
    App.wide('bMine', listed);
    App.table('bMineList', MINE, listed ? mine : [], 'Загружаю…');
    drawOffers(offers, me);
  }

  function drawForm(offers) {
    const [best] = M.usual(pool), typed = $(by).value.trim(), want = C.parseGnk(typed), other = by === 'bSpend' ? 'bGet' : 'bSpend';
    const found = want && best ? M.plan(pool, by === 'bSpend' ? { spend: want } : { nominal: want }, cfg) : null;
    const why = reason(offers, typed, want, found), seen = plan = found && !miss(found, want) ? found : null;
    /* Шкала и срок - по порциям этой покупки, а пока суммы нет - лучшего предложения. wait - расписание ещё в пути, и сказать пока нечего */
    const from = seen ? seen.picks.map((p) => p.slot) : best ? [best] : [], wait = waiting || !from.every((s) => s.flows);
    from.forEach(ask);
    const flows = seen ? seen.flows : best ? M.portions(best, best.free) : [], last = lastIn(flows);
    App.rays('bRays', wait ? Array(cfg.vesting).fill({ h: 0.5 }) : beams(flows));
    const none = !best && !waiting; // покупать нечего: вместо чисел - причина
    App.big('bBig', wait ? '…' : seen ? App.pct(seen.apr) : !best ? '' : best.apr > 0 ? put('до {x}', { x: App.pct(best.apr) }) : picked ? App.pct(best.apr) : '');
    App.text('bUnder', none ? why : wait || seen || picked || best.apr > 0 ? 'годовых после комиссий' : 'Выгодных предложений сейчас нет');
    App.text('bFrom', best ? 'Сегодня' : ''); App.text('bEnd', !best ? '' : wait ? '…' : dayOf(last));

    /* Режим виден всегда: «Авто» делит сумму между предложениями сам, вручную берут одно */
    App.show('bMode', !none);
    for (const [id, on] of [['bAuto', !picked], ['bOwn', !!picked]]) { $(id).setAttribute('aria-pressed', on); $(id).disabled = S.busy; }
    $('bSpend').readOnly = $('bGet').readOnly = S.busy; // что подписывают, то и на экране
    $(other).value = !seen ? '' : field(by === 'bSpend' ? C.formatGnk(seen.nominal) : cost(seen.spend));
    drawSlide(by === 'bSpend' || !found ? want : miss(found, want) > 0 && full(found) ? M.largest(pool, cfg) : found.spend); // просят больше, чем есть, - ручка справа, меньше наименьшей покупки - слева
    App.show('bPurse', !!S.key);
    App.text('bBalance', S.me ? put('На кошельке {x}', { x: App.gnk(S.me.balance) }) : '');
    App.show('bMax', own != null);
    App.text('bTerm', !best ? '' : wait ? '…' : put(C.plural(last + 1, 'за {n} эпоху, до {day}', 'за {n} эпохи, до {day}', 'за {n} эпох, до {day}'), { n: last + 1, day: dayOf(last) }));
    App.show('bFinal', !!best);

    const n = seen ? seen.picks.length : 0, off = seen ? 1 - Number(seen.spend - seen.fee) / Number(seen.nominal) : best ? M.discount(best.rate, best.n) : null;
    $('bRows').replaceChildren(...none ? [] : [
      App.row(n > 1 ? put('Из {n} наград', { n }) : 'Из награды', App.el('span', {}, best && (n || picked) ? epochsOf(from) : '—')),
      App.row('Скидка', off == null ? '—' : App.pct(off * 100)),
      App.row('Комиссия рынка, уже в сумме', seen ? App.fee(seen.fee) : '—'),
      App.row('Забирать выгоднее', seen ? pace(seen) : '—'),
      App.row('Комиссия сети, с выводами', seen ? '≈\u00a0' + App.fee(seen.network) : '—'),
      App.row('Прибыль', seen ? '≈\u00a0' + App.plus(seen.profit) : '—')]);
    if (seen && seen.profit <= 0n) $('bRows').lastChild.className = 'bad'; // слова об убытке стоят под кнопкой, в низком окне их не видно
    const to = seen && S.me ? route(seen.picks, S.me.positions, S.key.address) : null;
    if (to) $('bRows').append(App.row('Порции придут на', App.el('span', { class: 'bTo' }, put(to.all ? 'другой адрес, {to}' : 'ваш адрес, но {y} — на другой, {to}', to))));
    /* Подбор бывает на 1 % меньше набранного: тогда сумма стоит на самой кнопке */
    const less = seen && (want - (by === 'bSpend' ? seen.spend : seen.nominal)) * 500n > want;
    App.button('bGo', why || (!less ? 'Купить' : by === 'bSpend' ? put('Купить за {x} GNK', { x: cost(seen.spend) }) : put('Купить {x}', { x: App.vgnk(seen.nominal) })), !why);
    /* Без кошелька кнопка зовёт его подключить, поэтому причина стоит под ней */
    const note = why ? (!S.key && typed ? why : '') : seen.profit <= 0n ? costly(seen) : '';
    App.text('bNote', note); App.show('bNote', !!note);
  }
  /* Ползунок - линия под суммой. Края и остановки считаем заново, только когда изменились предложения или остаток. Пока ручку держат, шкала под ней
   * прежняя: иначе сдвиг на точку менял бы сумму в разы */
  function drawSlide(spend) {
    const slide = $('bSlide'), balance = S.me && S.me.balance, now = [balance, ...pool.flatMap((o) => [o.id, o.locked, o.n, o.rate, o.free, !!o.flows])].join();
    if (now !== scaled && !held) { scaled = now; own = M.afford(pool, cfg, balance); scale = pool.length ? M.scale(pool, cfg, own) : null; if (scale) slide.max = scale.count; }
    App.show('bSlide', !!scale); slide.disabled = S.busy;
    if (scale) { slide.value = scale.of(spend); slide.style.setProperty('--r', slide.value / scale.count); slide.setAttribute('aria-valuetext', App.gnk(spend || 0n)); }
  }
  /* Как часто забирать, чтобы вышли показанные годовые */
  function pace({ times, flows }) {
    const n = Math.round((lastIn(flows) + 1) / times.length);
    return times.length < 2 ? 'один раз в конце' : n < 2 ? 'каждую эпоху' : put(C.plural(n, 'раз в {n} эпоху', 'раз в {n} эпохи', 'раз в {n} эпох'), { n });
  }
  /* Насколько подбор не тот, что просили: 1 - меньше, -1 - больше, 0 - тот */
  function miss(found, want) {
    if (!found.picks.length) return 1; // 0,01 GNK ближе к нулю, чем CENT, но купить тут нечего
    const got = by === 'bSpend' ? found.spend : found.nominal;
    return got + CENT < want && got * 100n < want * 99n ? 1 : got * 100n > want * 101n ? -1 : 0; // CENT: названное на кнопке округлено вверх до сотой
  }
  /* Больше этого не купить: рынок кончился */
  const full = (found) => found.spend * 100n >= M.largest(pool, cfg) * 99n;
  /* Почему купить нельзя; '' - можно */
  function reason(offers, typed, want, found) {
    if (waiting) return 'Загружаю…';
    if (!pool.length) return offers.length ? 'Свою награду купить нельзя' : 'Сейчас ничего не продаётся';
    if (!typed || want === 0n) return 'Введите сумму';
    if (want == null) return 'Проверьте сумму';
    const n = found.picks.length, off = miss(found, want);
    if (!n || off < 0) { const least = M.smallest(pool, cfg); return put(n && least < found.spend ? 'Ближайшая сумма {x} GNK' : 'Не меньше {x} GNK', { x: cost(n ? found.nominal : least) }); }
    if (off) {
      /* Меньше, чем просили: либо больше не купить, либо остаток суммы меньше наименьшей покупки в остальных наградах */
      return put(!full(found) ? 'Ближайшая сумма {x} GNK' : picked ? 'В этой награде осталось на {x} GNK'
        : n === cfg.maxBuys && n < pool.length ? 'За один раз не больше чем на {x} GNK' : 'В продаже только на {x} GNK', { x: cost(by === 'bGet' ? found.nominal : found.spend) });
    }
    if (!S.key) return '';
    /* Расписание неровной награды ещё в пути: она может оказаться выгоднее */
    if (!picked && offers.some((o) => !even(o) && !App.schedule(o.vault))) return 'Загружаю…';
    if (!S.me || !found.picks.every((p) => p.slot.flows)) return 'Загружаю…';
    if (found.spend > S.me.balance) return 'Не хватает GNK';
    return found.spend + found.reserve > S.me.balance ? 'Не хватает GNK на комиссию сети' : ''; // и на вывод: без GNK порции не забрать
  }
  /* Граница - в том поле, где пишут */
  const costly = (p) => p.breakEven > p.spend ? put('Комиссии больше скидки. Выгодно от {x} GNK', { x: C.formatGnk((by === 'bSpend' ? p.breakEven : M.plan(pool, { spend: p.breakEven }, cfg).nominal) + C.UNIT / 10n - 1n, 1) }) : 'Комиссии больше скидки';
  /* Адрес получения у покупателя один на всю награду. На другом сайте в неё могли вписать чужой, и новая покупка в ней пойдёт туда же.
   * Сколько GNK уйдёт на другой адрес, все ли и куда. null - все порции придут на этот кошелёк. */
  function route(picks, positions, me) {
    const home = (p) => positions.find((x) => x.slotId === p.slot.id)?.recipient || me, away = picks.filter((p) => home(p) !== me);
    return away.length ? { all: away.length === picks.length, y: App.vgnk(sum(away, (p) => p.nominal)), to: App.list(new Set(away.map(home))) } : null;
  }
  /* «эпохи 501», «эпох 501, 500 и других» */
  function epochsOf(slots) {
    const list = [...new Set(slots.map((s) => s.epoch))];
    if (list.length === 1) return put('эпохи {n}', { n: list[0] });
    return list.length > 3 ? put('эпох {list} и других', { list: App.list(list.slice(0, 2)) }) : put('эпох {list}', { list: App.list(list) });
  }
  function beams(flows) {
    const most = flows.reduce((a, x) => Math.max(a, Number(x)), 1);
    return Array.from({ length: Math.max(cfg.vesting, flows.length) }, (_, i) => flows[i] ? { h: Number(flows[i]) / most } : { h: 0.1, c: 'none' });
  }

  /* ---------- мои покупки ---------- */
  /* Вывод дешевле своей комиссии только тратит GNK: такие суммы копятся дальше */
  const pays = (p) => p.claimable > M.about('claim', 1, cfg);
  /* coming - ещё заперто, last - номер последней порции */
  function purchases() {
    if (!S.slots || !S.me) return [];
    const slots = new Map(S.slots.map((s) => [s.id, s]));
    return S.me.positions.filter((p) => slots.has(p.slotId)).map((p) => {
      const slot = real(slots.get(p.slotId));
      return { ...p, key: p.slotId, slot, coming: M.nominal(slot.locked, p.shares), last: slot.locked ? lastOf(slot) : -1 };
    }).sort((a, b) => b.last - a.last || b.slotId - a.slotId);
  }
  const lastDay = (p) => !p.coming ? 'уже пришла' : p.slot.flows ? dayOf(p.last) : '…';
  function drawHave(mine) {
    const ready = sum(mine, (p) => p.claimable), coming = sum(mine, (p) => p.coming), got = sum(mine, (p) => p.received);
    askNext(mine.map((p) => p.slot));
    let most = MOST_CLAIMS; while (most > 1 && M.about('claim', most, cfg) > S.me.balance) most--; /* столько наград, сколько оплатит кошелёк: остальные - следующим нажатием. Сначала то, что придёт самому человеку */
    worth = mine.filter(pays).sort((a, b) => (b.recipient === S.key.address) - (a.recipient === S.key.address) || (b.claimable > a.claimable ? 1 : -1)).slice(0, most);
    /* то, что «Забрать» не тронет: у идущих покупок накопится ещё, у закончившихся - уже нет */
    const take = sum(worth, (p) => p.claimable), left = (on) => sum(mine.filter((p) => !pays(p) && !!p.coming === on), (p) => p.claimable);

    App.rays('bRays', slices([[got, 'got'], [ready, 'ready'], [coming, 'wait']]));
    App.big('bBig', C.formatGnk(worth.length ? sum(mine.filter(pays), (p) => p.claimable) : ready)); App.text('bUnder', worth.length ? 'GNK можно забрать' : 'GNK накопилось');
    App.text('bFrom', ''); App.text('bEnd', lastDay(mine[0]));
    $('bHaveRows').replaceChildren(...[
      App.row('Придёт порциями', App.gnk(coming), 'wait'),
      App.row('Получено порциями', App.gnk(got), 'got'),
      App.row('Последняя порция', lastDay(mine[0])),
      worth.length && left(true) ? App.row('Ещё копится', App.gnk(left(true))) : null,
      worth.length && left(false) ? App.row('Меньше комиссии сети', App.gnk(left(false))) : null,
      worth.length ? App.row('Комиссия сети', '≈\u00a0' + App.fee(M.about('claim', worth.length, cfg))) : null].filter(Boolean));
    App.button('bTake', worth.length ? put('Забрать {x}', { x: App.gnk(take) }) : opens(mine), worth.length > 0);
    const others = [...new Set(mine.map((p) => p.recipient))].filter((a) => a !== S.key.address);
    App.text('bOther', others.length ? put(mine.some((p) => p.recipient === S.key.address) ? 'Часть GNK приходит на другой адрес: {list}' : 'GNK приходят на другой адрес: {list}', { list: App.list(others) }) : ''); App.show('bOther', others.length > 0);
    App.show('bHome', others.length > 0); App.button('bHome', 'Вернуть на мой кошелёк');
  }
  /* Лучи по долям: получено, можно забрать, заперто. Даже малая часть видна хотя бы одним лучом. */
  function slices(parts) {
    const some = parts.filter(([v]) => v), whole = Number(sum(some, ([v]) => v)), list = [];
    let upTo = 0;
    some.forEach(([v, c], i) => {
      upTo += Number(v);
      const end = Math.min(180 - (some.length - 1 - i), Math.max(list.length + 1, Math.round(upTo / whole * 180)));
      while (list.length < end) list.push({ h: c === 'ready' ? 1 : 0.72, c });
    });
    return list;
  }
  /* Забирать пока нечего или дороже, чем накопилось: на закрытой кнопке - когда это изменится */
  function opens(mine) {
    const first = Math.min(...mine.map((p) => M.paysIn(p, cfg)).filter((i) => i > 0)), hours = S.epoch.toUnlock / S.epoch.len * cfg.epochHours;
    if (first === Infinity) return 'Меньше комиссии сети';
    if (first > 1) return put('Забрать можно будет {day}', { day: dayOf(first - 1) });
    return hours < 1.5 ? put('Забрать можно через {n} мин', { n: Math.ceil(hours * 60) }) : put('Забрать можно через {n} ч', { n: Math.round(hours) });
  }

  /* ---------- таблицы ---------- */
  /* Награды одной эпохи бывают у разных майнеров: тогда под номером стоит адрес */
  const nameOf = (slot) => App.el('span', { class: 'bName' }, put('эпоха {n}', { n: slot.epoch }), several ? App.el('small', { title: slot.miner }, App.short(slot.miner)) : null);
  const MINE = [
    { name: 'Награда', cell: (p) => nameOf(p.slot) },
    { name: 'Получено', cell: (p) => put('{a} из {b} GNK', { a: C.formatGnk(p.received), b: C.formatGnk(p.received + p.claimable + p.coming) }) },
    { name: 'Накопилось GNK', cell: (p) => C.formatGnk(p.claimable), num: true },
    { name: 'Последняя порция', cell: lastDay },
  ];
  const OFFERS = [
    { name: 'Награда', cell: nameOf },
    { name: 'Осталось (V)GNK', cell: (o) => C.formatGnk(M.nominal(o.locked, o.free)), num: true },
    { name: 'Скидка', cell: (o) => App.pct(M.discount(o.rate, o.n) * 100) },
    { name: 'Годовых после комиссий', cell: (o) => !o.flows ? '…' : o.apr > 0 ? App.words(put('до {x}', { x: App.pct(o.apr) })) : App.pct(o.apr), num: true },
    { name: 'Последняя порция', cell: (o) => o.flows ? dayOf(lastOf(o)) : '…' },
    { name: '', cell: (o) => [o.take ? App.el('span', {}, put('берём {x}', { x: App.vgnk(o.take.nominal) })) : '',
      o.mine ? 'ваша' : o.id === picked ? { text: 'Убрать выбор', on: () => change(() => { picked = null; }) } : { text: 'Выбрать', on: () => choose(o.id) }] },
  ];
  /* Лучшие сверху. Длинный список свёрнут, но награды из подбора видны всегда. Продавать нечего - нет и таблицы: об этом сказано на шкале и на кнопке. */
  function drawOffers(offers, me) {
    const size = PHONE.matches ? 5 : 10, take = (o) => plan && plan.picks.find((p) => p.slot.id === o.id);
    const rows = offers.map((o) => ({ ...o, key: o.id, take: take(o), on: !!take(o) || o.id === picked, mine: o.miner === me }));
    const main = rows.filter((r, i) => i < size || r.on), shown = all ? rows : main;
    App.wide('bSale', rows.length > 0); askNext(shown); App.table('bOffers', OFFERS, shown, 'Загружаю…');
    App.show('bAll', main.length < rows.length); App.button('bAll', all ? 'Свернуть' : put('Показать все {n}', { n: rows.length }));
  }

  /* ---------- покупка ---------- */
  function buy() {
    const seen = plan, chosen = picked, typed = () => [by, $(by).value].join(), was = typed();
    let pay, get, to;
    App.act({
      id: was,
      where: 'bSay',
      async make() {
        const me = S.key.address, [list, mine] = await Promise.all([orders(seen, me), net.positions(me)]); // сменят счёт, пока узел отвечает, - каркас заметит
        pay = sum(list, (x) => x.pay); get = sum(list, (x) => x.get); to = route(seen.picks.map((p, i) => ({ ...p, nominal: list[i].get })), mine, me);
        return list.map((x) => x.msg);
      },
      what: () => put(!to ? 'купить {get} за {pay} GNK' : to.all ? 'купить {get} за {pay} GNK, порции придут на другой адрес, {to}' : 'купить {get} за {pay} GNK; {y} из них придут на другой адрес, {to}', { get: App.vgnk(get), pay: cost(pay), ...to }),
      done: 'Куплено. Порции копятся каждую эпоху, забирать можно и разом',
      /* команда ждёт до пяти минут: награду из неё могли выкупить, снять или подорожать, и за отказ рынка взяли бы комиссию */
      live(slots) {
        const now = seen.picks.map((p) => [p, slots.find((s) => s.id === p.slot.id)]), why = now.some(([p, s]) => !s || !s.forSale || s.free < p.shares) ? 'Часть этих GNK уже не продаётся. ' : now.some(([p, s]) => s.rate < p.slot.rate) ? 'Цена выросла. ' : '';
        return why && why + 'Проверьте сумму и нажмите ещё раз';
      },
      /* команду для терминала замечаем позже: то, что человек уже набирает для следующей покупки, не стираем. А выбор мог сбросить и сам сайт: награда кончилась */
      after() { if (typed() === was && (!picked || picked === chosen)) { more = false; picked = null; $('bSpend').value = $('bGet').value = ''; } return 'bTakeSay'; },
    });
  }
  /* Вызовы покупки по свежим ответам узла: {msg, pay, get}. Награда, остаток или цена уже не те, что видел человек, - не подписываем ничего. */
  async function orders(seen, me) {
    const [now, slots] = await Promise.all([net.epochInfo(), net.slots(true)]), list = [];
    for (const p of seen.picks) {
      const slot = slots.find((s) => s.id === p.slot.id);
      if (!slot || slot.miner !== p.slot.miner || slot.epoch !== p.slot.epoch || slot.vault !== p.slot.vault) throw App.stop('Под этим номером теперь другая награда. Ничего не подписано');
      if (!slot.forSale || slot.free < p.shares || !slot.locked) throw await again('Часть этих GNK уже не продаётся. ', seen);
      const [q, sound] = await Promise.all([net.quote(slot.id, p.shares), net.sound(slot.vault)]), get = M.nominal(q.locked, p.shares);
      if (!sound) throw App.stop(put('У ящика с наградой эпохи {n} сменился код. Выберите другую награду', { n: slot.epoch }));
      if (q.locked !== slot.locked || q.n !== slot.n) throw await again('', seen); // награду подтвердили два узла, а расчёт дал один: не сошлось - не верим
      /* Порция уже пришла, а номер эпохи ещё прежний. Пока транзакция идёт в блок, он может смениться, и цена будет за n - 1. Лишнее контракт вернёт сразу. */
      const pay = now.window ? M.total(q.locked, Math.max(1, q.n - 1), slot.rate, p.shares, cfg) : q.total;
      /* Дороже больше чем на 0,2 %: вся покупка или каждый GNK в ней. Только что пришедшая порция уменьшает и цену, и сумму поровну. */
      if (pay * 1000n > p.total * 1002n || pay * p.nominal * 1000n > p.total * get * 1002n) throw await again('Цена выросла. ', seen);
      list.push({ pay, get, msg: net.purchase(me, slot, p.shares, pay, M.least(q.locked, p.shares)) });
    }
    return list;
  }
  /* Рынок изменился, пока человек решал. В форме уже новый расчёт, и решать снова ему. */
  async function again(why, seen) {
    await App.load(true);
    return App.stop(why + (plan ? put('Было {a} (V)GNK за {b} GNK, теперь {c} (V)GNK за {d} GNK. Проверьте и нажмите ещё раз',
      { a: C.formatGnk(seen.nominal, 2), b: cost(seen.spend), c: C.formatGnk(plan.nominal, 2), d: cost(plan.spend) }) : pool.length ? 'Проверьте сумму и нажмите ещё раз' : ''));
  }

  /* ---------- вывод ---------- */
  function take() {
    const wanted = new Set(worth.map((p) => p.slotId)), key = S.key, call = (p) => App.call({ claim: { slot_id: p.no } }, p);
    let list = [];
    App.act({
      where: 'bTakeSay',
      async make() {
        /* GNK могли прийти и сами: их раздаёт бот автора рынка */
        list = (await net.positions(key.address)).filter((p) => wanted.has(p.slotId) && pays(p));
        if (!list.length) { await App.load(true); throw App.stop('Забирать пока нечего'); }
        /* Одна награда, которая сейчас не может заплатить, не должна срывать вывод остальных: узел в пробе называет её номер */
        for (; ;) {
          try { await net.estimate(key, list.map(call)); return list.map(call); } catch (e) {
            if (e.index == null || list.length === 1) throw e;
            list = list.filter((_, i) => i !== e.index);
          }
        }
      },
      /* Пока подписывали, порции могли раздать. Прежние рынки отклонили бы всю пачку, а v4.1 взял бы комиссию и за пустой вывод */
      still(now) {
        const left = now.filter((p) => pays(p) && list.some((x) => x.slotId === p.slotId)).length;
        if (left < list.length) throw App.stop(left ? 'Часть порций уже доставлена. Проверьте сумму и нажмите ещё раз' : 'Забирать пока нечего');
      },
      what() {
        const away = list.filter((p) => p.recipient !== key.address);
        return put(away.length ? 'забрать {x}; {y} из них придут на другой адрес, {to}' : 'забрать {x}', { x: App.gnk(sum(list, (p) => p.claimable)), y: App.gnk(sum(away, (p) => p.claimable)), to: homes(away) });
      },
      done: () => {
        const away = list.filter((p) => p.recipient !== key.address);
        return away.length ? put(away.length < list.length ? 'Готово. GNK отправлены на ваш адрес и на другой, {to}' : 'Готово. GNK отправлены на {to}', { to: homes(away) }) : 'Готово. GNK на кошельке';
      },
    });
  }
  const homes = (list) => App.list(new Set(list.map((p) => p.recipient)));
  /* Порции снова приходят на свой кошелёк. Накопленное забираем этой же транзакцией: отдельная обошлась бы в ещё одну комиссию. */
  function home() {
    const key = S.key;
    let list = [], rich = [], all = 0, ready = 0n;
    App.act({
      where: 'bTakeSay',
      async make() {
        const away = (await net.positions(key.address)).filter((p) => p.recipient !== key.address).sort((a, b) => (b.claimable > a.claimable ? 1 : -1));
        /* столько наград, сколько оплатит кошелёк; не хватает на вывод даже из одной - только вернуть. Остальные - следующим нажатием */
        const cost = (n, claims) => { const both = claims ? away.slice(0, n).filter(pays).length : 0; return M.about('home', both, cfg) + M.about('set_delivery', n - both, cfg); }, claims = cost(1, true) <= S.me.balance;
        let n = Math.min(all = away.length, MOST_RETURNS); while (n > 1 && cost(n, claims) > S.me.balance) n--;
        list = away.slice(0, n);
        if (!all) { await App.load(true); throw App.stop('Порции и так приходят на ваш кошелёк'); }
        const back = (p) => App.call({ set_delivery: { slot_id: p.no, recipient: key.address, auto: true } }, p);
        rich = list.filter(pays);
        const both = list.flatMap((p) => [back(p), ...rich.includes(p) ? [App.call({ claim: { slot_id: p.no } }, p)] : []]);
        ready = sum(rich, (p) => p.claimable);
        /* ящик, который сейчас не может заплатить, не должен мешать вернуть порции */
        return net.estimate(key, both).then(() => both, () => { ready = 0n; return list.map(back); });
      },
      /* порции из этой же команды раздали без неё: прежние рынки отклонили бы всю пачку */
      still(now) { if (ready && rich.some((x) => !now.some((p) => p.slotId === x.slotId && pays(p)))) throw App.stop('Часть порций уже доставлена. Проверьте сумму и нажмите ещё раз'); },
      what: () => put(list.length < all ? ready ? 'вернуть порции на ваш кошелёк и забрать {x} (наград: {n} из {all})' : 'вернуть порции на ваш кошелёк (наград: {n} из {all})'
        : ready ? 'вернуть порции на ваш кошелёк и забрать {x}. На {to} они больше не придут' : 'вернуть порции на ваш кошелёк. На {to} они больше не придут', { x: App.gnk(ready), to: homes(list), n: list.length, all }),
      done: () => list.length < all ? 'Готово. Для остальных наград нажмите ещё раз' : 'Готово. Порции приходят на ваш кошелёк',
    });
  }

  /* ---------- действия ---------- */
  function change(f, then = App.draw) { if (S.busy) return; f(); more = true; if (!held || !held.told) App.say('bSay', ''); then(); }
  function choose(id) {
    change(() => { picked = id; });
    if (PHONE.matches) $('bForm').scrollIntoView(); else scrollTo(0, 0);
    $(plan ? 'bGo' : by).focus({ preventScroll: true });
  }
  for (const id of ['bSpend', 'bGet']) $(id).oninput = () => change(() => { by = id; });
  $('bAuto').onclick = () => { if (picked) change(() => { picked = null; }); };
  /* Без суммы - верхняя в таблице. Другую выбирают там же */
  $('bOwn').onclick = () => {
    const want = C.parseGnk($(by).value.trim());
    if (!picked && pool.length) change(() => { picked = (want ? M.single(pool, by === 'bSpend' ? { spend: want } : { nominal: want }, cfg) : pool[0]).id; });
  };
  const give = (v, then) => change(() => { by = 'bSpend'; $(by).value = field(C.formatGnk(v, 2)); }, then);
  $('bMax').onclick = () => give(own);
  /* Подбор из многих наград считается дольше кадра. Тогда за ручкой бежит только сумма, а остальное - как только ручка остановилась */
  let took = 0, later = 0;
  function recount() { clearTimeout(later); later = 0; const from = performance.now(); App.draw(); took = performance.now() - from; }
  $('bSlide').oninput = () => {
    const slide = $('bSlide'); slide.style.setProperty('--r', slide.value / scale.count); if (held) held.moved = true;
    give(scale.at(Number(slide.value)), took < 20 ? recount : () => { clearTimeout(later); later = setTimeout(recount, 90); });
  };
  $('bSlide').onchange = () => { if (later) recount(); };
  /* Ручка уже на краю, а в поле пусто или больше, чем есть: о таком нажатии браузер не сообщает */
  function edge() {
    const at = Number($('bSlide').value);
    if (scale && (at === 0 || at === scale.count) && !(by === 'bSpend' && C.parseGnk($('bSpend').value) === scale.at(at))) give(scale.at(at));
  }
  $('bSlide').onkeyup = (e) => { if (/^(Arrow|Page|Home|End)/.test(e.key)) edge(); };
  $('bSlide').onpointerdown = () => { held = {}; };
  const release = () => { if (!held) return; const { moved, told } = held; held = null; if (moved || told) recount(); else edge(); };
  addEventListener('pointerup', release); addEventListener('pointercancel', release);
  $('bForm').onsubmit = (e) => { e.preventDefault(); if (later) recount(); buy(); };
  $('bTake').onclick = take;
  $('bHome').onclick = home;
  $('bMore').onclick = () => { more = true; App.draw(); $(by).focus(); };
  $('bBack').onclick = () => { more = false; App.say('bSay', ''); App.draw(); $('bMore').focus(); };
  $('bAll').onclick = () => { all = !all; App.draw(); };

  App.role('buyer', { draw, reset() {
    more = !!($(by).value || picked); // сумму часто набирают до подключения кошелька: она остаётся, а с пустым полем человек сразу видит свои покупки
    if (!S.busy) for (const id of ['bSay', 'bTakeSay']) App.say(id, ''); // сообщение и команда для терминала - прежнего счёта
  } });
})();
