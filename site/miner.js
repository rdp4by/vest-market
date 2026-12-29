/* Роль «Майнер»: выставить награды будущих эпох, открыть продажу пришедших, следить за остальными.
 * Справа одно из двух: форма «Выставить награды» или сводка по наградам. Ниже таблица «Мои награды».
 * Данные на экране могли устареть, поэтому каждая транзакция собирается из свежих ответов сети: это make в каждом действии. */
(function () {
  'use strict';
  if (!App.S) return; /* страницу открыли внутри чужой */
  const { $, S, cfg, net, el, put, row, text, show, wide, gnk, vgnk, call, stop } = App, M = VestMarket, C = VestCore;
  const FULL = cfg.vesting, AHEAD = 40; /* сеть назначает получателя не дальше 40 эпох */
  const OPEN = 10, TAKE = 30;           /* сколько наград в одной транзакции */
  const MUCH = 20;                      /* скидка, %, с которой переспрашиваем */
  const PHONE = matchMedia('(max-width:820px)');
  const SHOWN = 12, OLD = 5;            /* строк в таблице сразу; с этого места по порядку идёт прошлое */

  let open = false;        /* форма поверх сводки: «Выставить ещё» */
  let whole = false;       /* показаны все строки таблицы */
  let allowed = {};        /* {эпоха: адрес}: чужие назначения, которые майнер разрешил заменить */
  let sure = null;         /* большая скидка, о которой уже переспросили */
  let edit = null;         /* смена скидки в строке: {id, form, input, go} */
  let boxes = null, boxesFor = '';   /* {эпоха: адрес ящика}, считает сама страница */
  const dues = new Map();  /* ящик -> награда его эпохи по сводке сети, null - неизвестна */

  /* ---------- слова ---------- */
  /* [503, 504, 505, 510, 511] - «503–505, 510 и 511» */
  function span(epochs) {
    const runs = [];
    for (const e of [...epochs].sort((a, b) => a - b)) { const run = runs[runs.length - 1]; if (run && run[1] === e - 1) run[1] = e; else runs.push([e, e]); }
    const parts = runs.flatMap(([a, b]) => b - a > 1 ? a + '–' + b : a < b ? [a, b] : a), last = parts.pop();
    return parts.length ? put('{list} и {last}', { list: App.list(parts), last }) : String(last);
  }
  /* what: направить «награды эпох 503–509». of: открыть продажу «наград эпох 503–509» */
  const ONE = { what: 'награду эпохи {list}', of: 'награды эпохи {list}' }, MANY = { what: 'награды эпох {list}', of: 'наград эпох {list}' };
  const rewards = (form, epochs) => put((epochs.length > 1 ? MANY : ONE)[form], { list: span(epochs) });
  const share = (x, digits = 1) => C.fixed(x, digits).replace(/\D?0+$/, '') + App.pct(0).slice(1); /* 12,5 %, но 10 % */
  const about = (v) => '≈\u00a0' + (v < 100n * C.UNIT ? gnk(v) : C.formatGnk(v, 0) + '\u00a0GNK');
  const addresses = (list) => App.list([...new Set(list)].map((a) => a.slice(0, 9) + '…' + a.slice(-4)));
  /* Через сколько эпох придёт награда эпохи e */
  const until = (e) => e - S.epoch.epoch + S.epoch.toEpoch / S.epoch.len;
  const comes = (epochs) => put(epochs.length > 1 ? 'придут {day}' : 'придёт {day}', { day: App.day(until(Math.min(...epochs)), until(Math.max(...epochs))) });

  /* ---------- счёт ---------- */
  const me = () => S.key && S.key.address, own = () => (S.slots || []).filter((s) => s.miner === me());
  const sum = (list, f) => list.reduce((s, x) => s + f(x), 0n), epochsOf = (slots) => slots.map((s) => s.epoch);
  const money = (slots) => sum(slots, (s) => s.claimable), unsold = (s) => M.nominal(s.locked, s.free), priceOf = (s, rate = s.rate) => M.price(s.locked, s.n, rate, s.free); /* непроданное и сколько за него дадут */
  const discount = (rate, n) => 100 * M.discount(rate, n);
  const total = (reward) => reward ? reward.vesting + reward.work : 0n; /* work - плата за запросы, запертая вместе с наградой */

  /* Не больше шести запросов сразу: узлы общие и частым отказывают */
  async function six(list, f) {
    const out = [];
    for (let i = 0; i < list.length; i += 6) out.push(...await Promise.all(list.slice(i, i + 6).map(f)));
    return out;
  }
  const vaultOf = (miner, epoch, market = cfg.market) => M.vaultAddress(market.address, market.vaultChecksum, miner, epoch);
  /* Ящики идущей эпохи и 40 следующих на одном рынке, по умолчанию на нынешнем */
  async function vaults(miner, epoch, market) {
    const list = Array.from({ length: AHEAD + 1 }, (_, i) => epoch + i), found = await Promise.all(list.map((e) => vaultOf(miner, e, market)));
    return Object.fromEntries(list.map((e, i) => [e, found[i]]));
  }
  function findBoxes() {
    const key = me() && S.epoch ? me() + S.epoch.epoch : '';
    if (key === boxesFor) return;
    boxesFor = key; boxes = null;
    if (key) vaults(me(), S.epoch.epoch).then((x) => { if (boxesFor === key) { boxes = x; App.draw(); } }, console.error);
  }
  /* Что выставить: many ближайших эпох. may - разрешённые замены: разрешён тот адрес, который майнер видел. Сменился адрес - спросим снова. */
  function planFor(many, may, now, slots, recipients, vaults) {
    const named = Object.fromEntries(Object.entries(recipients).filter(([e, to]) => may[e] !== to));
    return M.createPlan({ epoch: now.epoch, toEpoch: now.toEpoch, count: many, slots: slots.filter((s) => !s.old), recipients: named, miner: me(), vaults, guardBlocks: cfg.guardBlocks });
  }

  /* ---------- свежие ответы сети перед подписью ---------- */
  /* Награда, направленная мимо ящика, потеряна. Адрес, который посчитала страница, обязан совпасть с ответом контракта. */
  const checkVaults = (entries) => six(entries, async ({ epoch, recipient }) => {
    const [counted, said] = await Promise.all([vaultOf(me(), epoch), net.smart({ vault_address: { miner: me(), epoch } })]);
    if (counted !== recipient || said !== recipient) throw stop('Сеть назвала не тот адрес ящика. Ничего не подписано');
  });
  /* Те же слоты заново. Подписывается номер слота, поэтому за номером должны стоять те же майнер, эпоха и ящик. */
  async function fresh(slots) {
    const all = await net.slots(true);
    return slots.map((s) => {
      const x = all.find((n) => n.id === s.id);
      if (!x || x.miner !== me() || x.epoch !== s.epoch || x.vault !== s.vault) throw stop('Рынок ответил не про ту награду. Ничего не подписано');
      return x;
    });
  }
  /* Можно ли ещё сменить получателя эпохи e. За несколько минут до смены ближайшая уже не годится: начнётся, пока человек подписывает. */
  const inTime = (now, e) => e > now.epoch + (now.toEpoch < cfg.guardBlocks ? 1 : 0);
  /* Команда для терминала должна появиться рядом с нажатой кнопкой, а не наверху страницы. */
  function byTable() { if (S.key.pubkey) return 'mSay'; $('mWide').scrollIntoView(); return 'mListSay'; }

  /* Лишняя цифра в скидке отдаёт награду за полцены, а проданного не вернуть: о большой скидке переспрашиваем один раз */
  function doubt(ppm, n, have) {
    if (discount(ppm, n) <= MUCH || sure === ppm) return;
    sure = ppm;
    throw stop(put('Скидка {rate}: за {have} вы получите {price}. Если так и задумано, нажмите ещё раз', { rate: share(discount(ppm, n)), have: vgnk(have), price: gnk(M.price(have, n, ppm, M.ALL)) }));
  }

  /* ---------- действия ---------- */
  function listing() {
    /* выбор запоминаем сейчас: пока сеть отвечает, ползунок могут сдвинуть */
    const ppm = M.rateFor(rate.value() / 100, FULL), many = count.value(), may = allowed;
    let plan, before, rates;
    App.act({
      where: 'mSay',
      make: async () => {
        const [now, slots, named] = await Promise.all([net.epochInfo(), net.slots(true), net.claimRecipients(me())]);
        plan = planFor(many, may, now, slots, named, await vaults(me(), now.epoch));
        if (!plan.entries.length) throw stop('Эти эпохи уже выставлены или назначены на другой адрес');
        await checkVaults(plan.entries);
        if (plan.create.length) doubt(ppm, FULL, total(S.me && S.me.reward) || 100n * C.UNIT);
        /* у готового ящика своя скидка - та, с которой его создали */
        rates = new Set(slots.filter((s) => !s.old && s.miner === me() && plan.assign.includes(s.epoch)).map((s) => share(discount(s.rate, s.n))));
        before = plan.entries.map((x) => ({ ...x, to: named[x.epoch], old: slots.some((s) => s.old && s.vault === named[x.epoch]) })).filter((x) => x.to && x.to !== me() && x.to !== x.recipient);
        const create = plan.create.length ? [call({ create_slots: { epochs: plan.create, rate_ppm: ppm } })] : [];
        return [...create, C.recipients(me(), plan.entries)];
      },
      what: () => {
        const { create, assign } = plan, n = create.length, boxes = put(C.plural(n, '{n} ящик', '{n} ящика', '{n} ящиков'), { n });
        return App.parts([
          n && put(n > 1 ? 'создать {boxes} со скидкой {rate} и направить в них {rewards}' : 'создать ящик со скидкой {rate} и направить в него {rewards}', { boxes, rate: share(discount(ppm, FULL)), rewards: rewards('what', create) }),
          assign.length && put(assign.length > 1 ? 'направить {rewards} в ящики, созданные раньше со скидкой {rates}' : 'направить {rewards} в ящик, созданный раньше со скидкой {rates}', { rewards: rewards('what', assign), rates: App.list(rates) }),
          before.length && put(before.length > 1 ? 'раньше эпохи {list} были назначены на {to}' : 'раньше эпоха {list} была назначена на {to}', { list: span(epochsOf(before)), to: App.list(new Set(before.map((x) => x.old ? 'прежний рынок' : addresses([x.to])))) }),
        ]);
      },
      done: () => put('Готово. Первая награда придёт {day}. Тогда проверьте скидку и откройте продажу', { day: App.day(until(plan.entries[0].epoch)) }),
      after: () => { open = false; allowed = {}; chosen = ''; },
    });
  }

  const notYet = (s, reward) => put('В ящике {have}, а награда эпохи {epoch} — {due}. Подождите, она ещё не пришла', { have: vgnk(s.locked), epoch: s.epoch, due: C.formatGnk(total(reward)) });
  /* Продажу открывают позже, чем пришла награда: рынок взял бы скидку и за порции, которых уже нет. Снижаем ставку в той же транзакции - после неё
   * по прежней цене успели бы купить. Если выигрыш меньше комиссии за лишний вызов, оставляем как есть. */
  async function inFull(s) {
    const rate = M.lateRate(s.rate, await net.schedule(s.vault)), gain = priceOf(s, rate) - priceOf(s);
    return gain > M.about('rate', 2, cfg) - M.about('rate', 1, cfg) ? { ...s, rate, late: true } : s;
  }
  /* anyway - майнер сам решил продавать то немногое, что уже лежит в ящике */
  function openSale(slots, where, anyway) {
    let list, early;
    App.act({
      where,
      make: async () => {
        list = (await fresh(slots)).filter((s) => s.opened == null && s.locked > 0n);
        if (!list.length) throw stop('Продажа уже открыта');
        const due = await six(list, (s) => net.reward(s.miner, s.epoch)), came = list.filter((s, i) => M.openCheck(s, due[i]) === 'ok');
        early = !came.length;
        if (early && !anyway) throw stop(notYet(list[0], due[0]));
        if (!early) list = await six(came, inFull);
        return list.flatMap((s) => [...s.late ? [call({ set_rate: { slot_id: s.no, rate_ppm: s.rate } }, s)] : [], call({ activate: { slot_id: s.no } }, s)]);
      },
      what: () => {
        const late = [...new Set(list.filter((s) => s.late).map((s) => discount(s.rate, s.n)).sort((a, b) => a - b).map((x) => share(x)))];
        return App.parts([put(early ? 'открыть продажу {rewards} раньше времени: пока в ящике {have}. Саму награду на рынке потом уже не продать' : 'открыть продажу {rewards}: {have} за {price}',
          { rewards: rewards('of', epochsOf(list)), have: vgnk(sum(list, unsold)), price: gnk(sum(list, (s) => priceOf(s))) }),
        late.length && put(late.length > 1 ? 'скидка от {a} до {b}, потому что часть порций уже пришла' : 'скидка {a}, потому что часть порций уже пришла', { a: late[0], b: late[late.length - 1] })]);
      },
      done: 'Готово. Продажа открыта',
    });
  }

  /* Ящик, который сейчас не может заплатить, сорвал бы вывод из остальных. Узел называет его номер, и мы его пропускаем. */
  function take(slots, where) {
    let list;
    App.act({
      where,
      make: async () => {
        list = batch(await fresh(slots));
        if (!list.length) throw stop('Забирать пока нечего');
        for (;;) {
          const msgs = list.map((s) => call({ withdraw_unsold: { slot_id: s.no } }, s));
          try { await net.estimate(S.key, msgs); return msgs; } catch (e) {
            if (e.index == null || list.length < 2) throw e;
            list.splice(e.index, 1);
          }
        }
      },
      what: () => put('забрать непроданное из {rewards}: {sum}', { rewards: rewards('of', epochsOf(list)), sum: gnk(money(list)) }),
      done: 'Готово. GNK на кошельке',
    });
  }
  /* Вывод из каждого ящика стоит своей комиссии: где денег меньше, чем она, не забираем */
  const worthTaking = (s) => s.claimable > M.about('withdraw', 1, cfg);
  /* Сколько наград войдёт в одну транзакцию: не больше most и не больше, чем оплатит кошелёк. У майнера почти все GNK бывают заперты, и пачка
   * целиком не прошла бы. Запас 20 %: до ответа сети комиссия примерная. */
  function fits(kind, most) {
    let n = most;
    while (S.me && n > 1 && M.about(kind, n, cfg) * 6n > S.me.balance * 5n) n--;
    return n;
  }
  const batch = (slots) => slots.filter(worthTaking).sort((a, b) => Number(b.claimable - a.claimable)).slice(0, fits('withdraw', TAKE)); /* сначала крупное */

  /* Смена скидки, снятие и возврат: один вызов про одну награду. make получает свежий слот, в what подставляются его числа. */
  function change(slot, make, what, done, after) {
    let s, ppm;
    App.act({
      where: byTable(),
      make: async () => {
        [s] = await fresh([slot]);
        if (!s.free || !s.locked) throw stop('Продавать уже нечего'); /* рынок взял бы комиссию и за это */
        const msg = make(s);
        ppm = msg.set_rate ? msg.set_rate.rate_ppm : s.rate;
        return [call(msg, s)];
      },
      what: () => put(what, { rewards: rewards('of', [s.epoch]), rate: share(discount(ppm, s.n)), have: vgnk(unsold(s)), price: gnk(priceOf(s, ppm)) }),
      done, after,
    });
  }
  const pause = (slot) => change(slot, (s) => ({ set_for_sale: { slot_id: s.no, for_sale: false } }),
    slot.old ? 'снять с продажи остаток {rewards}: {have}. Вернуть его в продажу на этом сайте нельзя. Купленное останется у покупателей' : 'снять с продажи остаток {rewards}: {have}. Купленное останется у покупателей', 'Готово. Награда снята с продажи');
  const resume = (slot) => change(slot, (s) => ({ set_for_sale: { slot_id: s.no, for_sale: true } }),
    'вернуть в продажу остаток {rewards}: {have} за {price}', 'Готово. Награда снова в продаже');
  function changeRate(slot, typed) {
    change(slot, (s) => {
      const x = /^\d+([.,]\d{0,2})?$/.test(typed.trim()) ? Number(typed.replace(',', '.')) : NaN, most = Math.floor(10 * discount(M.MAX_RATE, s.n)) / 10;
      if (!(x <= most)) throw stop(put('Скидка этой награды сейчас может быть от 0 до {most}', { most: share(most) }));
      const ppm = M.rateFor(x / 100, s.n);
      doubt(ppm, s.n, unsold(s));
      return { set_rate: { slot_id: s.no, rate_ppm: ppm } };
    }, 'сменить скидку {rewards} на {rate}: {have} за {price}', 'Готово. Скидка изменена', () => { edit = null; });
  }

  /* Ящики уже есть, но награды этих эпох пойдут мимо них */
  function assign(slots) {
    let list, from;
    App.act({
      where: byTable(),
      make: async () => {
        const [now, ours, named] = await Promise.all([net.epochInfo(), fresh(slots), net.claimRecipients(me())]);
        list = ours.filter((s) => inTime(now, s.epoch));
        if (!list.length) throw stop('Эпоха уже началась, её награду не направить в другое место');
        from = list.map((s) => named[s.epoch] || me());
        const entries = list.map((s) => ({ epoch: s.epoch, recipient: s.vault }));
        await checkVaults(entries);
        return [C.recipients(me(), entries)];
      },
      what: () => put(from.every((a) => a === me()) ? 'направить {rewards} на рынок, а не на ваш кошелёк' : 'направить {rewards} на рынок вместо {to}', { rewards: rewards('what', epochsOf(list)), to: addresses(from) }),
      done: 'Готово. Назначение изменено',
    });
  }
  function disconnect() {
    let list;
    App.act({
      where: 'mSay',
      make: async () => {
        const [now, named] = await Promise.all([net.epochInfo(), net.claimRecipients(me())]), ours = await Promise.all([cfg.market, ...cfg.earlier].map((m) => vaults(me(), now.epoch, m))); /* и прежние рынки */
        list = Object.keys(ours[0]).map(Number).filter((e) => inTime(now, e) && ours.some((boxes) => named[e] === boxes[e]));
        if (!list.length) throw stop(ours.some((boxes) => named[now.epoch + 1] === boxes[now.epoch + 1]) ? 'Эпоха уже началась, её награду не направить в другое место' : 'Отключать нечего: награды будущих эпох и так идут мимо рынка');
        return [C.recipients(me(), list.map((epoch) => ({ epoch, recipient: '' })))];
      },
      what: () => put('отключить рынок и снова направить {rewards} на ваш кошелёк', { rewards: rewards('what', list) }),
      /* то, что в ящиках или уже идёт, осталось на рынке и может продаваться дальше; и ближайшая эпоха, если до неё минуты: её уже не отключить */
      done: () => put(group().some((r) => !r.to && !['loose', 'missing', 'soldout', 'ended', 'rest'].includes(r.state) && r.slots.some((s) => !list.includes(s.epoch)))
        ? 'Готово. Направили на ваш кошелёк {rewards}. Остальные остались на рынке' : 'Готово. Направили на ваш кошелёк {rewards}', { rewards: rewards('what', list) }),
    });
  }

  /* ---------- мои награды ---------- */
  /* Порядок строк: что ждёт майнера, что впереди, что продаётся, что прошло */
  const RANK = { ready: 0, loose: 1, ahead: 2, running: 2, arriving: 2, selling: 3, paused: 3, rest: 3, missing: OLD, soldout: OLD, ended: OLD };
  const STATE = { ahead: 'Впереди', running: 'Идёт сейчас', arriving: 'Ждёт вашу ноду', missing: 'Не пришла в ящик', ready: 'Ждёт открытия',
    selling: 'В продаже', paused: 'Снята с продажи', rest: 'Остаток ваш', soldout: 'Продана', ended: 'Закончилась' };
  /* Строки таблицы. Одинаковые будущие эпохи - одной строкой. На прежнем рынке сайт ничего не выставляет: оттуда можно забрать своё и снять с продажи,
   * а неоткрытая награда там - просто остаток майнера. */
  function group() {
    const now = S.epoch && S.epoch.epoch, named = S.me && S.me.recipients, rows = new Map(), here = new Set(own().filter((s) => !s.old).map((s) => s.epoch));
    for (const s of own()) {
      const real = M.slotState(s, now, named), state = s.old && real === 'ready' ? 'rest' : real, wait = ['loose', 'running', 'arriving'].includes(state);
      /* to - куда придёт награда, если не в ящик. Сеть помнит назначение и после начала эпохи. */
      const to = wait && named && named[s.epoch] !== s.vault ? named[s.epoch] || me() : '';
      /* пустой ящик прежнего рынка: награда этой эпохи идёт или пришла не в него. О назначениях узлы ещё не сказали - значит, на нынешний, если ящик есть и там */
      const empty = s.old && s.opened == null && !s.locked && !s.claimable;
      if (s.old && to || empty && (named ? ['missing', 'ended'].includes(state) && named[s.epoch] !== s.vault : here.has(s.epoch))) continue;
      const key = s.epoch > now ? [state, s.rate, to, s.old].join() : s.id, same = rows.get(key);
      if (same) { same.slots.push(s); continue; }
      const old = RANK[state] === OLD, pay = worthTaking(s), less = state === 'ready' && M.openCheck(s, dues.get(s.vault)) === 'less';
      rows.set(key, { key, s, slots: [s], state, to, pay, less, rank: old && pay ? OLD - 1 : RANK[state] });
    }
    return [...rows.values()].sort((a, b) => a.rank - b.rank || b.s.epoch - a.s.epoch);
  }
  /* В ящик мог попасть чужой перевод, а награда ещё нет: сверяем с тем, что начислила сеть. По шесть вопросов, ответ запоминается. */
  let asking = false;
  async function learn(slots) {
    const next = slots.filter((s) => !dues.has(s.vault)).slice(0, 6);
    if (asking || !next.length) return;
    asking = true;
    await Promise.all(next.map((s) => net.reward(s.miner, s.epoch).then((r) => dues.set(s.vault, r),
      () => { dues.set(s.vault, null); setTimeout(() => dues.delete(s.vault), 30000); })));
    asking = false; App.draw();
  }

  function stateOf(r) {
    if (r.to) return r.to === me() ? 'Пойдёт на ваш кошелёк' : put('Пойдёт на {to}', { to: addresses([r.to]) });
    if (r.s.old && r.state === 'selling') return 'В продаже на прежнем рынке';
    if (r.s.old && r.state === 'paused') return 'Снята с продажи на прежнем рынке';
    if (r.s.old && ['ahead', 'running', 'arriving'].includes(r.state)) return 'Придёт на прежний рынок';
    return r.less ? notYet(r.s, dues.get(r.s.vault)) : STATE[r.state];
  }
  function actions({ s, state, slots, to, pay, less }) {
    if (edit && edit.id === s.id) return [edit.form, { text: 'Отмена', on: endEdit }];
    return [
      pay && { text: put('Забрать {sum}', { sum: gnk(s.claimable) }), on: () => take([s], byTable()) },
      !s.old && ['ready', 'selling', 'paused'].includes(state) && { text: 'Скидка', on: () => startEdit(s) },
      state === 'ready' && { text: less ? 'Открыть всё равно' : 'Открыть', on: () => openSale([s], byTable(), less) },
      state === 'loose' && { text: to === me() ? 'Назначить' : 'Заменить', on: () => assign(slots) },
      state === 'selling' && { text: 'Не продавать', on: () => pause(s) },
      !s.old && state === 'paused' && { text: 'Продавать', on: () => resume(s) },
    ].filter(Boolean);
  }
  const COLUMNS = [
    { name: 'Эпоха', cell: (r) => span(epochsOf(r.slots)) },
    /* extra - награда, которая пришла после открытия продажи: она не продаётся и вся достанется майнеру */
    { name: 'В ящике (V)GNK', num: true, cell: ({ s }) => s.locked + s.extra ? C.formatGnk(s.locked + s.extra) : '' },
    { name: 'Скидка', cell: ({ s, state }) => RANK[state] < OLD && state !== 'rest' ? share(discount(s.rate, s.n)) : '' },
    { name: 'Продано', cell: ({ s }) => s.opened == null ? '' : App.pct(s.free ? Math.min(99, s.sold / 1e4) : 100) }, /* 99,6 % - ещё не всё */
    { name: 'Получено GNK', num: true, cell: ({ s }) => s.opened == null ? '' : C.formatGnk(s.proceeds) },
    { name: 'Состояние', cell: stateOf },
    { name: '', cell: actions },
  ];

  /* Поле живёт, пока его не закроют: данные вокруг обновляются, набранное остаётся. */
  function startEdit(s) {
    const was = C.fixed(discount(s.rate, s.n), 1).replace(/\D0$/, ''), input = el('input', { inputmode: 'decimal', autocomplete: 'off', 'aria-label': 'Новая скидка', value: was }), go = el('button', { class: 'small' }, 'Сменить');
    /* скидку не тронули - платить комиссию не за что */
    const submit = (e) => { e.preventDefault(); if (input.value === was) endEdit(); else changeRate(s, input.value); };
    const form = el('form', { class: 'edit', onsubmit: submit, onkeydown: (e) => { if (e.key === 'Escape') endEdit(); } }, input, el('span', {}, '%'), go);
    edit = { id: s.id, form, input, go }; sure = null;
    App.draw(); input.focus(); input.select();
  }
  function endEdit() {
    const cell = edit.form.parentNode;
    edit = null; App.draw();
    /* на кнопку, которой поле открыли: соседняя «Забрать» сразу просит подпись */
    const from = cell && ([...cell.children].find((b) => b.textContent === 'Скидка') || cell.firstChild); if (from) from.focus();
  }

  /* ---------- намерения купить ---------- */
  /* Заявки покупателей с сайта VestSwap: сколько GNK готовы отдать и с какой скидки. Спрашиваем раз в две минуты, пока открыта эта страница. */
  let wants = null, wantsAt = 0, every = false, chosen = ''; /* null - ответа ещё не было */
  const WANTS = [
    { name: 'Покупатель', cell: (x) => App.short(x.address) },
    { name: 'Готов отдать GNK', cell: (x) => C.formatGnk(x.amount), num: true },
    { name: 'Скидка', cell: (x) => put('от {x}', { x: share(x.discount, 2) }) },
    { name: 'Обновлено', cell: (x) => C.dayAt(x.at) },
    { name: '', cell: (x) => ({ text: 'Выбрать', on: () => choose(x) }) },
  ];
  function askWants() {
    if (Date.now() - wantsAt < 120000) return;
    wantsAt = Date.now();
    net.intents().then(M.intents).then((list) => { wants = list; }, () => { wants ||= []; }).then(App.draw);
  }
  /* Скидка этого покупателя встаёт в форму. Если на экране сводка, форма открывается поверх неё. */
  function choose(x) { chosen = x.address; sure = null; rate.set(x.discount); turn(true); }
  function drawWants() {
    if (!cfg.intents) return;
    askWants();
    const size = PHONE.matches ? 5 : 10, rows = (wants || []).map((x) => ({ ...x, key: x.address, on: x.address === chosen && x.discount === rate.value() }));
    if (wants) show('mWants', rows.length > 0); /* намерений нет или сервер не ответил - нет и таблицы */
    App.table('mWantsList', WANTS, rows.filter((x, i) => every || i < size || x.on), 'Загружаю…');
    show('mWantsAll', rows.length > size); text('mWantsAll', every ? 'Свернуть' : put('Показать все {n}', { n: rows.length }));
  }

  /* ---------- экран ---------- */
  let jobs = []; /* что делают кнопки справа. Первая - главная, null - её нет */
  function buttons(list) {
    jobs = list;
    ['mGo', 'mTwo', 'mThree', 'mFour'].forEach((id, i) => { const j = jobs[i]; show(id, !!j); if (j) App.button(id, j.text, j.ok !== false); });
  }
  function turn(on) {
    open = on; if (!on) { allowed = {}; chosen = ''; } App.say('mSay', ''); App.draw();
    /* не в поле: на телефоне выскочила бы клавиатура */
    $(on ? 'mCount' : 'mGo').focus({ preventScroll: true });
    if ($('mForm').getBoundingClientRect().top < 0) if (PHONE.matches) $('mForm').scrollIntoView(); else scrollTo(0, 0);
  }

  /* Почему выставить нельзя */
  function trouble() {
    if (S.me && S.me.participant === false) return 'Этот адрес не зарегистрирован как майнер Gonka';
    if (S.me && !S.me.recipients) return 'Узел не ответил, куда сейчас назначены ваши награды. Пока это неизвестно, выставить их нельзя';
    return '';
  }
  function drawForm(live) {
    /* без кошелька и до ответа сети плана нет, известна только комиссия за любые n эпох */
    const many = count.value(), plan = many && S.me && S.me.recipients && boxes ? planFor(many, allowed, S.epoch, S.slots, S.me.recipients, boxes) : null;
    /* У ящика, созданного раньше, своя скидка. Новых ящиков нет - считаем по ней, а не по набранной */
    const typed = rate.value(), asked = M.rateFor((typed || 0) / 100, FULL), kept = plan ? own().filter((s) => !s.old && plan.assign.includes(s.epoch)) : [];
    /* сколько GNK сразу: за последнюю награду, а без неё - за 1 (V)GNK */
    const ppm = kept.length && !plan.create.length ? kept[0].rate : asked, last = total(S.me && S.me.reward), now = (x) => M.price(x, FULL, ppm, M.ALL);
    App.big('mBig', typed == null ? '…' : last ? about(now(last)) : C.fixed(Number(now(C.UNIT)) / 1e9, 3).replace(/0$/, '') + ' GNK');
    text('mUnder', last ? 'сразу за такую же награду' : 'сразу за 1 (V)GNK');
    /* столько покупатель увидит в списке предложений, если награда будет такой же */
    const apr = M.offerApr({ locked: last || 600n * C.UNIT, n: FULL, rate: ppm, free: M.ALL }, cfg);
    text('mApr', typed == null ? 'Можно от 0 до 50 %' : put('Покупателю {apr} годовых после комиссий', { apr: App.pct(apr) })); $('mApr').classList.toggle('bad', typed == null);

    const epochs = plan ? plan.entries.map((x) => x.epoch) : [], n = plan ? epochs.length : many || 0, create = plan ? plan.create.length : n;
    const fee = create ? M.about('create', create, cfg) : M.about('recipients', n, cfg);
    $('mRows').replaceChildren(...[
      last && row('Последняя награда', vgnk(last)),
      epochs.length && row(put(n > 1 ? 'Награды эпох {list}' : 'Награда эпохи {list}', { list: span(epochs) }), comes(epochs)),
      kept.some((s) => s.rate !== asked) && row(put(kept.length > 1 ? 'Скидка ящиков эпох {list}' : 'Скидка ящика эпохи {list}', { list: span(epochsOf(kept)) }), App.list(new Set(kept.map((s) => share(discount(s.rate, FULL)))))),
      n && row('Комиссия сети', '≈\u00a0' + App.fee(fee)),
    ].filter(Boolean));

    drawOther(plan ? plan.skipped : [], epochs.filter((e) => allowed[e]));
    const hint = many ? onButton(plan, fee) : 'Введите число эпох';
    buttons([{ text: hint || 'Выставить награды', ok: typed != null && !!plan && n > 0 && !hint && !trouble(), on: listing }, live && { text: 'Назад', on: () => turn(false) }]);
    /* что подписывают, то и на экране */
    $('mRate').readOnly = $('mAsk').querySelector('.slide').disabled = S.busy; count.lock(S.busy);
  }
  /* Короткая причина - прямо на кнопке */
  function onButton(plan, fee) {
    if (!plan) return '';
    if (!plan.entries.length && !plan.skipped.length) return 'Все 40 эпох уже выставлены';
    return S.me.balance < fee ? put('Нужно {fee} на комиссию сети', { fee: '≈\u00a0' + App.fee(fee) }) : '';
  }
  /* Эпохи, у которых уже есть чужой получатель: kept - не тронуты, replaced - майнер разрешил заменить */
  function drawOther(kept, replaced) {
    const list = kept.length ? kept : replaced, many = list.length > 1;
    show('mOther', list.length > 0);
    if (!list.length) return;
    const old = kept.length && kept.every((e) => own().some((s) => s.old && s.epoch === e && s.vault === S.me.recipients[e]));
    const words = old ? many ? 'Награды эпох {list} придут на прежний рынок' : 'Награда эпохи {list} придёт на прежний рынок' : kept.length ? many ? 'Эпохи {list} назначены на другой адрес и не тронуты' : 'Эпоха {list} назначена на другой адрес и не тронута'
      : many ? 'Прежние назначения эпох {list} заменим' : 'Прежнее назначение эпохи {list} заменим';
    text('mOtherText', put(words, { list: span(list) }));
    App.button('mReplace', kept.length ? 'Заменить' : 'Не заменять');
    $('mReplace').onclick = () => { allowed = kept.length ? { ...allowed, ...Object.fromEntries(kept.map((e) => [e, S.me.recipients[e]])) } : {}; changed(); };
  }

  function drawHave(list, lit, all) {
    const of = (...states) => list.filter((r) => states.includes(r.state) && !r.to && !r.less).flatMap((r) => r.slots);
    const ready = of('ready').reverse(), selling = of('selling'), ahead = of('ahead'), next = epochsOf(of('ahead', 'running'));
    const pays = list.filter((r) => r.pay).map((r) => r.s), once = batch(pays);
    App.big('mBig', gnk(sum(own(), (s) => s.proceeds)));
    text('mUnder', 'получено от продаж');
    $('mRows').replaceChildren(...[
      ready.length && row('Ждут открытия', vgnk(sum(ready, unsold))),
      selling.length && row('В продаже', vgnk(sum(selling, unsold))),
      pays.length && row('Можно забрать', gnk(money(pays))),
      ahead.length && row('Впереди', put(C.plural(ahead.length, '{n} награда', '{n} награды', '{n} наград'), { n: ahead.length })),
      of('arriving').length ? row('Следующая награда', 'ждёт вашу ноду') : next.length && row('Следующая награда', App.day(until(Math.min(...next)))),
    ].filter(Boolean));
    drawOther([], []);
    /* Главная кнопка - самое срочное. Забирать срочно, только если комиссия меньше 2 %: непроданное никуда не денется. */
    const collect = once.length && { text: put('Забрать {sum}', { sum: gnk(money(once)) }), on: () => take(pays, 'mSay') };
    const soon = collect && money(once) > 50n * M.about('withdraw', once.length, cfg), future = lit.filter((e) => e > S.epoch.epoch);
    const can = [
      ready.length && { text: 'Открыть продажу', on: () => openSale(ready.slice(0, fits('open', OPEN)), 'mSay') },
      soon && collect,
      future.length < AHEAD && { text: 'Выставить ещё', on: () => turn(true) },
      !soon && collect,
    ].filter(Boolean);
    if (!can.length) can.push({ text: 'Все 40 эпох уже выставлены', ok: false });
    if (all.some((e) => e > S.epoch.epoch)) can.push({ text: 'Отключить рынок', on: disconnect });
    buttons(can);
  }

  function drawTable(list) {
    const now = list.filter((r) => r.rank < OLD), few = (now.length ? now : list).slice(0, SHOWN);
    if (edit) { edit.input.readOnly = S.busy; edit.go.disabled = S.busy || !S.checked; }
    wide('mWide', list.length > 0); show('mAll', list.length > few.length);
    App.table('mTable', COLUMNS, whole ? list : few, 'Загружаю…');
    text('mAll', whole ? 'Свернуть' : put('Показать все {n}', { n: list.reduce((n, r) => n + r.slots.length, 0) }));
  }

  function draw() {
    findBoxes();
    const list = group(), live = list.some((r) => r.rank < OLD), form = open || !live, named = S.me && S.me.recipients;
    learn(list.filter((r) => r.state === 'ready').map((r) => r.s));
    /* Светятся эпохи, чья награда придёт в ящик рынка. Назначение есть, а ящика нет - награда пропадёт: такая эпоха не светится, и «Выставить
     * награды» создаст ей ящик. all - вместе с эпохами, которые ещё идут на прежний рынок: выставить их заново можно, поэтому в lit их нет. */
    const lit = boxes && named ? epochsOf(own().filter((s) => !s.old && boxes[s.epoch] && named[s.epoch] === boxes[s.epoch])) : [];
    const all = [...lit, ...boxes && named ? epochsOf(own().filter((s) => s.old && boxes[s.epoch] && named[s.epoch] === s.vault)) : []];
    App.sun('mSun', Array.from({ length: AHEAD }, (_, i) => !!S.epoch && all.includes(S.epoch.epoch + 1 + i)));
    text('mEnd', !boxes || !named ? '' : all.length ? put('Рынок подключён до {day}', { day: App.day(until(Math.max(...all))) }) : 'Рынок не подключён');
    const why = form ? trouble() : '';
    show('mAsk', form); text('mWhy', why); show('mWhy', !!why);
    if (form) drawForm(live); else drawHave(list, lit, all);
    drawTable(list); drawWants();
  }

  /* К новым числам старая команда для терминала и старое сообщение не подходят. */
  function changed() { sure = null; if (!S.busy) App.say('mSay', ''); App.draw(); }
  const rate = App.percent('mRate', { value: 10, max: 50, change: changed }), count = App.pick('mCount', [1, AHEAD], { value: 7, label: 'Своё число эпох', change: changed });
  $('mForm').onsubmit = (e) => { e.preventDefault(); if (jobs[0]) jobs[0].on(); };
  ['mTwo', 'mThree', 'mFour'].forEach((id, i) => { $(id).onclick = () => jobs[i + 1].on(); });
  $('mAll').onclick = () => { whole = !whole; App.draw(); if (!whole) $('mWide').scrollIntoView(); };

  if (cfg.intents) {
    $('mWantsFrom').href = cfg.intents.site;
    $('mWantsAll').onclick = () => { every = !every; App.draw(); if (!every) $('mWants').scrollIntoView(); };
  }

  App.role('miner', { draw, reset() {
    open = !!chosen; whole = false; // «Выбрать» нажали до подключения кошелька: форма с этой скидкой остаётся на экране
    allowed = {}; edit = sure = null; dues.clear();
    /* Сообщение и команда были про прежний счёт. А об отправленной транзакции говорим, пока её исход неизвестен. */
    if (!S.busy) ['mSay', 'mListSay'].forEach((id) => App.say(id, ''));
  } });
})();
