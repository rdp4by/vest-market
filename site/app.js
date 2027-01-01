/* Каркас приложения: шапка и кошелёк, выбор роли, данные, подпись и отправка, общие части страниц.
 *
 * ==================== ЧТО КАРКАС ДАЁТ РОЛЯМ (buyer.js, miner.js, history.js) ====================
 * Разметка роли - buyer.html, miner.html и history.html, без <html>: она встаёт внутрь <main>. Все лежат в одной странице, поэтому
 * id у покупателя начинаются с b, у майнера с m, у истории с h.
 *
 * 1. РОЛЬ. Каркас зовёт draw после каждой перемены: пришли данные, сменился счёт, началась или кончилась отправка.
 *      App.role('buyer', {
 *        draw(S) {},    // показать всё заново. До ответа сети S.epoch, S.slots и S.me - null. Поля ввода не трогать: в них пишут
 *        enter(was) {}, // страницу роли открыли; was - с какой, '' - по ссылке
 *        leave() {},    // ушли с неё
 *        reset() {},    // счёт теперь другой: забыть введённое и выбранное (не обязательно)
 *      });
 *
 * 2. СОСТОЯНИЕ. App.S, только читать:
 *      S.key      null или {address, pubkey, wallet}         S.epoch    null или {epoch, height, toUnlock, toEpoch, window, len}
 *      S.slots    null или слоты в виде slotFrom из core.js
 *      S.me       null или {balance, positions, recipients, reward, participant}. recipients и participant бывают null: узел не ответил,
 *                 это «неизвестно», а не «нет». reward - {epoch, vesting, work, claimed} за последнюю эпоху, где награда есть, или null
 *      S.epoch.window   порция этой эпохи уже пришла, а номер эпохи ещё прежний: цену считать и для n - 1
 *      S.busy     идёт подпись или отправка, кнопки закрыты  S.broken   null или причина, почему рынку нельзя верить
 *
 * 3. ПОКАЗ. Первым идёт id элемента.
 *      App.$('bGo')                       сам элемент
 *      App.text('bEnd', '25 июня')        надпись. Всё, что пришло из сети, показывать только так: разметка в ней не сработает
 *      App.show('bForm', true)            показать или спрятать
 *      App.wide('bSale', rows.length > 0) то же для таблицы под первым экраном: она видна, когда в ней есть строки. Пока сеть не ответила, не меняется
 *      App.big('bReady', 'до 45 %')       число в середине шкалы: слова и знаки рядом с ним мельче, длинное число тоже
 *      App.row('Скидка', '10 %')          строка для <dl>, значение - текст или узел: $('bRows').replaceChildren(App.row(…), App.row(…))
 *      App.el('a', { href, onclick }, 'текст')   новый узел
 *      App.say('bSay', 'текст', плохо)    сообщение под кнопкой; '' убирает его, а заодно и команду для терминала под ним.
 *                                         Звать при каждом вводе: старая команда не подходит к новой сумме
 *    Числа (v - BigInt в ngonka, пробел перед GNK неразрывный):
 *      App.gnk(v) '108,3 GNK'    App.vgnk(v) '108,3 (V)GNK'    App.plus(v) '+10,2 GNK' или '−0,3 GNK'    App.fee(v) '0,36 GNK', вверх
 *      App.up(v) '0,36' - то же без GNK    App.short(адрес) 'gonka1abc…wxyz'
 *      App.pct(44.31) '44 %'     App.day(180) '25 июня' - день, который наступит через столько эпох,
 *                                                       App.day(3, 9) '30 декабря – 5 января'
 *      App.list([503, 504]) '503, 504'     App.parts([фраза, фраза]) через точку с запятой. По-китайски знаки другие
 *      App.put('Забрать {x}', { x: '3 GNK' })   фраза переводится целиком, потому что порядок слов в языках разный; значения встают на места {x}
 *
 * 4. КНОПКА И ПОДПИСЬ.
 *      App.button('bGo', 'Купить', можно)   надпись и открыта ли. Без кошелька главная кнопка (класс go) сама называется
 *                                           «Подключить кошелёк». На время отправки и до проверки рынка закрыты все
 *      App.act({
 *        id: 'bSpend,100',                  // не обязательно: что именно нажали. То же самое ещё раз - не новое действие
 *        where: 'bSay',                     // где сообщения: <p class="say" id="bSay" role="status"></p> под главной кнопкой. Для кнопки в таблице
 *                                           // годится он же: если его не видно, каркас покажет сообщение в полосе внизу окна
 *        make: async () => {                // собрать сообщения из свежих ответов узла. Передумали - throw App.stop('Цена выросла: …')
 *          const q = await App.net.quote(slot.id, 118656);
 *          return [App.net.purchase(App.S.key.address, slot, 118656, q.total, VestMarket.least(q.locked, 118656))];   // одна покупка
 *        },
 *        what: (msgs) => 'купить 110,9 (V)GNK за 100 GNK',   // «Подпишите в Keplr: купить … GNK. Комиссия сети 0,36 GNK»
 *        done: 'Готово. Порции приходят каждую эпоху',        // через минуту исчезает; можно функцию (msgs) => текст
 *        still: (positions) => {},          // не обязательно: сверка перед отправкой, когда подпись уже есть; positions - покупки, перечитанные только что.
 *                                           // Бросила App.stop('…') - ничего не отправим. Команду для терминала сверяем так же, пока она на странице
 *        live: (slots) => '',               // не обязательно: почему рынок отклонит команду, которая ждёт на странице, или ''. slots - награды сейчас
 *        sent: () => {},                    // не обязательно: что сделать, когда транзакция ушла в сеть или команду выполнили
 *        after: (msgs) => { more = false; return 'bSay2'; },  // не обязательно: что сделать при успехе; может вернуть другое место сообщения.
 *                                                             // После перезагрузки страницы не зовётся: главное состояние брать из S
 *      });
 *      Всё остальное делает каркас: подключит кошелёк, если его нет, сверит счёт, не даст нажать дважды, дождётся блока (и после
 *      перезагрузки тоже), обновит данные. При просмотре по адресу вместо подписи покажет команду для терминала.
 *      Перед подписью он проверяет сообщения и не пустит: вызов, которого на сайте нет; покупку и создание ящиков не на нынешнем рынке; GNK не к
 *      покупке или не ровно max_price; recipient или interface_fee в buy не null; покупку без пределов скидки и количества; получателя наград,
 *      который не ящик этого майнера и этой эпохи (адрес каркас считает сам, ящик уже есть или создаётся тут же); create_slots без получателей.
 *      Покупку, которую подписывали дольше 5 минут или через приход порции, он не отправит.
 *      App.call(msg, slot)                  вызов рынка от имени подключённого адреса. slot - чей рынок (в msg его номер slot.no), без него - нынешний
 *      VestCore.recipients(S.key.address, [{ epoch: 503, recipient: ящик }])   назначение получателей, '' - убрать
 *      App.connect()                        окно подключения       App.load(true)  перечитать данные, true - даже если запрос уже идёт
 *      App.schedule(vault, ask)             порции ящика по эпохам, BigInt[]; null - ещё идут, придут - каркас сам позовёт draw. ask: false - не спрашивать, если их ещё нет
 *
 * 5. ЧАСТИ СТРАНИЦЫ.
 *      App.table('bOffers', [                                  // <div id="bOffers"></div>; на телефоне - карточки «название: значение»
 *        { name: 'Награда', cell: (r) => 'эпоха ' + r.epoch },
 *        { name: 'Осталось (V)GNK', cell: (r) => VestCore.formatGnk(r.left), num: true },   // num - крупное число
 *        { name: '', cell: (r) => r.mine ? 'ваша' : { text: 'Выбрать', on: () => pick(r), off: false } },   // кнопка; можно список
 *      ], rows, 'Сейчас ничего не продаётся');                 // row.key - постоянное имя строки, у всех разное (номер слота); row.on - выбрана
 *        Ячейка бывает и узлом. Тот же самый узел не трогается: поле ввода в строке создайте один раз и держите у себя.
 *      const rate = App.percent('mRate', { value: 10, max: 50, change: draw });   // rate.value() - число или null, rate.set(12.5)
 *        <div class="ask"><label for="mRate">Скидка</label><div class="field2"><input id="mRate" inputmode="decimal" autocomplete="off"><span>%</span></div>
 *        <input class="slide" type="range" min="0" max="30" step="0.5" aria-label="Скидка"></div>
 *      const count = App.pick('mCount', [1, 40], { value: 7, label: 'Своё число эпох', change: draw });   // кнопки «1» и «40», между ними поле для
 *                                           // своего числа. count.value() - число или null, count.lock(true) - на время отправки
 *        <div class="ask"><span class="label" id="mCountName">Сколько эпох</span><div class="way" id="mCount" role="group" tabindex="-1" aria-labelledby="mCountName"></div></div>
 *      App.rays('bRays', list)   180 лучей: {h: длина 0..1, c: 'wait' заперто, 'ready' можно забрать, 'got' получено, 'none' порции нет}
 *      App.sun('mSun', list)     деления вокруг солнца: true - светится
 *    Готовый вид (app.css): .work > .field.later или .field.now + .sheet; .dial > svg + .in(.big, .under) + .axis; .ask, .field2, .have, .max;
 *      .go.pill.dark или .hot - главная кнопка, .alt - вторая, .more - ряд вторых; .say, .note; <section class="wide"><h2>…</h2><div id>…</div></section> -
 *      таблица под первым экраном; <form class="edit"><input><span>%</span><button class="small">Сменить</button></form> - поле в строке таблицы.
 * ===================================================================================== */
var App = (function () {
  'use strict';
  const C = VestCore, W = VestWallet, cfg = VestConfig, net = C.client(cfg);
  /* Чужая страница не показывает сайт внутри себя: поверх наших кнопок она могла бы нарисовать свои. На общем шлюзе (адрес вида /ipfs/…) у всех
   * сайтов одна память и одно разрешение кошелька, там деньгам тоже не место. */
  const shared = /^\/ip[fn]s\//.test(location.pathname);
  if (window.top !== window.self || shared) {
    /* У копии может не быть своего адреса: из рамки ведём на эту же страницу, а с общего шлюза вести некуда */
    const to = cfg.siteUrl ? cfg.siteUrl.replace(/\/$/, '') + '/app/' : shared ? '' : location.href, link = document.createElement(to ? 'a' : 'p');
    if (to) { link.href = to; link.target = '_blank'; link.rel = 'noopener'; }
    link.textContent = 'Откройте сайт отдельной вкладкой';
    document.body.replaceChildren(link);
    return { role() {} };
  }
  const TITLE = 'Рынок вестинга', ROLES = { buyer: 'Покупатель', miner: 'Майнер', history: 'История покупок', sales: 'История продаж' };
  const S = { key: null, epoch: null, slots: null, me: null, checked: false, broken: null, busy: false };
  const roles = {};
  let role = '', settled = false; /* settled - кошелёк прошлого раза уже вспомнили */
  C.language(cfg.lang);

  /* ---------- показ ---------- */
  const $ = (id) => document.getElementById(id);
  const text = (id, s) => { if ($(id).textContent !== s) $(id).textContent = s; };
  const show = (id, on) => { $(id).hidden = !on; };
  /* От таблицы зависит высота верха. Пока неизвестно, есть ли в ней строки, она как в прошлый раз (app.html): иначе страница прыгала бы при каждом открытии */
  const wide = (id, on) => { if (on || settled && S.slots && (!S.key || S.me)) show(id, on); };
  const put = (phrase, values) => phrase.replace(/\{(\w+)\}/g, (_, k) => values[k]);
  /* между числом и GNK неразрывный пробел: сумма не рвётся между строками */
  const gnk = (v) => C.formatGnk(v) + '\u00a0GNK';
  const vgnk = (v) => C.formatGnk(v) + '\u00a0(V)GNK';
  const plus = (v) => (v < 0n ? '−' + gnk(-v) : '+' + gnk(v));
  /* Комиссия и цена округляются вверх: человек не должен заплатить больше, чем прочитал. */
  const up = (v) => { const d = BigInt(v) < C.UNIT / 100n ? 4 : 2; return C.formatGnk(BigInt(v) + 10n ** BigInt(9 - d) - 1n, d); };
  const fee = (v) => up(v) + '\u00a0GNK';
  const short = (a) => a.slice(0, 9) + '…' + a.slice(-4);
  /* Транзакция в блоке, но не выполнилась: комиссию сеть всё равно взяла */
  const burnt = (rec, why) => rec.fee ? put('{why}. Комиссия сети списана: {a}', { why, a: fee(rec.fee) }) : why;
  const pct = (x) => (x <= -0.05 ? '−' : '') + C.fixed(Math.abs(x), Math.abs(x) < 9.95 ? 1 : 0).replace(/[.,]0$/, '') + (cfg.lang === 'ru' ? '\u00a0%' : '%');
  /* По-китайски перечисляют через «、», а части фразы делят «；» */
  const list = (items) => [...items].join(cfg.lang === 'zh' ? '、' : ', '), parts = (items) => items.filter(Boolean).join(cfg.lang === 'zh' ? '；' : '; ');
  const day = (epochs, end = epochs) => { const at = (n) => Date.now() + n * cfg.epochHours * 36e5; return C.days(at(epochs), at(end)); };
  function big(id, s) {
    const box = $(id).closest('.big'), parts = s.split(/(\d[\d\s.,]*\d|\d)/).filter(Boolean), number = (x) => /\d/.test(x);
    if ($(id).textContent !== s) $(id).replaceChildren(...parts.map((x) => number(x) || parts.length < 2 ? x : el('small', {}, x)));
    /* ширина в цифрах: сверху шкала сужается, и длинное число задело бы лучи. В солнце майнера места больше */
    const wide = parts.reduce((n, x) => n + (number(x) ? x.replace(/\D/g, '').length + x.replace(/\d/g, '').length / 2 : x.trim().length / 4), 0);
    const room = box.closest('.now') ? 1.45 : 1;
    box.classList.toggle('long', wide > 4.5 * room); box.classList.toggle('huge', wide > 7.5 * room);
  }
  /* «до 24 %» в таблице: слово мельче числа, по-китайски оно иначе крупнее самого процента */
  const words = (s) => el('span', {}, ...s.split(/(\d.*)/).filter(Boolean).map((x) => /\d/.test(x) ? x : el('small', {}, x)));
  /* on… - обработчик, true и false - свойство, остальное - атрибут */
  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) if (k.startsWith('on') || typeof v === 'boolean') e[k] = v; else if (v != null) e.setAttribute(k, v);
    e.append(...kids.filter((x) => x != null));
    return e;
  }
  const row = (name, value, tone) => el('div', {}, el('dt', {}, tone && el('i', { class: 'key ' + tone }), name), el('dd', {}, value));
  function draw() {
    const a = S.key && S.key.address;
    text('wallet', a ? short(a) : 'Подключить кошелёк'); $('wallet').title = a || '';
    for (const x of document.querySelectorAll('.toHistory')) x.hidden = !a; /* история есть только у адреса */
    strip();
    /* сбой в показе роли не должен останавливать сообщения об отправленных деньгах */
    if (roles[role]) try { roles[role].draw(S); } catch (e) { console.error(e); }
    /* у каждой страницы своя запись: вторая вкладка с другой страницей её не затрёт */
    const page = { buyer: 'pageBuyer', miner: 'pageMiner' }[role];
    if (page) try { localStorage.setItem('vest-table-' + page, $(page).querySelector('.wide:not([hidden])')?.id || ''); } catch { /* хранилище закрыто */ }
  }

  /* ---------- сообщения ---------- */
  /* talk - последнее сообщение о действии. Место для него - под кнопкой. Если его не видно (страницу прокрутили или открыли заново,
   * ушли к другой роли), сообщение идёт в полосу внизу окна; прочитанное на месте туда уже не попадает. */
  let talk = null, trouble = '', band = null; /* band - что сейчас в полосе */
  /* past - исходы прежних команд {by, text}: под кнопкой их отнесли бы к последнему нажатию. Стоят в полосе своего адреса, пока их не закроют: ни «Назад», ни новое нажатие их не стирает */
  const past = [], tidy = (s) => s && s.replace(/([，。：]) /g, '$1').replace(/; (?=[\u4e00-\u9fff])/g, '；'); /* в китайском после этих знаков пробела нет */
  function say(id, s, bad) {
    const next = $(id).nextElementSibling;
    if (next && next.classList.contains('cmd')) next.remove();
    text(id, s || ''); $(id).classList.toggle('bad', !!bad);
    if (talk && talk.where === id) talk = null;
  }
  function tell(where, s, bad) {
    s = tidy(s);
    if (where) say(where, s, bad);
    talk = s ? { where, text: s, bad } : null;
    const low = s && where ? $(where).getBoundingClientRect().bottom + 12 - innerHeight : 0;
    if (low > 0 && low < 140) scrollBy(0, low);
    strip();
  }
  function strip() {
    const box = talk && talk.where && $(talk.where).getBoundingClientRect(), here = box && box.height > 0 && box.top >= 0 && box.bottom <= innerHeight;
    if (here && !S.busy) talk.seen = true;
    const old = past.find((x) => S.key && S.key.address === x.by), t = band = S.broken ? { text: wrong(), bad: true } : talk && !here && !talk.seen ? talk : old || (trouble ? { text: trouble } : null);
    show('strip', !!t);
    if (!t) return;
    text('stripText', t.text); $('strip').classList.toggle('bad', !!t.bad);
    show('stripX', (t === talk || t === old) && !S.busy);
  }

  /* ---------- части страницы ---------- */
  const ready = () => S.checked && !S.broken && !S.busy;
  function button(id, label, ok = true) {
    const main = !S.key && $(id).classList.contains('go');
    text(id, main ? 'Подключить кошелёк' : label);
    $(id).disabled = main ? S.busy : !ok || !ready();
  }
  /* Таблица обновляет только то, что изменилось: нажатие не попадает в исчезнувшую кнопку, а поле ввода в строке не теряет курсор. */
  function table(id, columns, rows, empty) {
    const box = $(id), names = columns.map((c) => c.name).join('\n'), kind = (c) => c.num ? 'num' : c.name ? '' : 'do';
    if (!rows.length) { box.replaceChildren(...empty ? [el('p', { class: 'empty' }, empty)] : []); return; }
    if (!box.firstChild || box.firstChild.names !== names) {
      box.replaceChildren(el('table', { class: 'list' }, el('thead', {}, el('tr', {}, ...columns.map((c) => el('th', { scope: 'col' }, c.name)))), el('tbody')));
      box.firstChild.names = names;
    }
    const body = box.firstChild.tBodies[0], old = new Map([...body.rows].map((tr) => [tr.key, tr]));
    const list = rows.map((r, i) => {
      const key = String(r.key ?? i), tr = old.get(key) || el('tr', {}, ...columns.map((c) => el('td', { class: kind(c) || null, 'data-name': c.name })));
      old.delete(key); tr.key = key; tr.cells[0].id = id + '-' + key; tr.classList.toggle('on', !!r.on);
      columns.forEach((c, n) => fill(tr.cells[n], [].concat(c.cell(r) ?? []).filter((x) => x !== '')));
      return tr;
    });
    const keep = new Set(list);
    for (const tr of [...body.rows]) if (!keep.has(tr)) tr.remove();
    let at = body.firstChild;
    for (const tr of list) if (tr === at) at = at.nextSibling; else body.insertBefore(tr, at);
  }
  function fill(td, parts) {
    parts.forEach((x, i) => {
      const was = td.childNodes[i], put = (e) => { if (was !== e) was ? was.replaceWith(e) : td.append(e); return e; };
      if (x instanceof Node) put(x);
      else if (typeof x === 'object') {
        const b = put(was && was.mine ? was : el('button', { type: 'button', class: 'small', mine: true }));
        if (b.textContent !== x.text) b.textContent = x.text;
        b.setAttribute('aria-describedby', td.parentNode.cells[0].id);
        b.disabled = !!x.off || !ready(); b.onclick = x.on;
      } else if (was && was.nodeType === 3) { if (was.data !== String(x)) was.data = x; } else put(document.createTextNode(x));
    });
    while (td.childNodes.length > parts.length) td.lastChild.remove();
  }
  function percent(id, { value, max = 100, change = () => {} }) {
    const input = $(id), slide = input.closest('.ask').querySelector('.slide');
    const read = () => { const s = input.value.trim().replace(',', '.'), x = /^\d+(\.\d{0,2})?$/.test(s) ? Number(s) : NaN; return x <= max ? x : null; };
    const move = (x) => { slide.value = x; slide.style.setProperty('--r', (slide.value - slide.min) / (slide.max - slide.min)); };
    const set = (x) => { input.value = C.fixed(x, 2).replace(/[.,]?0+$/, ''); move(x); };
    slide.oninput = () => { set(Number(slide.value)); change(); };
    input.oninput = () => { if (read() != null) move(read()); change(); };
    set(value);
    return { value: read, set };
  }
  /* Выбрано то, что нажали последним. Переход клавишей Tab через поле выбора не меняет, поэтому Enter в невыбранном поле сначала выбирает его. */
  function pick(id, ends, { value, label, change }) {
    const input = el('input', { inputmode: 'numeric', autocomplete: 'off', 'aria-label': label, value }), keys = ends.map((x) => el('button', { type: 'button' }, String(x))), [, most] = ends;
    let now = input, good = value; /* good - последнее годное число в поле */
    const mark = () => { input.classList.toggle('on', now === input); keys.forEach((k) => k.setAttribute('aria-pressed', k === now)); };
    const choose = (x) => { if (input.readOnly || x === now) return; now = x; mark(); change(); };
    keys.forEach((k) => { k.onclick = () => choose(k); });
    input.onclick = () => { choose(input); input.select(); };
    input.onkeydown = (e) => { if (e.key === 'Enter' && now !== input) { e.preventDefault(); choose(input); } };
    input.oninput = () => {
      const x = Number(input.value.replace(/\D/g, '').slice(0, 9));
      input.value = Math.min(x, most) || ''; good = input.value || good;
      now = input; mark(); change();
    };
    input.onblur = () => { if (!input.value) { input.value = good; change(); } };
    $(id).replaceChildren(keys[0], input, keys[1]); mark();
    return { value: () => Number(now === input ? now.value : now.textContent) || null, lock(on) { input.readOnly = on; keys.forEach((k) => { k.disabled = on; }); } };
  }
  /* Рисунки собираются строкой разметки: в неё попадают только числа и свои названия, не ответы сети. */
  const paint = (id, svg) => { if ($(id).was !== svg) $(id).innerHTML = $(id).was = svg; };
  const rays = (id, list) => paint(id, GnkArt.dialRays(list.map((x) => ({ h: Number(x.h) || 0, c: ['ready', 'got', 'none'].includes(x.c) ? x.c : 'wait' }))));
  const sun = (id, list) => paint(id, GnkArt.dialSun(list.length, (i) => list[i]));

  /* ---------- данные ---------- */
  const memo = C.memo('app', cfg.seen || cfg.market.address), known = memo.get() || { me: {} };
  /* Показать запомненное, пока сеть не ответила */
  function recall() {
    if (!S.slots && known.slots) Object.assign(S, { epoch: known.epoch, slots: known.slots });
    if (S.key && !S.me) S.me = known.me[S.key.address] || null;
    draw();
  }
  function remember() {
    Object.assign(known, { epoch: S.epoch, slots: S.slots });
    if (S.key && S.me) {
      delete known.me[S.key.address]; known.me[S.key.address] = S.me;
      Object.keys(known.me).slice(0, -5).forEach((a) => { delete known.me[a]; });
    }
    memo.set(known);
  }
  /* Сразу после смены эпохи награды за неё ещё нет: тогда показываем предыдущую. */
  async function lastReward(miner, epoch) {
    for (const e of [epoch - 1, epoch - 2]) { const r = await net.reward(miner, e); if (r && r.vesting + r.work > 0n) return { ...r, epoch: e }; }
    return null;
  }
  async function read(who, current) {
    const unsure = (p) => p.catch(() => null), base = Promise.all([net.epochInfo(), net.slots()]);
    const mine = who && Promise.all([net.balance(who), net.positions(who), unsure(net.claimRecipients(who)), unsure(base.then(([e]) => lastReward(who, e.epoch))), unsure(net.participant(who))]);
    if (mine) mine.catch(() => { /* об этой ошибке скажет await ниже */ });
    const [epoch, slots] = await base;
    if (!current()) return;
    Object.assign(S, { epoch, slots }); draw();
    if (mine) {
      const [balance, positions, recipients, reward, participant] = await mine;
      if (!current()) return;
      S.me = { balance, positions, recipients, reward, participant };
    }
    readAt = Date.now(); trouble = '';
    remember(); draw();
  }
  let turn = 0, loading = null, loadingFor = null, readAt = 0;
  /* again - данные точно изменились: ответ, который уже в пути, не годится. Ответ для прежнего адреса не показывается.
   * Не бросает: сбой узла - обычное дело, данные перечитаются по таймеру. */
  function load(again) {
    const who = S.key ? S.key.address : null;
    if (loading && loadingFor === who && !again) return loading;
    const my = ++turn;
    loadingFor = who;
    return loading = read(who, () => my === turn).catch((e) => {
      if (my === turn && Date.now() - readAt > 3000 * cfg.refreshSeconds) { trouble = e.retry ? 'Нет связи с сетью Gonka. Страница повторяет попытку сама' : C.explain(e); strip(); }
    }).finally(() => { if (my === turn) loading = null; });
  }
  /* Порции ящика меняются раз в эпоху: когда приходит порция, незадолго до смены её номера (S.epoch.window). */
  const portions = new Map();
  function schedule(vault, ask = true) {
    if (!S.epoch) return null;
    const key = [vault, S.epoch.epoch, S.epoch.window].join();
    if (!portions.has(key)) {
      if (!ask) return null;
      portions.set(key, null);
      net.schedule(vault).then((list) => { portions.set(key, list); draw(); }, () => { setTimeout(() => { portions.delete(key); draw(); }, 5000); });
    }
    return portions.get(key);
  }
  /* Тот ли это рынок: проверяем при запуске и перед каждой подписью. Пока страница открыта, код рынка могло заменить голосование сети. */
  const trust = () => net.verify().then(() => { S.checked = true; }, (e) => { if (e.broken) S.broken = e.message; throw e; });
  const wrong = () => 'Рынок отвечает не так, как должен. Подписывать нельзя: ' + S.broken;
  let checking = null;
  function check() {
    if (S.checked || S.broken) return null;
    return checking = checking || trust().catch(() => {}).finally(() => { checking = null; draw(); }); /* узел не ответил - ещё раз при обновлении */
  }
  function refresh() { if (!document.hidden && !S.busy) { check(); load(); } }

  /* ---------- подпись и отправка ---------- */
  /* Отправленная транзакция, пока её исход неизвестен. Запись хранит браузер: и перезагруженная страница, и соседняя вкладка ждут с закрытыми
   * кнопками. lost - в блок не вошла, подписывать заново можно, но срока у неё нет: запись нужна, чтобы заметить, если она всё-таки пройдёт. */
  const SENT = 'vest-sent';
  const note = (name, good) => ({
    get() { try { const r = JSON.parse(localStorage.getItem(name)); return r && good(r) ? r : null; } catch { return null; } },
    set(r) { try { if (r) localStorage.setItem(name, JSON.stringify(r)); else localStorage.removeItem(name); } catch { /* хранилище закрыто */ } },
  });
  const sent = note(SENT, (r) => r.hash);
  /* Чем кончилась последняя транзакция. Кто сомневается, тот перезагружает страницу: три минуты говорим ещё раз, иначе купят второй раз. */
  const ended = note('vest-ended', (r) => r.lang === cfg.lang && Math.abs(Date.now() - r.at) < 180000);
  function announce(where, s, bad) {
    tell(where, s, bad);
    const mine = talk;
    if (!bad) setTimeout(() => { if (talk === mine) tell(where, ''); else if (where && talk?.where !== where && $(where).textContent === mine.text) say(where, ''); }, 60000); /* удача видна минуту, остальное - пока не закроют */
  }
  function finale(where, s, bad) { ended.set({ where, s, bad, lang: cfg.lang, at: Date.now(), by: S.key && S.key.address }); announce(where, s, bad); }
  const STEPS = { estimate: 'Считаю комиссию…', send: 'Отправляю…', wait: 'Жду блок…', slow: 'Сеть отвечает дольше обычного. Не позже чем через 6 минут станет ясно, прошла ли транзакция, и кнопки откроются' };
  const SIGN = { Keplr: 'Подпишите в Keplr:', GGWallet: 'Подпишите в GGWallet:' };
  const call = (msg, slot) => C.execute(S.key.address, slot ? slot.market : cfg.market.address, msg);

  /* Последняя проверка перед подписью: ошибка в коде роли не должна стоить человеку денег. Возвращает, покупка ли это. */
  const CALLS = ['create_slots', 'activate', 'claim', 'withdraw_unsold', 'set_rate', 'set_for_sale', 'set_delivery'], MARKETS = [cfg.market, ...cfg.earlier || []].map((m) => m.address);
  async function inspect(me, msgs) {
    const calls = msgs.filter((m) => m.kind === 'execute'), names = msgs.filter((m) => m.kind === 'recipients'), entries = names.flatMap((m) => m.entries);
    const made = calls.flatMap((m) => m.msg.create_slots ? m.msg.create_slots.epochs : []), buys = calls.flatMap((m) => m.msg.buy || []);
    const vaults = await Promise.all(entries.map((x) => VestMarket.vaultAddress(cfg.market.address, cfg.market.vaultChecksum, me, x.epoch)));
    const slots = buys.length || entries.some((x) => x.recipient && !made.includes(x.epoch)) ? await net.slots(true) : [];
    const goods = buys.map((b) => ({ ...b, slot: slots.find((s) => !s.old && s.no === b.slot_id) })), exists = (epoch) => made.includes(epoch) || slots.some((s) => !s.old && s.miner === me && s.epoch === epoch);
    /* Покупка - ровно то, что собирает ядро: на нынешнем рынке, себе, без надбавки сайта, GNK столько же, сколько в пределе цены, и с пределом скидки.
     * Предел количества - не ниже 98 % того, что в награде сейчас: 1 % запаса и порция, которая могла прийти только что */
    const enough = (g) => /^\d+$/.test(g.min_nominal) && BigInt(g.min_nominal) * 100n >= VestMarket.nominal(g.slot.locked, g.shares) * 98n;
    const ok = buys.length ? goods.every((g) => g.slot && enough(g)) && C.canonical(msgs) === C.canonical(goods.map((g) => net.purchase(me, g.slot, g.shares, g.max_price, g.min_nominal)))
      : msgs.length > 0 && calls.length + names.length === msgs.length && names.every((m) => m.creator === me) &&
        calls.every((m) => m.sender === me && (m.msg.create_slots ? m.contract === cfg.market.address : MARKETS.includes(m.contract)) && CALLS.includes(String(Object.keys(m.msg))) && !m.funds.length) &&
        /* Адрес, на который приходят порции, страница меняет только на свой */
        calls.every(({ msg: { set_delivery: d } }) => !d || (d.recipient === me && d.auto === true)) &&
        /* Награда, направленная мимо ящика, потеряна. Адрес ящика считаем сами, а сам он уже есть или создаётся этой же транзакцией; и наоборот:
         * к каждому новому ящику - назначение */
        entries.every((x, i) => !x.recipient || (x.recipient === vaults[i] && exists(x.epoch))) &&
        made.every((e) => entries.some((x) => x.epoch === e && x.recipient));
    if (!ok) throw C.oops('Страница собрала неверную транзакцию. Ничего не подписано');
    return buys.length > 0;
  }

  /* С каждой порцией в награде остаётся меньше, а цена в подписи прежняя: такую покупку не отправляем. */
  const moment = async () => { const e = await net.epochInfo(); return { epoch: e.epoch, height: e.height, portion: e.height + e.toUnlock, turn: e.height + e.toEpoch }; }; /* блоки: следующая порция и следующая эпоха */
  const BLOCKS = 60; /* около 5 минут: столько живут и подпись, и команда */

  const TWICE = 'В другой вкладке вы уже отправили транзакцию, здесь ничего не отправлено';
  async function act(o) {
    if (!S.key) { connect(o.where); return; }
    if (!ready()) return;
    const key = S.key, old = sent.get(), from = document.activeElement;
    if (old && !old.lost) { follow(old); return; }
    /* команда на странице одна: номер счёта у них общий, и прошла бы только первая */
    for (const x of document.querySelectorAll('.cmd')) say(x.previousElementSibling.id, '');
    /* счёт могли сменить и в кошельке, и пока собираем сообщения */
    const OTHER = 'В кошельке выбран другой счёт. Проверьте и нажмите ещё раз', moved = () => !S.key || S.key.address !== key.address, same = () => { if (moved()) throw C.oops(OTHER); };
    let rec = null, answered = false;
    S.busy = true; ended.set(null);
    /* нажали другое: исход прежней команды пойдёт в полосу, с её именем, - под кнопкой его отнесли бы к этому нажатию */
    if (!o.id || o.id !== pressed[key.address]) latest[key.address] = null;
    pressed[key.address] = o.id; tell(o.where, STEPS.estimate); draw();
    try {
      const [began] = await Promise.all([moment(), recheck(), trust()]); same();
      const msgs = await o.make(), after = () => o.after && o.after(msgs), buying = await inspect(key.address, msgs);
      const deal = { where: o.where, text: o.what(msgs), done: typeof o.done === 'function' ? o.done(msgs) : o.done };
      same();
      /* Подключить эпоху можно, пока она не началась: опоздавшая подпись только сожгла бы комиссию, 7 GNK за 40 эпох */
      const named = msgs.flatMap((m) => m.kind === 'recipients' ? m.entries.map((x) => x.epoch) : m.msg.create_slots?.epochs || []), turn = Math.min(...named) <= began.epoch + 1 ? began.turn - 1 : Infinity;
      const until = Math.min(began.height + BLOCKS, turn, buying ? began.portion - 1 : Infinity);
      if (!key.pubkey) { const e = { ...await net.estimate(key, msgs), until }; same(); offer(o, deal, msgs, began.height, e, after, from); return; }
      const sign = async (doc) => {
        /* Подписывать могли минуты: проба ещё раз. Рынок теперь откажет - не отправляем, и комиссия цела. */
        const signed = await W.sign(doc); answered = true;
        const [now, last, still] = await Promise.all([moment(), net.estimate(key, msgs).catch((e) => e), o.still && net.positions(key.address).then(o.still).catch((e) => e)]);
        /* Пока окно кошелька ждало, то же могли сделать в соседней вкладке. Номер счёта в этой подписи тогда занят: сеть её не примет, а человеку надо
         * увидеть новые суммы, а не совет нажать ещё раз. Поэтому раньше остальных причин */
        const other = sent.get();
        if (other && !other.lost) throw C.oops(TWICE);
        if (Number(last.account?.sequence) > Number(doc.sequence)) throw C.oops('Пока вы подписывали, с этого адреса прошла другая транзакция. Эта не отправлена, проверьте суммы и решите заново');
        if (now.height >= turn) throw C.oops('Только что началась новая эпоха. Нажмите ещё раз');
        if (buying && now.height >= began.portion - 1) throw C.oops('Пока вы подписывали, пришла новая порция и цена изменилась. Ничего не отправлено, нажмите ещё раз');
        if (now.height >= until) throw C.oops('Вы подписывали дольше 5 минут. Ничего не отправлено, нажмите ещё раз');
        for (const x of [last, still]) if (x instanceof Error) throw C.oops(C.explain(x) + '. Ничего не отправлено');
        return signed;
      };
      const tx = await net.send(key, msgs, sign, (step, x) => {
        if (step === 'wait') { sent.set(rec = { ...x, ...deal }); if (o.sent) o.sent(); }
        tell(o.where, step === 'sign' ? SIGN[key.wallet] + ' ' + deal.text + '. Комиссия сети ' + fee(x) : STEPS[step]);
      }, until);
      settle(rec, {});
      await finish(deal, tx, after);
    } catch (e) {
      net.skip(); /* пробу и расчёт цены дал один узел, и ошибиться мог он: следующую попытку начнём с другого */
      /* tx без rec - прошла прошлая, которую считали потерянной. Сначала свежие суммы, потом слова: рядом со старым остатком человек решил бы,
       * что ничего не куплено, и купил бы ещё раз */
      if (rec || old) settle(rec || old, rec ? e : { lost: !e.tx });
      if (e.tx && (rec || e.passed)) told.add(e.tx.txhash);
      if (e.tx) await since(Number(e.tx.height)); else if (rec || answered) await load(true); else load(true); /* пока ждало окно кошелька, могли купить в соседней вкладке */
      if (e.tx || rec || answered) { S.busy = false; draw(); } /* выбранной награды могло не стать: слова о смене режима - раньше отказа, не поверх него */
      (e.passed ? finale : tell)(o.where, S.broken ? wrong() : !rec && moved() ? OTHER : e.passed && old ? passed(old) : rec && e.tx ? burnt(rec, C.explain(e)) : C.explain(e), true);
    } finally {
      S.busy = false; draw();
      const other = sent.get(); if (other && !other.lost) follow(other, TWICE + '. Жду блок: ');
    }
  }
  /* Кнопки открываются вместе со свежими данными: по старым можно было бы сделать то же самое второй раз. Узлы могут отставать от блока, где
   * лежит транзакция: тогда спрашиваем ещё. */
  async function finish(deal, tx, after) {
    const { where } = deal, to = after && after() || where;
    told.add(tx.txhash);
    if (to !== where) tell(where, '');
    finale(to, deal.done);
    await since(Number(tx.height));
  }
  /* Суммы после блока height: ждём, пока до него дойдут двое, иначе отставшие повторят старый остаток. Не дольше пяти попыток */
  async function since(height) {
    for (let i = 0; i < 5; i++) {
      const fresh = await net.reached(height);
      await load(true);
      if (fresh && S.epoch && S.epoch.height >= height) break;
      await C.pause(2000);
    }
  }
  /* Исход известен. Запись общая на все вкладки, и в соседней могли уже начать новую: чужую не трогаем. */
  const settle = (rec, r) => { if (r.done) told.add(r.tx.txhash); if ((sent.get() || {}).hash === rec.hash) sent.set(r.lost ? { ...rec, lost: true } : null); };
  const passed = (rec) => put('Прошлая транзакция всё-таки прошла: {a}. Проверьте суммы и решите заново', { a: rec.text });
  /* Ждём исхода, сколько бы это ни длилось: пока он неизвестен, новая подпись могла бы заплатить второй раз. Каждая вкладка узнаёт его сама и
   * сама о нём говорит. */
  async function follow(rec, lead = 'Транзакция отправлена, жду блок: ') {
    const where = rec.where && $(rec.where) ? rec.where : null;
    S.busy = true; tell(where, lead + rec.text); draw();
    for (let gone = 0; ; await C.pause(3000)) {
      const r = await net.resume(rec).catch(() => ({ wait: true }));
      /* запись убрала вкладка, которая отправляла, а блока всё нет: узлы транзакцию не взяли. Полминуты - на узел, который отстал */
      if (r.wait && (sent.get() || {}).hash !== rec.hash && ++gone > 8) { tell(where, ''); break; }
      if (r.wait) continue;
      settle(rec, r);
      if (r.done && !Number(r.tx.code)) { await finish({ ...rec, where }, r.tx); break; }
      await load(true); S.busy = false; draw();
      tell(where, r.done ? burnt(rec, C.explain(r.tx.raw_log, String(rec.what))) : r.gone ? 'Узел не показал, чем кончилась прошлая транзакция. Проверьте суммы'
        : r.other ? 'Вместо этой транзакции прошла другая с того же адреса. Проверьте суммы и решите заново' : 'Транзакция не вошла в блок, GNK не списаны. Можно отправить ещё раз', true);
      break;
    }
    S.busy = false; draw(); load();
  }
  /* Прошлую транзакцию считали потерянной, а она могла пройти. Узлы отвечают секунды, и всё это время кнопки закрыты: успев нажать, человек
   * заплатил бы второй раз. Не узнали - о ней спросят ещё раз перед подписью. */
  async function recollect(rec, back) {
    S.busy = true; tell(null, 'Узнаю, прошла ли прошлая транзакция…'); draw();
    const r = await net.resume(rec).catch(() => ({ wait: true })), done = r.done && !Number(r.tx.code);
    if (!r.wait) settle(rec, r);
    await back; if (r.done) await since(Number(r.tx.height)); else if (r.other) await load(true); /* сначала свежие суммы, потом слова */
    if (done) finale(null, passed(rec), true);
    else tell(null, r.done ? burnt(rec, C.explain(r.tx.raw_log, String(rec.what))) : r.gone ? 'Узел не показал, чем кончилась прошлая транзакция. Проверьте суммы'
      : r.other ? 'Вместо этой транзакции прошла другая с того же адреса. Проверьте суммы и решите заново' : '', true);
    S.busy = false; draw();
  }

  /* ---------- команда для терминала ---------- */
  const proto = (m) => m.kind === 'execute' ? { '@type': '/cosmwasm.wasm.v1.MsgExecuteContract', sender: m.sender, contract: m.contract, msg: m.msg, funds: m.funds }
    : { '@type': '/inference.inference.MsgSetClaimRecipients', creator: m.creator, entries: m.entries.map((x) => ({ epoch: String(x.epoch), recipient: x.recipient || '' })) };
  /* Одна транзакция на все сообщения. Шаги связаны через &&: сорвался любой - дальше ничего не идёт. Номер счёта внутри: вставленная
   * второй раз команда не пройдёт. until - последний блок, в который сеть её возьмёт: потом цена и эпохи в ней устареют.
   * Каждая эпоха на своей строке: строку длиннее 4096 знаков простой терминал обрезает.
   * Между кавычками 'TX' оболочка ничего не выполняет. Этот вид команды проверен настоящей программой inferenced. */
  function command(msgs, e) {
    const q = C.shellQuote, tx = { body: { messages: ['@'], memo: '', timeout_height: String(e.until || 0), extension_options: [], non_critical_extension_options: [] },
      auth_info: { signer_infos: [], fee: { amount: [{ denom: C.DENOM, amount: String(e.fee) }], gas_limit: String(e.gas), payer: '', granter: '' } }, signatures: [] };
    const lines = msgs.map((m) => JSON.stringify(proto(m)).replace(/\{"epoch":"/g, '\n$&'));
    const all = "cat > vest-tx.json <<'TX' &&\n" + JSON.stringify(tx).replace('"@"', () => '\n' + lines.join(',\n') + '\n') + '\nTX\ninferenced tx sign vest-tx.json --from ' + q(S.key.address) +
      ' --keyring-backend file --chain-id ' + q(cfg.chainId) + ' --offline --account-number ' + BigInt(e.account.number) + ' --sequence ' + BigInt(e.account.sequence) +
      ' --output-document vest-signed.json &&\ninferenced tx broadcast vest-signed.json --node ' + q(cfg.rpc);
    if (!/^[\x20-\x7e\n]+$/.test(all)) throw C.oops('Страница собрала неверную команду');
    return all;
  }
  /* Ключ не здесь: вместо подписи - команда. Она встаёт на место полей и кнопок, «Назад» их возвращает; у таблицы - над ней. from - нажатая кнопка */
  function offer(o, deal, msgs, height, e, after, from) {
    const { where } = deal, home = $(where).parentNode, tall = home.getBoundingClientRect().height, { until } = e, all = command(msgs, e);
    const back = () => { tell(where, ''); (from.offsetParent ? from : home.querySelector('.go'))?.focus({ preventScroll: true }); };
    const box = el('div', { class: 'cmd' }, el('pre', { tabindex: '0' }, all), el('button', { type: 'button', class: 'pill dark', onclick: (x) => copy(all, x.target) }, 'Скопировать'), el('button', { type: 'button', class: 'alt', onclick: back }, 'Назад'));
    const left = Math.floor((until - height) * cfg.epochHours * 60 / S.epoch.len); // до порции или новой эпохи бывает меньше 5 минут
    tell(where, 'Вставьте в терминал, где лежит ключ: ' + deal.text + '. Комиссия сети ' + fee(e.fee) + (left < 1 ? '. Команда действует меньше минуты'
      : put(C.plural(left, '. Команда действует {n} минуту', '. Команда действует {n} минуты', '. Команда действует {n} минут'), { n: left })));
    home.style.setProperty('--was', tall + 'px'); $(where).after(box); box.children[1].focus({ preventScroll: true });
    (home.closest('.sheet') ? home : box).scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    notice(o, box, deal, msgs, e, after);
  }
  /* Команду выполнили - это видно по номеру счёта. «Назад» только убирает её с глаз: в терминал её могли уже вставить, поэтому следим до конца её срока,
   * иначе человек не узнал бы, что купил, и купил бы ещё раз. Чужую транзакцию с тем же номером за свою не выдаём: просто убираем команду, она уже не пройдёт.
   * Устаревшей называем её, только когда спросили все узлы: отстающий мог не увидеть, что она прошла, и человек заплатил бы второй раз.
   * Открыли другой адрес - молчим, пока не вернутся. told - о чём уже сказали: ту же команду могли показать дважды, а то же купить и через кошелёк.
   * latest - последняя команда каждого адреса. Прошла не она, а взятая раньше - говорим в полосе внизу и называем, какая: под кнопкой слова отнесли бы к последней. */
  const told = new Set(), latest = {}, pressed = {};
  async function notice(o, box, deal, msgs, { until, fee, account: { sequence } }, after) {
    const { where } = deal, { address } = S.key, here = () => S.key && S.key.address === address, same = C.canonical(msgs.map(proto)), id = latest[address] = sequence + same;
    const aside = (s) => { past.push({ by: address, text: tidy(s), bad: true }); strip(); };
    let blind = 0;
    for (await C.pause(5000); ; await C.pause(5000)) {
      if (!here()) continue;
      const late = S.epoch?.height > until + 3, now = S.busy ? null : await net.account(address).catch(() => null);
      if (!now) continue;
      if (now.sequence === sequence && !late) {
        /* порции пришли и без неё: за пустой вывод взяли бы комиссию */
        if (o.still && S.me && box.isConnected && here()) try { o.still(S.me.positions); } catch (e) { tell(where, e.message, true); }
        /* Награды на странице - от одного узла. Он мог уже видеть блок, где прошла эта самая команда, и «уже не продаётся» толкнуло бы купить второй раз:
         * то же должны сказать двое, и номер счёта после этого - остаться прежним */
        if (o.live && box.isConnected && o.live(S.slots)) try {
          const s = o.live(await net.slots(true)), last = await net.account(address);
          if (s && last.sequence === sequence && box.isConnected && !S.busy && here()) tell(where, s, true);
        } catch { /* узел не ответил - спросим ещё раз */ }
        continue;
      }
      const r = await net.resume({ hash: '0'.repeat(64), address, sequence, until, at: late ? 0 : Date.now() }).catch(() => ({ wait: true }));
      if (r.wait || S.busy || !here()) continue;
      if (r.gone && ++blind < 4) continue; // один сбой поиска ещё ничего не значит
      const shown = box.isConnected;
      if (r.gone) { const s = 'Узел не показал, чем кончилась прошлая транзакция. Проверьте суммы'; if (shown) tell(where, s, true); else aside(s); load(true); return; }
      if (r.over) { if (shown) tell(where, 'Команда устарела, нажмите ещё раз', true); return; }
      if (!r.done || told.has(r.tx.txhash) || C.canonical(r.tx.tx.body.messages) !== same) { if (shown) { say(where, ''); strip(); } load(true); return; }
      told.add(r.tx.txhash);
      const why = Number(r.tx.code) ? C.explain(r.tx.raw_log, String(msgs.flatMap((m) => Object.keys(m.msg || {})))) : '';
      if (!why && o.sent) o.sent();
      if (!why && latest[address] === id) { finish(deal, r.tx, after); draw(); return; }
      await since(Number(r.tx.height)); // сначала свежие суммы, потом слова
      if (why && shown && latest[address] === id && !S.busy && here()) { tell(where, burnt({ fee }, why), true); return; }
      const s = why ? burnt({ fee }, put('Прошлая команда не прошла: {a}. {why}', { a: deal.text, why })) : passed(deal);
      if (!why) ended.set({ where: null, s, bad: true, lang: cfg.lang, at: Date.now(), by: address });
      aside(s); return;
    }
  }
  /* b - кнопка с надписью или со значком: значок на две секунды сменяется галочкой */
  function copy(s, b) {
    const icon = b.classList.contains('copy'), was = b.was = b.was || (icon ? b.title : b.textContent);
    const show = (t) => { if (!icon) { b.textContent = t; return; } b.title = t; b.setAttribute('aria-label', t); b.classList.toggle('done', t !== was); };
    Promise.resolve().then(() => navigator.clipboard.writeText(s)).then(() => { show('Скопировано'); setTimeout(() => show(was), 2000); }, () => { /* браузер не дал: текст виден, его можно выделить */ });
  }
  const COPY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="cp" d="M9.5 9.5h10v10h-10zM14.5 9.5v-5h-10v10h5"/><path class="ok" d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  function copier(s) {
    const b = el('button', { type: 'button', class: 'copy', title: 'Скопировать адрес', 'aria-label': 'Скопировать адрес', onclick: () => copy(s, b) });
    b.innerHTML = COPY; return b;
  }

  /* ---------- кошелёк ---------- */
  const PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  function use(key) {
    if ((S.key && S.key.address) !== (key && key.address)) {
      S.me = null;
      Object.values(roles).forEach((r) => { if (r.reset) r.reset(); });
    }
    S.key = key;
    recall();
    return load();
  }
  /* В кошельке могли переключить счёт молча: показываем тот, что выбран сейчас. */
  async function recheck() {
    const key = S.key && await W.current();
    if (key && S.key && key.address !== S.key.address) use(key);
  }
  function connect(where) {
    const list = W.list();
    if (list.length === 1) enter(() => W.connect(list[0].id), where); else purse('pick');
  }
  async function enter(get, where) {
    const inside = $('purse').open;
    try { const key = await get(); tell(where, ''); use(key); $('purse').close(); } catch (e) { // слова, что появятся уже с этим счётом, не стираем
      const said = C.explain(e), why = said === 'Подпись отменена' ? 'Подключение отменено' : said; /* подписывать ещё ничего не просили */
      if (inside) { text('purseSay', why); $('purseSay').classList.add('bad'); } else tell(where, why, true); }
  }
  function purse(view) {
    const item = (name, onclick) => el('button', { type: 'button', onclick }, name), link = (name, href) => el('a', { href, target: '_blank', rel: 'noopener' }, name);
    const parts = {
      pick: () => {
        const list = W.list();
        return [...list.map((w) => item(w.name, () => enter(() => W.connect(w.id)))),
          list.length ? null : PHONE ? link('Открыть в Keplr', 'https://deeplink.keplr.app/web-browser?url=' + encodeURIComponent(location.href)) : link('Установить Keplr', 'https://www.keplr.app/get'),
          item('Без кошелька, по адресу', () => purse('watch'))];
      },
      watch: () => {
        const input = el('input', { class: 'addr', id: 'purseAddr', placeholder: 'gonka1…', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
        return [el('form', { onsubmit: (e) => { e.preventDefault(); enter(() => W.watch(input.value.trim())); } }, el('label', { for: 'purseAddr' }, 'Адрес'), input, el('button', {}, 'Смотреть'))];
      },
      mine: () => [el('div', { class: 'who' }, el('code', {}, S.key.address), copier(S.key.address)), item('Сменить кошелёк', () => purse('pick')),
        item('Отключить кошелёк', () => { W.forget(); $('purse').close(); use(null); })],
    }[view]();
    text('purseSay', '');
    $('purseBody').replaceChildren(...parts.filter(Boolean));
    if (!$('purse').open) $('purse').showModal();
    const first = $('purseBody').querySelector('input,button,a');
    first.focus();
    $('wallet').setAttribute('aria-expanded', 'true');
  }

  /* ---------- роли и запуск ---------- */
  function route() {
    const was = role;
    role = location.hash.slice(1); if (!ROLES[role]) role = '';
    document.body.className = role || 'choosing';
    document.title = role ? ROLES[role] + (cfg.lang === 'zh' ? ' · ' : ', ') + TITLE : TITLE;
    if (role === was) return;
    if (roles[was] && roles[was].leave) roles[was].leave();
    if (roles[role] && roles[role].enter) roles[role].enter(was);
    scrollTo(0, 0); draw();
  }
  function start() {
    W.listen(use);
    const back = W.restore().then((key) => { settled = true; if (key) use(key); else draw(); });
    const rec = sent.get(), was = ended.get();
    route(); recall();
    if (rec && rec.lost) recollect(rec, back);
    else if (rec) follow(rec);
    else if (was) back.then(() => S.key && S.key.address !== was.by || announce(was.where && $(was.where) ? was.where : null, String(was.s), was.bad)); /* смена счёта стирает слова */
    check(); load();
    setInterval(refresh, cfg.refreshSeconds * 1000);
  }
  $('wallet').onclick = () => { if (S.key) purse('mine'); else connect(); };
  $('purse').onclose = () => $('wallet').setAttribute('aria-expanded', 'false');
  $('purse').onclick = (e) => { if (e.target === $('purse')) $('purse').close(); };
  addEventListener('hashchange', route);
  addEventListener('storage', (e) => { const r = e.key === SENT && !S.busy && sent.get(); if (r && !r.lost) follow(r); });
  addEventListener('scroll', strip, { passive: true });
  $('stripX').onclick = () => { const i = past.indexOf(band); ended.set(null); if (i < 0) tell(talk.where, ''); else { past.splice(i, 1); strip(); } };
  document.addEventListener('visibilitychange', refresh);
  document.addEventListener('DOMContentLoaded', start);

  return { cfg, net, S, $, text, put, show, wide, say, row, el, big, words, gnk, vgnk, plus, up, fee, short, pct, day, list, parts, button, table, percent, pick, rays, sun, act, call, stop: C.oops, connect, load, draw, schedule,
    role(name, r) { roles[name] = r; } };
})();
