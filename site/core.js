/* Ядро сайта: адреса, транзакции, запросы к узлам Gonka, отправка. Без зависимостей. */
var VestCore = (function () {
  'use strict';
  const UNIT = 1000000000n, DENOM = 'ngonka';

  /* ---------- ошибки ---------- */
  /* Своя ошибка: текст уже для человека, explain его не меняет */
  const oops = (text, more) => Object.assign(new Error(text), { own: true }, more);
  const OFFLINE = 'Нет связи с сетью Gonka, попробуйте ещё раз';
  const PENDING = 'Предыдущая транзакция ещё не прошла, попробуйте через несколько секунд';
  const EMPTY = 'У этого адреса ещё нет GNK';
  const UNSEEN = 'Узел не показал, чем кончилась прошлая транзакция. Проверьте суммы';
  const REPLACED = 'Вместо этой транзакции прошла другая с того же адреса. Проверьте суммы и решите заново';
  const REASONS = [
    /* ответы рынка: его error.rs, кроме invalid config (бывает только при создании рынка) и двух отказов v4.1, которых сайт вызвать не может:
     * другой получатель при повторной покупке и GNK не к покупке */
    [/only the miner of this slot/, 'Это может сделать только майнер, чья это награда'],
    [/no epochs given or too many/, 'За один раз можно подключить от 1 до 40 эпох'],
    [/epoch \d+ has already started|is not in the future/, 'Только что началась новая эпоха. Нажмите ещё раз'],
    [/is too far ahead|max lookahead/, 'Подключить можно не дальше чем на 40 эпох вперёд'],
    [/slot for epoch \d+ already exists/, 'Эта эпоха уже подключена'],
    [/ppm per epoch is above the maximum/, 'Рынок не разрешает такую большую скидку'],
    [/has not arrived in the vault yet/, 'Награда ещё не пришла в ящик'],
    [/epoch \d+ has not ended yet/, 'Эпоха ещё не кончилась, её награды в ящике нет'],
    [/purchase is below the minimum/, 'Слишком маленькая покупка: можно от 0,1 % награды или весь остаток'],
    [/delivery address cannot be the market/, 'GNK нельзя отправить на адрес рынка или ящика'],
    [/cannot buy shares of their own slot/, 'Свою награду купить нельзя'],
    [/slot is already open/, 'Продажа этой награды уже открыта'],
    [/slot is not open for sale/, 'Эта награда сейчас не продаётся'],
    [/not enough unsold shares/, 'Столько уже не осталось: часть награды только что купили'],
    [/is above max_price/, 'Цена выросла, пока вы подписывали. Посмотрите новую и решите заново'],
    [/is below min_rate_ppm/, 'Майнер снизил скидку, пока вы подписывали. Посмотрите новую цену и решите заново'],
    [/is below min_nominal/, 'GNK в этой награде стало меньше, пока вы подписывали. Посмотрите новую сумму и решите заново'],
    [/exactly one coin of the market denom/, 'Приложено меньше GNK, чем стоит покупка'],
    [/no position in this slot/, 'У этого адреса нет покупки в этой награде'],
    [/nothing to pay out/, 'Забирать пока нечего'],
    [/is not allowed to receive funds/, 'Адрес получения не принимает GNK. Верните порции на свой кошелёк'],
    [/key: \[[\dA-F, ]*\] not found/, 'Такой награды на рынке нет'],
    /* сеть */
    [/can not instantiate/, 'Рынок сейчас не принимает новые награды'], /* автор кода закрыл создание ящиков */
    [/transfers are (restricted|currently disabled)|tx type not allowed|circuit breaker/i, 'Сеть Gonka сейчас остановила такие операции. Ваши GNK не пропадут, попробуйте позже'],
    [/path is not allowed from the contract/, 'После обновления сети рынок не отвечает. GNK остаются в ящиках, но забрать их можно будет, только когда сеть вернёт доступ. Попробуйте позже'],
    [/exceeds (wasm )?maximum/, 'Сеть сейчас не принимает такую комиссию. Попробуйте позже'],
    [/insufficient fee/i, 'Сеть подняла комиссию. Нажмите ещё раз'],
    [/out of gas/i, 'Комиссии не хватило, попробуйте ещё раз'],
    [/account sequence mismatch/i, 'С этого адреса уже отправлена другая транзакция, эта не отправлена. Проверьте суммы и решите заново'],
    [/account gonka1\w+ not found|unknown address/i, EMPTY],
    [/participant not found|permission/i, 'Этот адрес не зарегистрирован как майнер Gonka'],
    [/timeout height/i, 'Срок подписи вышел, транзакция не вошла в блок. GNK не списаны, нажмите ещё раз'],
    [/mempool is full/i, 'Сеть перегружена, попробуйте через минуту'],
    [/signature verification failed|pubkey does not match/i, 'Подпись не подошла. Проверьте, какой счёт выбран в кошельке'],
    /* кошелёк и браузер */
    [/wallet is locked|unlock/i, 'Кошелёк закрыт паролем. Откройте его и нажмите ещё раз'],
    [/signer (address )?mismatch/i, 'В кошельке выбран другой счёт. Нажмите ещё раз'],
    [/chain .*not supported|no (modular )?chain info|unknown chain/i, 'Кошелёк не знает сеть Gonka. Добавьте её и нажмите ещё раз'],
    [/only connects to https/i, 'GGWallet работает только на страницах https'],
    [/pending approval/i, 'Кошелёк ждёт вашего ответа на прошлый запрос. Откройте его'],
    [/timed out/i, 'Кошелёк не ответил. Откройте его и нажмите ещё раз'],
    [/reject|denied|cancel/i, 'Подпись отменена'],
    [/failed to fetch|networkerror|load failed/i, OFFLINE],
  ];
  /* Один и тот же отказ «не хватает» бывает про кошелёк и про ящик. Про ящик - когда платит он сам (dispatch) или когда забирают (what):
   * на нём чужие запертые GNK, у человека всё в порядке. Нехватка на комиссию сети приходит без номера сообщения. */
  function explain(e, what) {
    if (e?.own) return e.message;
    const s = String(e?.message || (typeof e === 'string' ? e : ''));
    if (/insufficient funds|spendable balance/i.test(s)) {
      return /message index/.test(s) && (/dispatch: /.test(s) || /claim|withdraw/.test(what || e?.what || ''))
        ? 'Ящик пока не может выплатить всё: на нём чужие запертые GNK. Ваша доля цела, пробуйте после каждой новой порции. Свои GNK туда не отправляйте: они достанутся майнеру' : 'Не хватает GNK';
    }
    if (/nothing to pay out/.test(s) && /,/.test(what || e?.what || '')) return 'Часть порций уже доставлена. Проверьте сумму и нажмите ещё раз'; /* забирали из нескольких ящиков */
    const known = REASONS.find(([re]) => re.test(s));
    /* Незнакомые слова показываем, только если их сказал кошелёк, он у человека свой. Узел чужой: взломанный написал бы от имени сайта что угодно,
     * хоть «переведите GNK на этот адрес» */
    return known ? known[1] : e?.wallet && s.slice(0, 200) || 'Не получилось';
  }

  /* ---------- байты ---------- */
  const enc = new TextEncoder();
  function concat(parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  const toBase64 = (b) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(''));
  const fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  function varint(v) {
    v = BigInt(v);
    if (v < 0n || v >> 64n) throw oops('число вне допустимых пределов');
    const out = [];
    while (v >= 128n) { out.push(Number(v & 127n) | 128); v >>= 7n; }
    out.push(Number(v));
    return Uint8Array.from(out);
  }
  /* Поля protobuf: число, байты, строка. Пустое поле не пишется, как и в самой сети. */
  const fNum = (n, v) => BigInt(v) === 0n ? new Uint8Array(0) : concat([varint(n << 3), varint(v)]);
  const fBytes = (n, b, keepEmpty) => !b.length && !keepEmpty ? new Uint8Array(0) : concat([varint(n << 3 | 2), varint(b.length), b]);
  const fStr = (n, s) => fBytes(n, enc.encode(s));

  /* Ключи по алфавиту: сеть сверяет подпись именно с таким текстом */
  function sorted(x) {
    if (Array.isArray(x)) return x.map(sorted);
    if (!x || typeof x !== 'object') return x;
    return Object.fromEntries(Object.keys(x).sort().filter((k) => x[k] !== undefined).map((k) => [k, sorted(x[k])]));
  }
  const canonical = (x) => JSON.stringify(sorted(x)).replace(/[&<>]/g, (c) => '\\u00' + c.charCodeAt(0).toString(16));

  /* ---------- адреса ---------- */
  const B32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l', G32 = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  function polymod(values) {
    let c = 1;
    for (const v of values) {
      const b = c >>> 25;
      c = ((c & 0x1ffffff) << 5) ^ v;
      G32.forEach((g, j) => { if ((b >>> j) & 1) c ^= g; });
    }
    return c >>> 0;
  }
  const prefixBits = (p) => { const codes = Array.from(p, (c) => c.charCodeAt(0)); return [...codes.map((c) => c >> 5), 0, ...codes.map((c) => c & 31)]; };
  function regroup(data, from, to, pad) {
    const out = [], max = (1 << to) - 1;
    let acc = 0, bits = 0;
    for (const x of data) { acc = (acc << from) | x; bits += from; while (bits >= to) { bits -= to; out.push((acc >> bits) & max); } }
    if (pad) { if (bits) out.push((acc << (to - bits)) & max); } else if (bits >= from || ((acc << (to - bits)) & max)) return null;
    return out;
  }
  function bech32(prefix, bytes) {
    const data = regroup(bytes, 8, 5, true), sum = polymod([...prefixBits(prefix), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
    for (let i = 0; i < 6; i++) data.push((sum >>> (5 * (5 - i))) & 31);
    return prefix + '1' + data.map((d) => B32[d]).join('');
  }
  /* Байты адреса gonka1… или null: проверяются вид, контрольная сумма и длина (20 байт - счёт, 32 - контракт) */
  function addressBytes(a) {
    if (typeof a !== 'string' || a.length > 90 || !/^gonka1[02-9ac-hj-np-z]{38,}$/.test(a)) return null;
    const data = Array.from(a.slice(6), (c) => B32.indexOf(c));
    if (polymod([...prefixBits('gonka'), ...data]) !== 1) return null;
    const b = regroup(data.slice(0, -6), 5, 8, false);
    return b && (b.length === 20 || b.length === 32) ? Uint8Array.from(b) : null;
  }
  const isAddress = (a, size) => { const b = addressBytes(a); return !!b && (!size || b.length === size); };
  const sha256 = async (b) => new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', b));
  /* Число восемью байтами, старший первый */
  function u64(n) { const out = new Uint8Array(8); for (let i = 7; i >= 0; i--) { out[i] = n % 256; n = Math.floor(n / 256); } return out; }
  /* Слово для оболочки в одинарных кавычках: внутри них оболочка ничего не выполняет */
  const shellQuote = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

  /* ---------- сообщения ---------- */
  /* GNK прикладываются только к покупке: другой вызов с деньгами v4.1 отклонит, а v2 и v4 примут и не вернут */
  function execute(sender, contract, msg, ngonka) {
    if (ngonka && !msg.buy) throw oops('GNK можно приложить только к покупке');
    return { kind: 'execute', sender, contract, msg, funds: ngonka ? [{ denom: DENOM, amount: String(ngonka) }] : [] };
  }
  /* entries: [{epoch, recipient}]; пустой recipient убирает назначение */
  const recipients = (creator, entries) => ({ kind: 'recipients', creator, entries });
  /* Вид сообщения и сколько в нём эпох: по ним считаются комиссия и понятный отказ */
  const actionOf = (m) => m.kind === 'execute' ? Object.keys(m.msg)[0] : m.kind;
  const epochsIn = (m) => (m.entries || (m.msg.create_slots || {}).epochs || []).length;

  const coin = (c) => concat([fStr(1, c.denom), fStr(2, c.amount)]);
  function encodeMsg(m) {
    let url, body;
    if (m.kind === 'execute') {
      url = '/cosmwasm.wasm.v1.MsgExecuteContract';
      body = [fStr(1, m.sender), fStr(2, m.contract), fStr(3, JSON.stringify(sorted(m.msg))), ...m.funds.map((c) => fBytes(5, coin(c), true))];
    } else if (m.kind === 'recipients') {
      url = '/inference.inference.MsgSetClaimRecipients';
      body = [fStr(1, m.creator), ...m.entries.map((e) => fBytes(2, concat([fNum(1, e.epoch), fStr(2, e.recipient)]), true))];
    } else throw oops('неизвестное сообщение');
    return concat([fStr(1, url), fBytes(2, concat(body))]);
  }
  /* То же сообщение в виде, который показывает и подписывает кошелёк */
  function aminoMsg(m) {
    if (m.kind === 'execute') return { type: 'wasm/MsgExecuteContract', value: { sender: m.sender, contract: m.contract, msg: m.msg, funds: m.funds } };
    if (m.kind !== 'recipients') throw oops('неизвестное сообщение');
    const entries = m.entries.map((e) => ({ epoch: String(e.epoch), recipient: e.recipient || undefined }));
    return { type: '/inference.inference.MsgSetClaimRecipients', value: { creator: m.creator, entries } };
  }
  /* until - последний блок, в который сеть её возьмёт; нет - без срока */
  const txBody = (msgs, memo, until) => concat([...msgs.map((m) => fBytes(1, encodeMsg(m))), fStr(2, memo || ''), fNum(3, until || 0)]);
  /* Без pubkey - только для пробы у узла: комиссию видно и тому, кто смотрит страницу по чужому адресу */
  function authInfo(pubkey, sequence, gas, fee) {
    const key = pubkey ? concat([fStr(1, '/cosmos.crypto.secp256k1.PubKey'), fBytes(2, fBytes(1, pubkey))]) : new Uint8Array(0);
    const mode = fBytes(1, fNum(1, 127)); /* SIGN_MODE_LEGACY_AMINO_JSON */
    const signer = concat([fBytes(1, key), fBytes(2, mode), fNum(3, sequence)]);
    return concat([fBytes(1, signer), fBytes(2, concat([...fee.map((c) => fBytes(1, coin(c))), fNum(2, gas)]), true)]);
  }
  const txRaw = (body, auth, signature) => concat([fBytes(1, body), fBytes(2, auth), fBytes(3, signature, true)]);
  const signDoc = (msgs, p) => sorted({ account_number: String(p.accountNumber), chain_id: p.chainId, fee: { amount: p.fee, gas: String(p.gas) },
    memo: p.memo || '', msgs: msgs.map(aminoMsg), sequence: String(p.sequence), ...(p.until && { timeout_height: String(p.until) }) });

  /* ---------- суммы ---------- */
  /* Запись чисел зависит от языка страницы. По умолчанию русская: 1 234,5 */
  const RU = { id: 'ru', dates: 'ru-RU', dot: ',', group: '\u00a0' };
  const LANGS = { ru: RU, en: { id: 'en', dates: 'en-GB', dot: '.', group: ',' }, zh: { id: 'zh', dates: 'zh-CN', dot: '.', group: ',' } };
  let LANG = RU;
  const language = (id) => { LANG = LANGS[id] || LANG; };
  const fixed = (x, d) => x.toFixed(d).replace('.', LANG.dot);
  const date = (t, o) => new Date(t).toLocaleDateString(LANG.dates, { timeZone: 'UTC', ...o });
  /* День по часам читателя. Год пишем, только когда без него не понять */
  const dayAt = (t) => date(t, { timeZone: undefined, day: 'numeric', month: 'long', ...(Date.now() - t > 300 * 864e5 && { year: 'numeric' }) });
  /* «7–11 января», «30 декабря – 5 января», один и тот же день - один раз. Готовое formatRange через Новый год дописывает год, а по-китайски пишет 1/7.
   * По-китайски после «至» - невидимое место переноса: пробелов там нет, и на узком экране строка не делилась */
  function days(from, to) {
    const [a, b] = [from, to].map((t) => date(t, { day: 'numeric', month: 'long' })), month = (s) => s.replace(/^\d+/, '');
    return a === b ? a : LANG.id === 'zh' ? a + '至\u200b' + b : month(a) === month(b) ? parseInt(a, 10) + '–' + b : a + ' – ' + b;
  }
  /* Форма слова после числа: 1 эпоха, 2 эпохи, 5 эпох. Дробное число берёт вторую форму. */
  function plural(n, one, few, many) {
    if (LANG.id !== 'ru') return n === 1 ? one : many;
    const a = n % 10, b = n % 100;
    return n % 1 ? few : a === 1 && b !== 11 ? one : a > 1 && a < 5 && (b < 12 || b > 14) ? few : many;
  }
  /* Сумма из поля ввода или null */
  function parseGnk(text) {
    let s = String(text == null ? '' : text).replace(/\s/g, '');
    /* запятая в английской и китайской записи делит тысячи; иначе сумма непонятна, и её лучше не угадывать: 0,500 - это не 500 */
    if (LANG.id === 'ru') s = s.replace(',', '.');
    else if (s.includes(',')) { if (!/^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(s)) return null; s = s.replace(/,/g, ''); }
    if (!/^\d+(\.\d{0,9})?$/.test(s)) return null;
    const [whole, part = ''] = s.split('.');
    return BigInt(whole) * UNIT + BigInt(part.padEnd(9, '0'));
  }
  function formatGnk(v, digits) {
    v = BigInt(v);
    const minus = v < 0n;
    if (minus) v = -v;
    if (digits == null) digits = v >= 1000n * UNIT ? 0 : v >= 100n * UNIT ? 1 : v >= UNIT / 100n ? 2 : 4;
    const s = (v / 10n ** BigInt(9 - digits)).toString().padStart(digits + 1, '0'); /* вниз: не показываем больше, чем есть */
    const whole = digits ? s.slice(0, -digits) : s, part = digits ? s.slice(-digits).replace(/0+$/, '') : '';
    const text = whole.replace(/\B(?=(\d{3})+$)/g, LANG.group) + (part ? LANG.dot + part : '');
    return (minus && text !== '0' ? '\u2212' : '') + text;
  }

  /* Что было на экране в прошлый раз: показываем сразу, пока грузится новое. id - рынок, версия, адрес: чужие данные не годятся. */
  function memo(name, id, life = 1) {
    const key = 'vest-seen-' + name, DAY = 864e5; /* life - сколько дней помнить */
    return {
      get() {
        try {
          const x = JSON.parse(localStorage.getItem(key), (k, v) => v && typeof v === 'object' && typeof v.$n === 'string' ? BigInt(v.$n) : v);
          return x && x.id === id && Date.now() - x.at < life * DAY ? x.data : null;
        } catch { return null; }
      },
      set(data) {
        try { localStorage.setItem(key, JSON.stringify({ id, at: Date.now(), data }, (k, v) => typeof v === 'bigint' ? { $n: String(v) } : v)); } catch { /* хранилище закрыто */ }
      },
    };
  }
  const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

  /* ---------- ответы сети в виде, с которым работают страницы ---------- */
  /* Рынков несколько, и номера наград у каждого свои. id - номер на сайте: у нынешнего рынка он тот же, что в контракте, у прежних сдвинут.
   * no и market - номер в контракте и адрес рынка, с ними собирают вызов. old - прежний рынок: там сайт ничего нового не продаёт. */
  const SPAN = 1e9, at = (place, no) => ({ no: Number(no), market: place.address, old: place.i > 0 }), idOf = (place, no) => place.i * SPAN + Number(no);
  function slotFrom(x, place) {
    const s = x.slot, sold = Number(s.sold_shares), opened = s.activated_epoch == null ? null : Number(s.activated_epoch);
    return { id: idOf(place, s.id), ...at(place, s.id), miner: s.miner, epoch: Number(s.epoch), vault: s.vault, rate: Number(s.rate_ppm), forSale: s.for_sale, opened, end: Number(s.end_epoch),
      sold, free: 1000000 - sold, holders: Number(s.holders), locked: BigInt(x.locked), n: Number(x.remaining_epochs), now: Number(x.current_epoch),
      extra: BigInt(s.extra), claimable: BigInt(x.miner_claimable), proceeds: BigInt(s.proceeds), fullPrice: BigInt(x.full_price) };
  }
  const positionFrom = (x, place) => ({ slotId: idOf(place, x.slot_id), ...at(place, x.slot_id), shares: Number(x.position.shares), claimable: BigInt(x.claimable), received: BigInt(x.position.received),
    paid: BigInt(x.position.paid), recipient: x.position.recipient, auto: x.position.auto });
  function accountFrom(j) {
    const a = j.account.base_account || j.account.base_vesting_account?.base_account || j.account;
    /* номер - строкой: с v0.2.18 у новых счетов он больше 9 * 10^18, число его округлит, и подпись не подойдёт */
    return { number: String(a.account_number), sequence: Number(a.sequence || 0), pubkey: a.pub_key?.key ? fromBase64(a.pub_key.key) : null };
  }
  const attributes = (event) => Object.fromEntries((event.attributes || []).map((a) => [a.key, a.value]));
  const eventsOf = (tx, type) => Number(tx.code) ? [] : (tx.events || []).filter((e) => e.type === type).map(attributes);
  const amountOf = (s) => BigInt((/(?:^|,)(\d+)ngonka(?:,|$)/.exec(s) || [])[1] || 0);
  /* Комиссия сети и кто её заплатил. Заявленная списывается вся, сколько бы газа ни ушло */
  function feeFrom(tx) { const a = eventsOf(tx, 'tx').find((x) => x.fee_payer) || {}; return { by: a.fee_payer, sum: amountOf(a.fee) }; }
  /* Покупки из одной транзакции: только события этого рынка и только если она выполнилась. fee - комиссия рынка вместе с комиссией сайта (site),
   * network - сколько покупатель заплатил сети, поровну на покупки этой транзакции на всех рынках places */
  function buysFrom(tx, place, places = [place]) {
    const all = eventsOf(tx, 'wasm').filter((a) => a.action === 'buy' && places.some((x) => x.address === a._contract_address)), list = all.filter((a) => a._contract_address === place.address), paid = feeFrom(tx);
    return list.map((a) => ({ hash: tx.txhash, time: Date.parse(tx.timestamp), slotId: idOf(place, a.slot_id), shares: Number(a.shares), epoch: Number(a.epoch), nominal: BigInt(a.nominal), price: BigInt(a.price), fee: BigInt(a.fee),
      site: BigInt(a.interface_fee || 0), network: paid.by === a.buyer ? paid.sum / BigInt(all.length) : 0n, n: Number(a.remaining_epochs), rate: Number(a.rate_ppm), buyer: a.buyer, miner: a.miner }));
  }
  /* Сколько ящик выплатил на адрес в этой транзакции. fee - кто и сколько заплатил за неё сети: раздаёт порции и бот автора рынка */
  function payFrom(tx, vault, to) {
    const amount = eventsOf(tx, 'transfer').filter((a) => a.sender === vault && a.recipient === to).reduce((sum, a) => sum + amountOf(a.amount), 0n);
    return amount ? [{ hash: tx.txhash, time: Date.parse(tx.timestamp), vault, to, amount, fee: feeFrom(tx) }] : [];
  }

  /* ---------- сеть ---------- */
  const INFERENCE = '/productscience/inference/inference/', TXS = '/cosmos/tx/v1beta1/txs';

  /* Сколько газа заявить, если проба назвала used. Платится всё заявленное. В блоке уходит больше, чем в пробе: тысяч на 16 всегда и ещё до 22 тысяч
   * на каждую покупку, если майнер успел поднять скидку и рынок вернул сдачу. Для одного действия нужна четверть сверху, для большой пачки
   * хватает десятой части и gas.large[1]: проверено на 284 замерах. Без вызова контракта газ в тысячу раз дешевле, запас там больше. */
  function declared({ factor, extra, large: [part, add], max }, used, plain) {
    return Math.min(max, Math.ceil(plain ? used * factor + extra : Math.min(used * factor, used * part + add)));
  }

  /* cfg - site/mainnet.json. cfg.ms, если есть, меняет сроки ожидания MS. */
  function client(cfg) {
    const places = [cfg.market, ...cfg.earlier || []].map((m, i) => ({ ...m, i })), [main] = places;
    /* wait - один ответ, quick - он же, пока не выяснилось, что медленно отвечают все, total - запрос со всеми повторами, ask - вопрос всем узлам
     * сразу, poll - между проверками блока, again - между отправками тех же байтов. Сколько после отправки ждать: lost - пока номер счёта прежний,
     * gone - если номер уже занят, а транзакцию узлы не показывают */
    const MS = { wait: 15000, quick: 4000, total: 45000, retry: 300, ask: 6000, poll: 1500, again: 12000, slow: 30000, lost: 90000, gone: 300000, ...cfg.ms };
    let slow = false, first = 0; /* с какого узла начинаем: не ответивший уходит в конец */
    const nodes = () => cfg.rest.map((_, i) => cfg.rest[(first + i) % cfg.rest.length]);

    async function once(base, path, body, ms) {
      const opts = { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout?.(Math.max(1000, Math.min(MS.wait, ms))) };
      if (body) Object.assign(opts, { method: 'POST', body: JSON.stringify(body), headers: { ...opts.headers, 'Content-Type': 'application/json' } });
      let r, text, json = null;
      try { r = await fetch(base + path, opts); text = await r.text(); } catch (e) { throw oops(OFFLINE, { retry: true, cause: e }); }
      try { json = JSON.parse(text); } catch { /* не JSON: ответил не узел, а то, что стоит перед ним */ }
      if (!json || r.status === 429 || r.status >= 502 || (r.ok && json.code && json.message)) throw oops(OFFLINE, { retry: true, status: r.status });
      if (!r.ok) throw Object.assign(new Error(json.message || 'HTTP ' + r.status), { status: r.status });
      return json;
    }
    /* Узлы часто отвечают 503: повторяем на следующем. Молчащий узел не держит страницу: весь запрос со всеми повторами - до 45 с. */
    async function api(path, body) {
      for (let tries = 1, until = Date.now() + MS.total; ; tries++) {
        const base = nodes()[0];
        if (tries > cfg.rest.length) slow = true;
        try { return await once(base, path, body, Math.min(slow ? MS.wait : MS.quick, until - Date.now())); } catch (e) {
          /* Отказ рынка, «нет такого» и отказ в пробе скажет любой узел (с большой буквы, Not Found, отвечает не сеть, а сервер перед ней).
           * Прочие отказы - беда этого узла, спрашиваем остальных. */
          const same = body || /contract failed|out of gas|not found/.test(e.message);
          if (tries > (e.retry ? 7 : same ? 0 : cfg.rest.length - 1) || Date.now() > until) throw e;
          if (base === nodes()[0]) first++; /* соседний запрос мог уже перейти на следующий узел */
          await pause(Math.min(4000, MS.retry * tries * tries));
        }
      }
    }
    /* Один вопрос всем узлам, null - узел не ответил. Поиск транзакций есть не у всех, и пустой ответ одного ещё ничего не значит. */
    const ask = (path) => Promise.all(cfg.rest.map((base) => once(base, path, null, MS.ask).catch(() => null)));
    /* В том, от чего зависят деньги, одному узлу не верим: он мог отстать или солгать. Берём ответ, который слово в слово дали двое. Ответил один -
     * верим ему; разошлись - скоро спросим ещё раз: один мог просто не успеть за другим. */
    async function vote(path) {
      for (let tries = 1; ; tries++) {
        const said = new Map(), agreed = await new Promise((ok) => {
          Promise.all(cfg.rest.map((base) => once(base, path, null, MS.wait).then((j) => { const key = canonical(j); if (said.has(key)) ok(j); said.set(key, j); }, () => { /* не ответил */ })))
            .then(() => ok(said.size === 1 ? [...said.values()][0] : null));
        });
        if (agreed) return agreed;
        if (!said.size) return api(path); /* может быть, такого и нет: обычный запрос это скажет */
        if (tries > 2) throw oops(OFFLINE);
        await pause(MS.poll);
      }
    }
    const heights = async () => (await ask(INFERENCE + 'epoch_info')).map((j) => Number(j?.block_height) || 0); /* 0 - узел не ответил */
    /* От отставшего узла уходим: начинаем с того, чья высота не меньше, чем у второго по высоте. Страница этого не ждёт. */
    const catchUp = () => heights().then((at) => {
      const second = [...at].sort((a, b) => b - a)[1];
      while (at[first % at.length] < second - 10) first++;
    });
    /* Дошли ли до этого блока двое. Пока нет, старый остаток слово в слово повторили бы два отставших. Ответил один узел - судим по нему. */
    const reached = (height) => new Promise((ok) => {
      let there = 0, said = 0;
      Promise.all(cfg.rest.map((base) => once(base, INFERENCE + 'epoch_info', null, MS.ask).then((j) => { said++; if (Number(j.block_height) >= height && ++there > 1) ok(true); }, () => { /* не ответил */ })))
        .then(() => ok(there > 0 && there >= Math.min(2, said)));
    });
    /* null вместо ошибки, если узел ответил, что такого нет */
    const maybe = (path, get = api) => get(path).catch((e) => { if (e.status === 404) return null; throw e; });

    const CONTRACT = '/cosmwasm/wasm/v1/contract/';
    const smart = async (msg, get = api, place = main) => (await get(CONTRACT + place.address + '/smart/' + encodeURIComponent(btoa(JSON.stringify(msg))))).data;
    /* Открытое состояние контракта: значение ключа, разобранное из JSON, или null */
    async function raw(key, place = main) {
      const { data } = await vote(CONTRACT + place.address + '/raw/' + encodeURIComponent(key));
      return data ? JSON.parse(atob(data)) : null;
    }
    /* Те ли это рынки. Ошибка с broken - не те, подписывать нельзя; без broken - узел не ответил. */
    const verify = () => Promise.all(places.map(async (place) => {
      const [info, config] = await Promise.all([vote(CONTRACT + place.address), smart({ config: {} }, vote, place)]);
      const { code_id: code, admin } = info.contract_info || {};
      if (Number(code) !== place.codeId) throw oops('у рынка другой код', { broken: true });
      if (admin) throw oops('у рынка появился администратор', { broken: true });
      if (canonical(config) !== canonical(place.config)) throw oops('у рынка другие настройки', { broken: true });
    }));
    /* Ящик создал рынок, но голосование сети может заменить и его код, не трогая рынок: порции тогда уйдут не покупателю */
    async function sound(vault) {
      const { code_id: code, admin } = (await vote(CONTRACT + vault)).contract_info || {};
      return Number(code) === main.config.vault_code_id && !admin;
    }
    /* Цену газа, его предел и длину эпохи меняет голосование, и так уже было: берём их у сети, а числа из файла - только если она их не назвала.
     * Больше чем десятикратной цене не верим: ошибиться мог узел, а платит человек. */
    const { epochHours, gas: { wasmPrice, plainPrice, max } } = cfg;
    function follow({ epoch_params: epoch, fee_params: fees }) {
      const group = (name) => fees?.groups?.find((x) => x.name === name);
      const price = (name, was) => group(name) ? Math.max(1, Math.min(10 * wasmPrice, fees.enabled_fee_groups.includes(name) ? Number(group(name).min_gas_price) : 0)) : was;
      Object.assign(cfg.gas, { wasmPrice: price('wasm', wasmPrice), plainPrice: price('epoch', plainPrice), max: Math.min(max, Number(group('wasm')?.max_gas) || max) });
      cfg.epochHours = epochHours * Number(epoch.epoch_length) / cfg.epochBlocks;
    }
    /* Порция приходит раньше, чем меняется номер эпохи: на этот промежуток указывает window. Сроки - epoch_context.go в коде сети Gonka.
     * Узел может отставать, поэтому из двух ответов берём больший номер: по нему цена не ниже, и начатую эпоху майнер не подключит. */
    async function epochInfo() {
      catchUp();
      const [now, info] = await Promise.all([api(INFERENCE + 'get_current_epoch'), api(INFERENCE + 'epoch_info')]);
      follow(info.params);
      const p = info.params.epoch_params, len = Number(p.epoch_length), height = Number(info.block_height);
      const portion = Number(p.poc_stage_duration) + Number(p.poc_validation_delay) + Number(p.poc_validation_duration), change = portion + Number(p.set_new_validators_delay);
      const last = Number(info.latest_epoch.index), start = Number(info.latest_epoch.poc_start_block_height);
      const epoch = Math.max(Number(now.epoch), height < start + change ? last - 1 : last), next = start + (epoch + 1 - last) * len;
      const toUnlock = next + portion - height, window = toUnlock <= 0;
      return { epoch, height, toUnlock: window ? toUnlock + len : toUnlock, toEpoch: next + change - height, window, len };
    }
    /* Награды всех рынков. Сколько их, видно в открытом состоянии (номер следующей), поэтому страницы просим сразу все. sure - перед подписью:
     * каждую страницу должны подтвердить два узла */
    const slots = async (sure) => (await Promise.all(places.map((place) => slotsOf(place, sure)))).flat();
    async function slotsOf(place, sure) {
      const last = (await raw('bmV4dF9pZA==', place) || 1) - 1;
      const load = async (size) => {
        const starts = Array.from({ length: Math.ceil(last / size) }, (_, i) => i * size);
        return (await Promise.all(starts.map((from) => smart({ slots: { start_after: from || null, limit: size } }, sure ? vote : api, place)))).flat().map((x) => slotFrom(x, place));
      };
      try { return await load(cfg.pageSize || 100); } catch (e) { if (!/out of gas/i.test(e.message)) throw e; return load(30); }
    }
    const positions = async (holder) => (await Promise.all(places.map((place) => positionsOf(place, holder)))).flat();
    async function positionsOf(place, holder) {
      for (const all = []; ;) {
        const page = await smart({ positions: { holder, start_after: all.length ? all[all.length - 1].no : null, limit: 100 } }, vote, place);
        all.push(...page.map((x) => positionFrom(x, place)));
        if (page.length < 100) return all;
      }
    }
    async function quote(slotId, shares) {
      const q = await smart({ quote: { slot_id: slotId, shares, interface_fee: null } }).catch((e) => { throw /has not arrived in the vault/.test(e.message) ? oops('Это предложение закончилось') : e; });
      return { price: BigInt(q.price), fee: BigInt(q.fee), total: BigInt(q.total), locked: BigInt(q.locked), n: Number(q.remaining_epochs) };
    }
    const balance = async (a) => BigInt((await vote(`/cosmos/bank/v1beta1/balances/${a}/by_denom?denom=${DENOM}`)).balance.amount);
    async function account(a) {
      const j = await maybe('/cosmos/auth/v1beta1/accounts/' + a, vote);
      if (!j) throw oops(EMPTY);
      return accountFrom(j);
    }
    /* Награда майнера за эпоху по сводке сети или null. work - плата за запросы, записанная к награде: она запирается вместе с ней. Остальная плата приходит сразу и свободной. */
    async function reward(miner, epoch) {
      const s = (await maybe(`${INFERENCE}epoch_performance_summary/${epoch}/${miner}`))?.epochPerformanceSummary;
      return s ? { vesting: BigInt(s.rewarded_coins), work: BigInt(s.earned_coins), claimed: s.claimed } : null;
    }
    const participant = async (a) => !!(await maybe(INFERENCE + 'participant/' + a));
    async function claimRecipients(miner) {
      const j = await vote(INFERENCE + 'list_claim_recipients/' + miner);
      return Object.fromEntries((j.entries || []).map((x) => [Number(x.epoch), x.recipient.toLowerCase()]));
    }
    /* Порции, которые ещё придут в ящик: первая - в ближайшую разморозку */
    async function schedule(vault) {
      const j = await vote('/productscience/inference/streamvesting/vesting_schedule/' + vault);
      return (j.vesting_schedule.epoch_amounts || []).map((x) => (x.coins || []).reduce((sum, c) => c.denom === DENOM ? sum + BigInt(c.amount) : sum, 0n));
    }
    /* Последние покупки на всех рынках, null - поиск не ответил */
    async function trades(limit = 20) {
      const lists = await Promise.all(places.map((place) => tradesOf(place, limit))), found = lists.flatMap((x) => x || []).sort((a, b) => b.time - a.time);
      return found.length || lists.every(Boolean) ? found.slice(0, limit) : null;
    }
    /* Узел без поиска или без учёта условия вернёт чужое: такому ответу не верим. */
    async function tradesOf(place, limit) {
      const query = encodeURIComponent(`wasm._contract_address='${place.address}' AND wasm.action='buy'`);
      let empty = null;
      for (const base of nodes()) {
        const j = await once(base, `${TXS}?query=${query}&order_by=ORDER_BY_DESC&limit=${limit}`, null, MS.wait).catch(() => null);
        const txs = j?.tx_responses, found = (txs || []).flatMap((tx) => buysFrom(tx, place, places));
        if (found.length) return found;
        if (txs?.length === 0) empty = [];
      }
      return empty;
    }
    /* Все транзакции по условию, новые первыми; null - поиск не ответил ни у кого. Узлы помнят историю на разную глубину, поэтому складываем ответы всех.
     * Молчащего ждём недолго, а промолчал и в прошлый раз - почти не ждём. Ответ его не пропадёт: выполненная транзакция уже не изменится, и следующий такой же поиск начнёт с найденного.
     * Условия узел ищет внутри одного события, о двух разных событиях спрашивать бесполезно. Не дальше 10 страниц по 100. */
    const searched = new Map(); let late = false;
    async function search(query) {
      const found = searched.get(query) || new Map(), url = `${TXS}?query=${encodeURIComponent(query)}&order_by=ORDER_BY_DESC&limit=100&page=`;
      const read = async (base, page) => { for (let tries = 1; ; tries++) try { return await once(base, url + page, null, MS.wait); } catch (e) { if (!e.retry || tries > 2) return null; await pause(MS.retry * tries * tries); } };
      let first; const some = new Promise((ok) => { first = ok; });
      const all = cfg.rest.map(async (base) => {
        for (let page = 1, got = 0; page <= 10; page++) {
          const j = await read(base, page), list = j?.tx_responses;
          if (!Array.isArray(list)) return;
          list.forEach((tx) => found.set(tx.txhash, tx)); searched.set(query, found); got += list.length;
          if (!list.length || got >= Number(j.total)) break;
        }
        first();
      });
      let done = false; await Promise.race([Promise.all(all).then(() => { done = true; }), some.then(() => pause(late ? MS.retry : MS.quick))]); late = !done;
      return searched.has(query) ? [...found.values()].sort((a, b) => b.height - a.height) : null;
    }
    /* Сделки адреса: as - 'buyer' его покупки, 'miner' его продажи. И выплаты из ящика на адрес */
    async function deals(who, as) {
      const lists = await Promise.all(places.map(async (place) => (await search(`wasm._contract_address='${place.address}' AND wasm.action='buy' AND wasm.${as}='${who}'`))?.flatMap((tx) => buysFrom(tx, place, places))));
      return lists.some(Boolean) ? lists.flatMap((x) => x || []).filter((x) => x[as] === who) : null;
    }
    const payouts = async (vault, to) => (await search(`transfer.sender='${vault}' AND transfer.recipient='${to}'`))?.flatMap((tx) => payFrom(tx, vault, to)) ?? null;

    /* ---------- отправка ---------- */
    /* Покупка на нынешнем рынке; slot - каким его видел человек. Три предела, и рынок откажет, если нарушен хоть один: заплатить не больше pay,
     * скидка не ниже этой, GNK не меньше get. Имена пределов сверены с байт-кодом рынка. */
    const purchase = (sender, slot, shares, pay, get) => execute(sender, main.address, { buy: { slot_id: slot.no, shares, max_price: String(pay), recipient: null, interface_fee: null, min_rate_ppm: slot.rate, min_nominal: String(get) } }, pay);
    /* Вызов контракта делает дорогой всю транзакцию */
    const gasPrice = (msgs) => msgs.some((m) => m.kind === 'execute') ? cfg.gas.wasmPrice : cfg.gas.plainPrice;
    /* Больше честный вызов не расходует: [на сообщение, на каждую эпоху в нём]. Комиссию платит подписавший,
     * и узел, который лжёт о расходе, без этого предела раздул бы её до 10 GNK. */
    const gasLimit = (msgs) => msgs.reduce((sum, m) => { const [one, each] = cfg.gas.limit[actionOf(m)]; return sum + one + each * epochsIn(m); }, 0);

    /* key: {address, pubkey}. Проба у узла: {gas, fee, account}, ничего не подписывается и не отправляется. */
    async function estimate(key, msgs) {
      const what = String(msgs.map(actionOf)), most = gasLimit(msgs);
      let acc, have;
      try {
        [acc, have] = await Promise.all([account(key.address), balance(key.address)]);
        const trial = toBase64(txRaw(txBody(msgs), authInfo(key.pubkey || acc.pubkey, acc.sequence, 0, [{ denom: DENOM, amount: '1' }]), new Uint8Array(0)));
        for (let i = 0; i < cfg.rest.length; i++, first++) {
          const used = Number((await api('/cosmos/tx/v1beta1/simulate', { tx_bytes: trial })).gas_info?.gas_used);
          if (!(used > 0 && used <= most)) continue; /* этот узел раздувает комиссию: спрашиваем следующий */
          if (used > cfg.gas.max) throw oops('Сеть сейчас не принимает такую комиссию. Попробуйте позже'); /* предел газа снизили голосованием */
          const price = gasPrice(msgs), gas = declared(cfg.gas, used, price === cfg.gas.plainPrice), fee = BigInt(gas) * BigInt(price);
          /* Проба идёт почти без комиссии. Если на неё не останется, транзакция не выполнится, а комиссия сгорит. */
          const spend = msgs.flatMap((m) => m.funds || []).reduce((sum, c) => sum + BigInt(c.amount), 0n);
          if (have < spend + fee) throw oops(spend ? 'Не хватает GNK: кроме цены нужна ещё комиссия сети' : 'Не хватает GNK на комиссию сети');
          return { gas, fee, account: acc };
        }
        throw oops('Узел сети назвал слишком большую комиссию. Транзакция не подписана и не отправлена, попробуйте позже');
      } catch (e) { throw Object.assign(human(e, what), { account: acc }); }
    }
    /* Ошибка для человека. index - которое из сообщений не выполнилось, cause - исходная, её пометки сохраняются. */
    function human(e, what) {
      if (e?.own) return e;
      const index = /message index: (\d+)/.exec(e?.message || '');
      return oops(explain(e, what), { ...e, what, cause: e, ...(index && { index: Number(index[1]) }) });
    }

    /* Кошелёк вправе убрать срок, если он его не знает, и поменять комиссию, но так, чтобы сеть её приняла: на малую она ответит отказом.
     * Настоящий случай: Keplr поставил 0,000715 вместо 0,357 GNK. */
    function checkSigned(doc, signed, price) {
      const rest = (d) => canonical({ a: d.account_number, c: d.chain_id, m: d.msgs, s: d.sequence, t: d.memo });
      if (!signed || rest(signed) !== rest(doc) || ![undefined, doc.timeout_height].includes(signed.timeout_height) || signed.fee.granter || signed.fee.payer) throw oops('Кошелёк вернул не то, что было отправлено на подпись');
      const [c, extra] = signed.fee.amount || [], paid = c && !extra && c.denom === DENOM ? BigInt(c.amount) : 0n;
      if (Number(signed.fee.gas) < Number(doc.fee.gas) || paid < BigInt(signed.fee.gas) * BigInt(price)) throw oops('Кошелёк уменьшил комиссию, сеть такую не примет. Верните комиссию, которую предложил сайт');
    }

    /* Что стало с отправленной транзакцией: {done, tx}; {over} - срок вышел, уже не пройдёт; {other} - её номер занял другой перевод; {wait} - пока
     * неизвестно, used - номер счёта уже занят; {gone} - уже не узнать; {lost} - долго нет, но срока у неё нет (кошелёк убрал), и она ещё может пройти.
     * Хеш могут сменить по дороге, поэтому ещё смотрим номер счёта: он растёт, только когда транзакция с нашим номером вошла в блок. */
    async function look(rec) {
      const hits = (await ask(`${TXS}/${rec.hash}`)).flatMap((j) => j?.tx_response || []), bad = hits.filter((tx) => Number(tx.code)), long = Date.now() - rec.at > MS.lost;
      /* По отказу человек платит ещё раз, поэтому слово «не прошла» должны сказать двое. Сказал один - ждём второго, но не дольше полутора минут;
       * ответили по-разному - пусть человек проверит суммы. */
      if (bad.length && bad.length < hits.length) return { gone: true };
      if (hits.length > 1 || (hits.length && (!bad.length || long))) return { done: true, tx: hits[0] };
      if (bad.length) return { wait: true };
      /* Срок вышел, если узел уже дошёл до следующих блоков, а номер счёта у него прежний. Запас в три блока - на адрес, за которым несколько узлов */
      const late = long && rec.until ? (await heights()).map((x) => x > rec.until + 3) : [];
      const seen = (await ask('/cosmos/auth/v1beta1/accounts/' + rec.address)).map((j) => j?.account ? accountFrom(j).sequence : -1), now = Math.max(...seen); /* вместо счёта бывает и чужой ответ */
      if (now > rec.sequence) {
        const id = `${rec.address}/${rec.sequence}`, answers = await ask(`${TXS}?query=${encodeURIComponent(`tx.acc_seq='${id}'`)}&limit=5`);
        for (const { txs = [], tx_responses: found = [] } of answers.filter(Boolean)) {
          const i = found.findIndex((tx) => (tx.events || []).some((e) => e.type === 'tx' && attributes(e).acc_seq === id));
          /* подпись другая - номер занял другой перевод с этого же адреса, и наша транзакция уже не пройдёт */
          if (i >= 0) return !rec.signature || txs[i].signatures.includes(rec.signature) ? { done: true, tx: found[i] } : { other: true, tx: found[i] };
        }
        if (Date.now() - rec.at > MS.gone) return { gone: true }; /* поиск у узлов выключен или старое стёрто; ещё раз она не пройдёт */
        return { wait: true, used: true };
      }
      if (!long || now < rec.sequence) return { wait: true };
      return !rec.until ? { lost: true } : seen.some((x, i) => late[i] && x === now) ? { over: true } : { wait: true };
    }
    /* Последняя транзакция, которая ещё может пройти, хотя мы её не дождались */
    let doubt = null, busy = false;
    async function resume(rec) {
      doubt = rec;
      const r = await look(rec);
      if (!r.wait && !r.lost) doubt = null;
      return r;
    }

    /* until - последний блок, в который транзакция ещё может войти: придержанная узлом, она иначе исполнилась бы и через месяц.
     * sign(doc) -> Promise<{signed, signature: base64}>. on(шаг) - ход работы: estimate, sign (комиссия, газ), send, wait (запись для resume), slow.
     * Возвращает выполненную транзакцию или ошибку. Пока исход неизвестен, ждёт: до конца срока подписи, а без срока - 90 с; если номер счёта занят, а чем, узлы не говорят, - 5 минут. */
    async function send(key, msgs, sign, on = () => {}, until = 0) {
      if (busy) throw oops(PENDING);
      busy = true;
      try { return await deliver(key, msgs, sign, on, until); } catch (e) { throw human(e, String(msgs.map(actionOf))); } finally { busy = false; }
    }
    async function deliver(key, msgs, sign, on, until) {
      on('estimate');
      const { gas, fee, account: acc } = await estimate(key, msgs);
      /* Прошлую транзакцию мы не дождались. Если она прошла, второй раз то же не отправляем. Спрашиваем всех: узел, который дал номер счёта,
       * мог отстать. */
      if (doubt && doubt.address === key.address) {
        const r = await resume(doubt);
        if (r.wait && (r.used || acc.sequence > doubt.sequence)) throw oops(PENDING); /* номер занят, а чем - пока не видно. Свободен - подписываем: пройдёт одна из двух */
        if (r.gone) throw oops(UNSEEN);
        if (r.done && Number(r.tx.code) === 0) throw oops('Прошлая транзакция всё-таки прошла. Проверьте суммы и решите заново', { tx: r.tx, passed: true });
        if (r.other) throw oops(REPLACED, { tx: r.tx }); /* две попытки подряд потерялись, и прошла первая: по последней этого не видно */
      }
      const doc = signDoc(msgs, { chainId: cfg.chainId, accountNumber: acc.number, sequence: acc.sequence, gas, until, fee: [{ denom: DENOM, amount: String(fee) }] });
      await on('sign', fee, gas);
      const { signed, signature } = await sign(doc) || {};
      checkSigned(doc, signed, gasPrice(msgs));
      const bytes = txRaw(txBody(msgs, '', signed.timeout_height), authInfo(key.pubkey, acc.sequence, signed.fee.gas, signed.fee.amount), fromBase64(signature));
      const rec = { hash: hex(await sha256(bytes)).toUpperCase(), address: key.address, sequence: acc.sequence, at: Date.now(), what: msgs.map(actionOf), signature, until: Number(signed.timeout_height || 0), fee: signed.fee.amount[0].amount };
      on('send');
      on('wait', rec); /* до отправки: вкладку могут закрыть, пока узел отвечает */

      /* Одни и те же байты можно слать много раз, в блок они войдут однажды. Отказу верим, только если ни один ответ не потерялся:
       * иначе «номер счёта не совпал» может значить, что первая отправка уже прошла. */
      let unsure = false;
      const push = async () => {
        let refusal = null;
        for (const base of nodes()) {
          try {
            const r = (await once(base, TXS, { tx_bytes: toBase64(bytes), mode: 'BROADCAST_MODE_SYNC' }, MS.wait)).tx_response;
            if (!r) unsure = true;
            else if ([0, 19].includes(Number(r.code))) return true; /* 19 - эти байты уже в очереди */
            else refusal = refusal || new Error(r.raw_log);
          } catch (e) { if (e.retry || e.status >= 500) unsure = true; else refusal = refusal || e; }
        }
        if (!unsure) throw refusal;
        return false;
      };
      let taken = await push(), again = Date.now() + MS.again;
      for (let ms = MS.poll, told = false; ; ms = Math.min(5000, ms * 1.3)) {
        await pause(ms);
        if (!told && Date.now() - rec.at > MS.slow) { told = true; on('slow'); }
        const r = await resume(rec);
        if (r.other) throw oops(REPLACED);
        if (r.over || r.lost) throw oops('Транзакция не вошла в блок, GNK не списаны. Можно отправить ещё раз', { lost: r.lost });
        if (r.gone) throw oops(UNSEEN);
        if (r.done && Number(r.tx.code) === 0) return r.tx;
        if (r.done) throw Object.assign(human(new Error(r.tx.raw_log), String(rec.what)), { tx: r.tx });
        /* Узел взял транзакцию, а в блоке её всё нет: отставший мог никому её не передать. Даём те же байты следующему; отказ теперь может значить,
         * что она уже прошла. */
        if (Date.now() > again) { taken = false; unsure = true; first++; again = Date.now() + MS.again; }
        if (!taken) taken = await push();
      }
    }

    /* Намерения купить собирает сайт VestSwap, узлы о них не знают. Один вопрос без повторов: страница обойдётся и без ответа. */
    const intents = () => once(cfg.intents.url, '', null, MS.wait);

    return { skip: () => { first++; }, intents, api, smart, raw, verify, sound, reached, epochInfo, slots, positions, quote, balance, account, reward, participant, claimRecipients, schedule, trades, deals, payouts, purchase, estimate, send, resume };
  }

  return { UNIT, DENOM, oops, concat, toBase64, fromBase64, canonical, execute, recipients, bech32, addressBytes, isAddress, sha256, u64, shellQuote, encodeMsg, aminoMsg, txBody, authInfo, txRaw,
    signDoc, parseGnk, formatGnk, language, fixed, date, dayAt, days, plural, memo, pause, explain, declared, client };
})();
if (typeof module !== 'undefined') module.exports = VestCore;
