/* Счёт рынка без сети: цена как в контракте, доходность, подбор покупок, состояние наград.
 * Суммы - BigInt в ngonka, доли, эпохи и ставки - Number. Слот - вид из core.js: {id, old, miner, epoch, vault, rate, forSale, opened, free, locked, n...}. */
var VestMarket = (function () {
  'use strict';
  const { UNIT, oops, concat, sha256, u64, addressBytes, isAddress, bech32, declared } = typeof module !== 'undefined' ? require('./core.js') : VestCore;
  const ALL = 1000000, PPM = 1000000n; /* весь слот - миллион долей */
  const MIN_BUY = 1000, VESTING = 180, AHEAD = 40;
  const MAX_RATE = 5555; /* 10^6 / 180: самая далёкая порция не может стоить меньше нуля */

  /* ---------- цена: pricing.rs рынка ---------- */
  /* Порция, которая придёт через k эпох, стоит 1 - rate * k; в среднем по слоту 1 - rate * (n + 1) / 2. Округление вверх. */
  function price(locked, n, rate, shares) {
    const factor = 2n * PPM - BigInt(rate) * BigInt(n + 1), whole = 2n * PPM * PPM;
    return factor > 0n ? (locked * BigInt(shares) * factor + whole - 1n) / whole : 0n;
  }
  function marketFee(price, cfg) {
    const { fee_bps: bps, fee_min: min } = cfg.market.config, part = price * BigInt(bps) / 10000n;
    return part > BigInt(min) ? part : BigInt(min);
  }
  function total(locked, n, rate, shares, cfg) { const p = price(locked, n, rate, shares); return p + marketFee(p, cfg); }
  const nominal = (locked, shares) => locked * BigInt(shares) / PPM;
  /* Сколько GNK требовать от покупки: на 1 % меньше обещанного. Порция или чужая мелочь, пришедшие в ящик за секунды до блока, не должны сорвать
   * покупку: за меньшее берут и меньше, а цену каждого GNK держит предел скидки. */
  const least = (locked, shares) => nominal(locked, shares) * 99n / 100n;

  /* Скидка - доля: 0,1 это 10 %. Ставка на границе не теряет единицу из-за дробей. */
  const discount = (rate, n) => rate * (n + 1) / 2e6;
  const rateFor = (discount, n) => Math.max(0, Math.min(MAX_RATE, Math.floor(discount * 2e6 / (n + 1) + 1e-6)));

  /* Сколько долей купить, чтобы цена с комиссией рынка была не больше spend. 0 - не получается. */
  function sharesForSpend(slot, spend, cfg) {
    const fits = (shares) => total(slot.locked, slot.n, slot.rate, shares, cfg) <= spend;
    if (fits(slot.free)) return slot.free;
    if (slot.free <= MIN_BUY || !fits(MIN_BUY)) return 0;
    let yes = MIN_BUY, no = slot.free;
    while (no - yes > 1) { const mid = (yes + no) >> 1; if (fits(mid)) yes = mid; else no = mid; }
    return yes;
  }
  /* Наименьшее число долей с номиналом не меньше want. 0 - столько в награде нет. */
  function sharesForNominal(slot, want) {
    if (want <= 0n || nominal(slot.locked, slot.free) < want) return 0;
    return Math.max(Number((want * PPM + slot.locked - 1n) / slot.locked), Math.min(MIN_BUY, slot.free));
  }

  /* ---------- доходность ---------- */
  const perYear = (cfg) => 365 * 24 / cfg.epochHours;
  /* flows[i] приходит через i + 1 эпоху. Внутренняя норма за эпоху, умноженная на число эпох в году, в процентах, без сложного процента.
   * v = 1 / (1 + норма): сумма flows[i] * v^(i+1) растёт вместе с v, поэтому делим отрезок пополам. */
  function apr(pay, flows, epochsPerYear) {
    const cost = Number(pay), parts = flows.map(Number);
    if (!parts.some((x) => x > 0)) return -100;
    const worth = (v) => { let s = 0; for (let i = parts.length - 1; i >= 0; i--) s = (s + parts[i]) * v; return s; };
    let lo = 0, hi = 1;
    while (worth(hi) < cost) hi *= 2;
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (worth(mid) < cost) lo = mid; else hi = mid; }
    return (1 / hi - 1) * epochsPerYear * 100;
  }
  /* Предложение с настоящими порциями: list - расписание ящика. Что пришло сверх награды - майнера, и покупатели получают своё раньше. */
  function withFlows(slot, list) {
    let left = slot.locked;
    return { ...slot, flows: list.map((x) => { const part = x < left ? x : left; left -= part; return part; }) };
  }
  /* Порции покупки: по настоящему расписанию ящика (slot.flows), если оно известно, иначе поровну */
  function portions(slot, shares) {
    if (slot.flows) return slot.flows.map((x) => nominal(x, shares));
    const sum = nominal(slot.locked, shares), n = BigInt(slot.n);
    return Array.from({ length: slot.n }, (_, i) => sum * BigInt(i + 1) / n - sum * BigInt(i) / n);
  }
  /* Когда забирать. Комиссия вывода не зависит от суммы, а GNK, которые ждут вывода, дохода не приносят. waiting уже накоплено, flows[i] придёт
   * через i + 1 эпоху, эпоха ожидания обходится в rate ppm. Ответ - через сколько эпох забирать, например [36, 72, 108, 144, 180]; 0 - сейчас,
   * пусто - незачем. Считаем с конца: best[j] - сколько стоят порции после j, если в j всё забрать, а дальше поступать лучшим образом. */
  function claimTimes(waiting, flows, fee, rate) {
    const n = flows.length, v = 1 / (1 + rate / 1e6), got = new Float64Array(n + 1), best = new Float64Array(n + 1), next = new Int32Array(n + 1).fill(-1), times = [];
    got[0] = Number(waiting); for (let i = 0; i < n; i++) got[i + 1] = got[i] + Number(flows[i]);
    let first = -1;
    for (let j = n - 1; j >= -1; j--) {
      const gone = Number(fee) + (j < 0 ? 0 : got[j]);
      let most = 0, at = -1, w = j < 0 ? 1 : v;
      for (let i = j + 1; i <= n; i++, w *= v) { const worth = w * (got[i] - gone + best[i]); if (worth > most) { most = worth; at = i; } }
      if (j < 0) first = at; else { best[j] = most; next[j] = at; }
    }
    for (let i = first; i >= 0; i = next[i]) times.push(i);
    return times;
  }
  /* Покупка, которую забирают в самое выгодное время: {apr, times}. pay - вместе с комиссией сети за покупку, fee - за один вывод. Эпоха
   * ожидания обходится во столько, сколько приносит сама покупка, а это мы и ищем: начинаем со ставки продавца и уточняем. */
  function outcome(pay, flows, fee, rate, year) {
    for (let best = null; ;) {
      const times = claimTimes(0, flows, fee, rate), net = Array(flows.length).fill(0);
      times.forEach((t, i) => { for (let k = times[i - 1] || 0; k < t; k++) net[t - 1] += Number(flows[k]); net[t - 1] -= Number(fee); });
      const x = Math.max(-100, apr(pay, net, year)); /* хуже полной потери не показываем: на мелочи вышли бы минус тысячи процентов */
      if (best && x < best.apr + 0.001) return best;
      best = { apr: x, times }; rate = Math.max(0, x / year * 1e4);
    }
  }
  /* Порции нескольких покупок одним рядом */
  const together = (parts) => Array.from({ length: Math.max(0, ...parts.map((f) => f.length)) }, (_, i) => parts.reduce((s, f) => s + (f[i] || 0n), 0n));
  /* Через сколько эпох накопится больше, чем стоит вывод: 0 - уже, -1 - никогда */
  function paysIn(p, cfg) {
    const fee = about('claim', 1, cfg); let bag = p.claimable;
    if (bag > fee) return 0;
    const i = portions(p.slot, p.shares).findIndex((x) => (bag += x) > fee);
    return i < 0 ? -1 : i + 1;
  }
  /* Доходность всего остатка после всех комиссий */
  const offerApr = (slot, cfg) => outcome(total(slot.locked, slot.n, slot.rate, slot.free, cfg) + about('buy', 1, cfg), portions(slot, slot.free), about('claim', 1, cfg), slot.rate, perYear(cfg)).apr;

  /* Что сейчас продаётся на нынешнем рынке, самое доходное первым */
  function offers(slots, me, cfg = globalThis.VestConfig) {
    return slots.filter((s) => !s.old && s.opened != null && s.forSale && s.free > 0 && s.locked > 0n && s.miner !== me)
      .map((s) => ({ ...s, apr: offerApr(s, cfg) })).sort((a, b) => b.apr - a.apr || a.id - b.id);
  }

  /* По каким предложениям судить о рынке, пока сумму не назвали: где есть что купить хотя бы на 100 GNK, а на мелком рынке - на половину самого
   * большого. Майнер может купить у себя почти всю награду и крошку выставить вдвое дешевле: в годовых она была бы первой. */
  function usual(offers) {
    const worth = (o) => price(o.locked, o.n, o.rate, o.free), half = offers.reduce((most, o) => worth(o) > most ? worth(o) : most, 0n) / 2n, least = half < 100n * 10n ** 9n ? half : 100n * 10n ** 9n;
    return offers.filter((o) => worth(o) >= least);
  }

  /* ---------- комиссия сети ---------- */
  /* Из каких сообщений состоит действие. Назначить получателей без ящиков - дешёвая транзакция, вызова контракта в ней нет. */
  const PARTS = { create: ['create_slots', 'recipients'], open: ['set_rate', 'activate'], withdraw: ['withdraw_unsold'], rate: ['set_rate'], sale: ['set_for_sale'], home: ['set_delivery', 'claim'] };
  /* Примерная комиссия до подключения кошелька: общая часть транзакции (base) и по вызову на каждую награду. count - эпох для create и recipients,
   * для остальных - наград. */
  function about(kind, count, cfg) {
    if (!count) return 0n;
    const { base, use, wasmPrice, plainPrice } = cfg.gas, plain = kind === 'recipients';
    const used = (PARTS[kind] || [kind]).reduce((sum, m) => { const [one, each] = use[m]; return sum + (each ? one + each * count : one * count); }, base);
    return BigInt(declared(cfg.gas, used, plain)) * BigInt(plain ? plainPrice : wasmPrice);
  }

  /* ---------- подбор покупок ---------- */
  /* want: {spend} - сколько отдать (с комиссией рынка) или {nominal} - сколько получить. Предложения - из offers; у них может быть flows -
   * порции из расписания ящика, но не больше locked в сумме: что пришло в ящик сверх этого, получит майнер. */
  function plan(offers, want, cfg) {
    const network = (k) => about('buy', k, cfg) + about('claim', k, cfg), year = perYear(cfg), asked = want.spend ?? want.nominal;
    const take = (slot, left) => want.spend != null ? sharesForSpend(slot, left, cfg) : left >= nominal(slot.locked, slot.free) ? slot.free : sharesForNominal(slot, left);
    const whole = new Map(offers.map((o) => [o, portions(o, ALL).map(Number)])), sum = (picks, key) => picks.reduce((s, p) => s + p[key], 0n);

    /* Наименьшая покупка, в том же, в чём запрос */
    const least = (o) => { const shares = Math.min(MIN_BUY, o.free); return want.spend != null ? total(o.locked, o.n, o.rate, shares, cfg) : nominal(o.locked, shares); };

    /* Заполнить запрос предложениями в этом порядке. Первое берётся всегда, следующее - если с ним ближе к запрошенной сумме и оно окупает свою
     * комиссию сети. last встаёт в конец, и наименьшая покупка ему отложена: у большой награды она бывает больше остатка. */
    const fill = (order, last) => {
      const picks = [], flows = [], kept = last ? least(last) : 0n;
      let left = asked - kept;
      for (const slot of last ? [...order, last] : order) {
        if (slot === last) left += kept;
        if (picks.length === cfg.maxBuys || left <= 0n) continue;
        const shares = take(slot, left);
        if (!shares) continue;
        const cost = price(slot.locked, slot.n, slot.rate, shares), fee = marketFee(cost, cfg), gets = nominal(slot.locked, shares), used = want.spend != null ? cost + fee : gets;
        if (picks.length && (used >= 2n * left || gets <= cost + fee + network(picks.length + 1) - network(picks.length))) continue;
        picks.push({ slot, shares, price: cost, fee, total: cost + fee, nominal: gets, n: slot.n });
        whole.get(slot).forEach((x, i) => { flows[i] = (flows[i] || 0) + x * shares / ALL; });
        left -= used;
      }
      if (last && picks.at(-1)?.slot !== last) return fill(order); /* отложенное не пригодилось */
      const k = picks.length, most = Math.max(0, ...picks.map((p) => p.slot.rate));
      return { order, last, picks, filled: asked - left, miss: left < 0n ? -left : left, ...(k ? outcome(sum(picks, 'total') + about('buy', k, cfg), flows, about('claim', k, cfg), most, year) : { apr: null, times: [] }) };
    };
    /* До 1 % от запрошенной суммы - это она и есть: из таких подборов берём самый доходный, иначе самый близкий. Просят больше, чем есть, - меряем от
     * всего, что есть. Страница считает так же (miss в buyer.js), поэтому сумму, которую она назвала, можно купить. */
    const size = new Map(offers.map((o) => [o, want.spend != null ? total(o.locked, o.n, o.rate, o.free, cfg) : nominal(o.locked, o.free)])), all = [...size.values()].reduce((s, x) => s + x, 0n), goal = all < asked ? all : asked;
    const far = (x) => { const miss = x.filled > goal ? x.filled - goal : goal - x.filled; return miss * 100n > goal ? miss : 0n; };
    const best = (list) => list.reduce((a, b) => far(b) < far(a) || (far(b) === far(a) && b.apr > a.apr) ? b : a);

    /* Мелкие покупки съедает комиссия сети, а остаток запроса бывает меньше наименьшей покупки, поэтому порядка по доходности мало. Каждое из
     * лучших предложений ставим то первым, то последним и каждый порядок улучшаем: пробуем обойтись без одной из покупок. С полным перебором
     * сверено на случайных наборах. */
    const small = [...offers].sort((a, b) => least(a) < least(b) ? -1 : 1), able = small.filter((o) => least(o) * 100n <= asked * 101n), above = able.length ? small.slice(able.length, able.length + 1) : []; /* у остальных наименьшая покупка больше всей суммы: из них нужна только самая маленькая, вдруг она ближе */
    const base = able.length ? able : small.slice(0, 1), byApr = [...base].sort((a, b) => b.apr - a.apr), own = new Map(byApr.map((o) => [o, fill([o]).apr ?? -Infinity])), top = [...byApr].sort((a, b) => own.get(b) - own.get(a));
    const without = (order, o) => order.filter((x) => x !== o);
    const less = (x, o) => o === x.last ? fill(x.order) : fill(without(x.order, o), x.last); /* наград с каждым шагом меньше, поэтому шаги кончаются */
    const improve = (x) => { for (let was; was !== x;) { was = x; x = best([x, ...x.picks.map((p) => less(x, p.slot)).filter((y) => y.picks.length)]); } return x; };
    const orders = [[byApr], [top], [[...base].sort((a, b) => size.get(b) > size.get(a) ? 1 : -1)], ...top.slice(0, 8).flatMap((o) => [[[o, ...without(byApr, o)]], [without(byApr, o), o]]), ...above.map((o) => [[o]])];
    const { picks, miss, apr, times } = best(orders.map((x) => improve(fill(...x)))), parts = picks.map((p) => portions(p.slot, p.shares)), flows = together(parts);
    /* network - комиссии сети за всё время: за вывод платят только награды, где к нему что-то пришло. reserve - сколько нужно до первого вывода */
    const k = picks.length, spend = sum(picks, 'total'), paying = (from, to) => parts.filter((f) => f.slice(from, to).some((x) => x > 0n)).length;
    const fees = times.length ? times.reduce((s, t, i) => s + about('claim', paying(times[i - 1] || 0, t), cfg), about('buy', k, cfg)) : network(k);
    return { picks, spend, nominal: sum(picks, 'nominal'), fee: sum(picks, 'fee'), network: fees, reserve: network(k), profit: sum(picks, 'nominal') - spend - fees, apr, times, flows,
      short: miss * 100n > asked && picks.length > 0 && picks.every((p) => p.shares === p.slot.free), breakEven: breakEven(offers, network(1), cfg) };
  }
  /* Одна награда под всю сумму: самая доходная из тех, куда сумма входит целиком, а нет таких - ближайшая к ней */
  function single(offers, want, cfg) {
    const asked = want.spend ?? want.nominal, off = (x) => { const got = want.spend != null ? x.spend : x.nominal, miss = got > asked ? got - asked : asked - got; return miss * 100n > asked ? miss : 0n; };
    const tried = offers.map((slot) => { const x = plan([slot], want, cfg); return { slot, off: off(x), apr: x.apr }; });
    return tried.reduce((a, b) => b.off < a.off || b.off === a.off && b.apr > a.apr ? b : a).slot;
  }
  /* Самая маленькая покупка: 0,1 % награды или весь её остаток */
  const smallest = (offers, cfg) => offers.map((o) => total(o.locked, o.n, o.rate, Math.min(o.free, MIN_BUY), cfg)).reduce((a, x) => x < a ? x : a);
  /* Самая большая: всё, что продаётся, сколько войдёт в одну транзакцию */
  const largest = (offers, cfg) => plan(offers, { spend: offers.reduce((s, o) => s + total(o.locked, o.n, o.rate, o.free, cfg), 0n) }, cfg).spend;
  /* На сколько хватит GNK на кошельке, до сотых: из них платят и комиссии сети, а чем больше наград в покупке, тем они выше. Столько не продаётся -
   * весь остаток на рынке. null - кошелька нет или денег на нём меньше наименьшей покупки. */
  const CENT = UNIT / 100n, up = (v) => (v + CENT - 1n) / CENT * CENT;
  function afford(offers, cfg, balance) {
    let spend = offers.length && balance ? balance - BigInt(cfg.keepForFees) : 0n; const low = spend > 0n ? up(smallest(offers, cfg)) : 0n;
    if (spend <= 0n || spend < low) return null;
    let most = plan(offers, { spend }, cfg);
    while (most.spend + most.reserve > balance) most = plan(offers, { spend: spend = balance - most.reserve }, cfg);
    const top = most.short ? up(most.spend) : spend / CENT * CENT;
    return top < low ? null : top;
  }
  /* Ползунок суммы. Левый край - наименьшая покупка, правый - самая большая, на которую хватит и GNK на кошельке, и предложений (own - ответ afford).
   * own нет - правый край по предложениям: посчитать можно и без денег. Между краями до 500 круглых сумм: at(i) - сумма, of(spend) - её место.
   * null - покупка возможна только одна. */
  function scale(offers, cfg, own) {
    const low = up(smallest(offers, cfg)), top = own ?? up(largest(offers, cfg));
    if (top <= low) return null;
    const part = (top - low) / 200n, tens = 10n ** BigInt(String(part).length - 1), step = [CENT, ...[1n, 2n, 5n].map((k) => k * tens)].filter((x) => x === CENT || x <= part).reduce((a, x) => x > a ? x : a);
    const first = (low / step + 1n) * step, count = first < top ? 1 + Number((top - first + step - 1n) / step) : 1;
    return { count, at: (i) => i <= 0 ? low : i >= count ? top : first + step * BigInt(i - 1),
      of: (spend) => !spend || spend <= low ? 0 : up(spend) >= top ? count : Math.min(count - 1, Math.max(1, 1 + Math.round(Number(spend - first) / Number(step)))) };
  }
  /* С какой суммы хоть одно предложение приносит прибыль после всех комиссий; null - ни одно */
  function breakEven(offers, network, cfg) {
    const profit = (o, shares) => nominal(o.locked, shares) - total(o.locked, o.n, o.rate, shares, cfg) - network;
    const least = offers.filter((o) => profit(o, o.free) > 0n).map((o) => {
      let no = 0, yes = o.free;
      while (yes - no > 1) { const mid = (yes + no) >> 1; if (profit(o, mid) > 0n) yes = mid; else no = mid; }
      return total(o.locked, o.n, o.rate, Math.max(yes, Math.min(MIN_BUY, o.free)), cfg);
    });
    return least.length ? least.reduce((a, b) => b < a ? b : a) : null;
  }

  /* ---------- награды майнера ---------- */
  /* recipients: {эпоха: адрес}; не загружены - считаем, что назначено верно */
  function slotState(slot, epoch, recipients) {
    if (slot.opened != null) return slot.locked === 0n ? slot.extra ? 'rest' : 'ended' : slot.free === 0 ? 'soldout' : slot.forSale ? 'selling' : 'paused';
    if (epoch < slot.epoch) return !recipients || recipients[slot.epoch] === slot.vault ? 'ahead' : 'loose';
    if (epoch === slot.epoch) return 'running';
    if (slot.locked > 0n) return 'ready';
    /* награду платят в следующей эпохе; а если прошёл весь срок, она пришла и разморозилась, хотя продажу так и не открыли */
    return epoch - slot.epoch <= 1 ? 'arriving' : epoch - slot.epoch <= VESTING ? 'missing' : 'ended';
  }

  /* Какие эпохи подключить. Берём count ближайших, где ещё не всё готово; дальше 40 эпох сеть не назначает.
   *   create  - создать ящик и направить в него награду, одной транзакцией
   *   assign  - ящик уже есть, не хватает назначения
   *   skipped - награда назначена на чужой адрес, не трогаем. Майнер разрешил замену - страница убирает этот адрес из recipients
   *   entries - назначения для create и assign
   * vaults: {эпоха: адрес ящика}, посчитанные страницей. */
  function createPlan({ epoch, toEpoch, count, slots, recipients = {}, miner, vaults, guardBlocks = 40 }) {
    const out = { create: [], assign: [], skipped: [], entries: [] };
    /* эпоха вот-вот сменится: пока человек подписывает, ближайшая уже начнётся, и сеть откажет во всей транзакции */
    for (let e = epoch + (toEpoch < guardBlocks ? 2 : 1), left = count; e <= epoch + AHEAD && left > 0; e++) {
      const made = slots.some((s) => s.miner === miner && s.epoch === e), to = recipients[e], vault = vaults[e];
      if (!addressBytes(vault)) throw oops('нет адреса ящика');
      if (made && to === vault) continue;
      left--;
      if (to && to !== vault && to !== miner) { out.skipped.push(e); continue; }
      out[made ? 'assign' : 'create'].push(e);
      out.entries.push({ epoch: e, recipient: vault });
    }
    return out;
  }
  /* Не чужая ли мелочь лежит в ящике вместо награды. Часть порций могла уже разморозиться, последняя - только что. */
  function openCheck(slot, reward) {
    const due = reward ? reward.vesting || reward.work : 0n, left = BigInt(Math.max(0, VESTING - ((slot.now ?? slot.epoch + 1) - slot.epoch)));
    return slot.locked * 100n * BigInt(VESTING) < due * left * 95n ? 'less' : 'ok';
  }

  /* Ставка для награды, которую открывают с опозданием; flows - что ещё придёт. Рынок берёт скидку за 180 порций, сколько бы их ни осталось, и
   * опоздавший отдал бы лишнее. Порция через k эпох стоит 1 - ставка * k: ищем ставку, при которой цена равна сумме настоящих порций. */
  function lateRate(rate, flows) {
    const all = flows.reduce((s, x) => s + Number(x), 0), wait = flows.reduce((s, x, i) => s + Number(x) * (i + 1), 0);
    return all ? Math.min(rate, Math.round(rate * 2 * wait / all / (VESTING + 1))) : rate;
  }

  /* Адрес ящика, как его выводит сеть (Instantiate2) из кода ящика, адреса рынка, эпохи и адреса майнера.
   * Ответу узла об адресе страница не верит: награда, отправленная не туда, потеряна. */
  async function vaultAddress(market, checksum, miner, epoch) {
    const creator = addressBytes(market), owner = addressBytes(miner);
    if (!creator || !owner || !/^[0-9a-f]{64}$/.test(checksum || '') || !(epoch > 0)) throw oops('Не получилось проверить адрес ящика');
    const text = (s) => new TextEncoder().encode(s), code = Uint8Array.from(checksum.match(/../g), (x) => parseInt(x, 16)), salt = concat([u64(epoch), owner]);
    const key = concat([text('wasm'), new Uint8Array(1), u64(32), code, u64(creator.length), creator, u64(salt.length), salt, u64(0)]);
    return bech32('gonka', await sha256(concat([await sha256(text('module')), key])));
  }

  /* ---------- намерения купить ---------- */
  /* Ответ сайта VestSwap: {items: [{address, amount, discountBps, updatedAt}]}. Сервер чужой: строку, где хоть что-то не того вида, пропускаем.
   * Больше 50 % рынок не позволяет. Сверху - кому хватит меньшей скидки, из равных - у кого больше GNK. */
  function intents({ items }) {
    const good = (x) => x && isAddress(x.address) && /^[1-9]\d{0,23}$/.test(x.amount) && Number.isInteger(x.discountBps) && x.discountBps >= 0 && x.discountBps <= 5000 && Date.parse(x.updatedAt) > 0;
    return items.filter(good).map((x) => ({ address: x.address, amount: BigInt(x.amount), discount: x.discountBps / 100, at: Date.parse(x.updatedAt) }))
      .sort((a, b) => a.discount - b.discount || Number(b.amount - a.amount));
  }

  return { intents, price, marketFee, total, nominal, least, discount, rateFor, sharesForSpend, sharesForNominal, perYear, apr, claimTimes, outcome, paysIn, offerApr, withFlows, portions, offers, usual, about, plan, single, smallest, largest, afford, scale, slotState, createPlan, openCheck, lateRate, vaultAddress,
    ALL, MIN_BUY, MAX_RATE };
})();
if (typeof module !== 'undefined') module.exports = VestMarket;
