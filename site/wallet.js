/* Кошелёк: Keplr, GGWallet и просмотр по адресу без кошелька. Сеть и её описание для Keplr - из VestConfig страницы.
 *   list()           какие кошельки есть сейчас: [{id, name}]
 *   connect(id)      подключить -> ключ {address, pubkey, wallet}: pubkey - 33 байта, wallet - имя кошелька
 *   watch(address)   только смотреть -> ключ, в нём pubkey: null
 *   restore()        прошлый выбор без нажатий и окон -> ключ или null; звать при запуске страницы
 *   listen(f)        f(ключ) - в кошельке переключили счёт; звать один раз при запуске
 *   current()        счёт, выбранный в кошельке сейчас -> ключ или null
 *   sign(doc)        {signed, signature: base64}; выбран другой счёт - ошибка, ничего не подписано
 *   forget()         отключить */
var VestWallet = (function () {
  'use strict';
  const { oops, isAddress, toBase64, fromBase64 } = typeof module !== 'undefined' ? require('./core.js') : VestCore;
  const NAMES = { keplr: 'Keplr', gonkaWallet: 'GGWallet' }, MEMORY = 'vest-wallet';
  let id = '', key = null; /* id пустой - просмотр по адресу или никто не подключён */
  let silent = true; /* на последний вопрос кошелёк ещё не ответил: без просьбы человека его не спрашиваем */

  /* Выбор помнит браузер */
  const memory = {
    get() {
      try {
        const { id, address, pubkey } = JSON.parse(localStorage.getItem(MEMORY)), known = id ? NAMES[id] && pubkey : true;
        return known && isAddress(address, 20) ? { id, key: { address, pubkey: id ? fromBase64(pubkey) : null, wallet: NAMES[id] || null } } : null;
      } catch { return null; }
    },
    set() {
      try {
        if (key) localStorage.setItem(MEMORY, JSON.stringify({ id, address: key.address, pubkey: key.pubkey && toBase64(key.pubkey) }));
        else localStorage.removeItem(MEMORY);
      } catch { /* хранилище закрыто */ }
    },
  };
  function use(newId, newKey) { id = newId; key = newKey; memory.set(); return key; }

  const list = () => Object.keys(NAMES).filter((k) => globalThis[k]).map((k) => ({ id: k, name: NAMES[k] }));

  /* Если закрыть окно с паролем, GGWallet молчит ещё пять минут, и всё это время кнопки сайта стояли бы закрытыми. Ждём минуту. */
  const ask = (from) => new Promise((ok, no) => {
    const late = setTimeout(() => no(oops('Кошелёк не ответил. Откройте его и нажмите ещё раз')), 60000);
    globalThis[from].getKey(VestConfig.chainId).then(ok, no).finally(() => clearTimeout(late));
  });
  async function read(from) {
    const x = await ask(from), pubkey = new Uint8Array(Object.values(x.pubKey)); /* бывает и массивом байтов, и объектом с числами */
    if (!isAddress(x.bech32Address, 20) || pubkey.length !== 33) throw oops('Кошелёк не показал счёт Gonka');
    silent = false;
    return { address: x.bech32Address, pubkey, wallet: NAMES[from] };
  }
  async function connect(newId) {
    const wallet = globalThis[newId], chain = VestConfig.chainId;
    try { await wallet.enable(chain); } catch (e) {
      if (!/chain info|not supported|unknown chain/i.test(e?.message) || !wallet.experimentalSuggestChain) throw e;
      await wallet.experimentalSuggestChain(VestConfig.keplrChain); /* сеть кошельку незнакома: он спросит, добавить ли её */
      await wallet.enable(chain);
    }
    return use(newId, await read(newId));
  }
  function watch(address) {
    const a = String(address || '').trim();
    if (!isAddress(a, 20)) throw oops('Адрес неверный. Скопируйте его целиком');
    return use('', { address: a, pubkey: null, wallet: null });
  }

  /* Расширение появляется позже страницы: ждём его событие, а на случай, если оно уже прошло, проверяем сами */
  const appeared = (k) => new Promise((ok) => {
    const look = () => { if (globalThis[k]) ok(true); };
    look(); addEventListener(k + '#initialized', look); setTimeout(look, 300); setTimeout(() => ok(!!globalThis[k]), 1500);
  });
  /* Сам кошелёк здесь не спрашиваем: закрытый паролем открыл бы своё окно, хотя человек пришёл только посмотреть.
   * Если счёт с тех пор сменили, это выяснится перед подписью. */
  async function restore() {
    const saved = memory.get();
    if (!saved || (saved.id && !await appeared(saved.id))) return null;
    return key || use(saved.id, saved.key); /* пока ждали, человек мог подключиться сам */
  }

  async function current() {
    if (!id) return key;
    const from = id, now = await read(from);
    return id === from ? use(from, now) : key; /* пока кошелёк отвечал, могли отключиться */
  }
  /* О смене счёта Keplr сообщает сам. GGWallet молчит, поэтому его спрашиваем, когда человек вернулся на страницу - с другой вкладки или
   * из окошка кошелька. Закрытый паролем, он открывает на это своё окно, а если окно закрыли, просто не отвечает: второй раз не спрашиваем,
   * пока человек сам не нажмёт кнопку. */
  function listen(f) {
    const look = async () => {
      const was = key;
      silent = true;
      try { const now = await current(); if (was && now && now.address !== was.address) f(now); } catch { /* закрыт или не дал счёт */ }
    };
    const back = () => { if (id === 'gonkaWallet' && !document.hidden && !silent) look(); };
    addEventListener('keplr_keystorechange', () => { if (id === 'keplr') look(); });
    addEventListener('focus', back); document.addEventListener('visibilitychange', back);
  }

  /* Подписываем только тем счётом, от которого собрана транзакция. Комиссию считает сайт: Keplr не знает, что вызов контракта дороже перевода. */
  async function sign(doc) {
    if (!id) throw oops('Без кошелька подписать нельзя');
    const { sender, creator } = doc.msgs[0].value, who = sender || creator, now = await current();
    if (!now || now.address !== who) throw oops('В кошельке выбран другой счёт. Проверьте и нажмите ещё раз');
    const { signed, signature } = await globalThis[id].signAmino(VestConfig.chainId, who, doc, { preferNoSetFee: true, preferNoSetMemo: true });
    return { signed, signature: signature.signature };
  }
  const forget = () => { use('', null); };
  /* По этой пометке страница отличает слова кошелька от слов узла (explain в core.js) */
  const marked = (f) => (...a) => f(...a).catch((e) => { throw e?.own ? e : Object.assign(new Error(e?.message || String(e || '')), { wallet: true }); });

  return { list, connect: marked(connect), watch, restore, listen, current: marked(current), sign: marked(sign), forget };
})();
if (typeof module !== 'undefined') module.exports = VestWallet;
