/* Рисунки сайта. Один приём на всё: сплошной круг - GNK сейчас, 180 лучей - 180 эпох вестинга.
 * Работает и при сборке (картинки главной), и в приложении (шкалы). */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.GnkArt = make(); })(this, function () {
  'use strict';
  function n(x) { return String(Math.round(x * 100) / 100); }
  /* Угол в градусах: 0 - вверх, дальше по часовой стрелке. */
  function at(cx, cy, r, deg) { var a = (deg - 90) * Math.PI / 180; return [n(cx + r * Math.cos(a)), n(cy + r * Math.sin(a))]; }
  function ray(cx, cy, r0, r1, deg, attrs) {
    var a = at(cx, cy, r0, deg), b = at(cx, cy, r1, deg);
    return '<line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '"' + (attrs ? ' ' + attrs : '') + '/>';
  }
  function rays(cx, cy, r0, r1, from, step, count, attrs) {
    for (var s = '', i = 0; i < count; i++) s += ray(cx, cy, r0, r1, from + step * (i + 0.5), attrs && attrs(i));
    return s;
  }
  function sector(cx, cy, r, from, to, attrs) {
    var a = at(cx, cy, r, from), b = at(cx, cy, r, to);
    return '<path d="M' + cx + ' ' + cy + 'L' + a[0] + ' ' + a[1] + 'A' + r + ' ' + r + ' 0 ' + (to - from > 180 ? 1 : 0) + ' 1 ' + b[0] + ' ' + b[1] + 'Z" ' + (attrs || '') + '/>';
  }
  function svg(box, body, attrs) { return '<svg viewBox="' + box + '" ' + (attrs || 'aria-hidden="true"') + '>' + body + '</svg>'; }

  /* Знак: слева сплошной полукруг, справа 180 лучей через градус. Лучи занимают больше места: потом GNK приходит больше. */
  var MORE = Math.sqrt(1 / 0.85);
  /* Поле вокруг знака: его лучи продолжаются вправо до краёв, влево расходятся круги. Показывать ли поле, решает страница (theme.css его прячет). */
  function halo() {
    for (var arcs = '', r = 300; r <= 4200; r += 41) arcs += '<path d="M0 ' + (-r) + 'A' + r + ' ' + r + ' 0 0 0 0 ' + r + '"/>';
    return '<g class="halo"><g class="far">' + rays(0, 0, 260 * MORE + 13, 4200, 0, 1.5, 120) + '</g><g class="rings">' + arcs + '</g></g>';
  }
  function emblem() {
    return svg('-300 -300 600 600', halo() + '<g class="rays">' + rays(0, 0, 0, 260 * MORE, 0, 1, 180, function (i) { return 'style="--i:' + i + '"'; }) + '</g>' +
      sector(0, 0, 260, 180, 360, 'class="solid"'), 'class="emblem" aria-hidden="true"');
  }
  function mark() { return svg('-30 -30 60 60', sector(0, 0, 26, 180, 360, 'class="solid"') + '<g class="rays">' + rays(0, 0, 5, 28, 0, 18, 10) + '</g>', 'class="mark" aria-hidden="true"'); }

  /* Иконка вкладки: тот же знак на двух полях. round - скругление углов. */
  function icon(round) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><clipPath id="c"><rect width="64" height="64" rx="' + round + '"/></clipPath><g clip-path="url(#c)"><path fill="#ff7a2f" d="M0 0h32v64H0z"/><path fill="#2e1033" d="M32 0h32v64H32z"/>' +
      sector(32, 32, 22, 180, 360, 'fill="#2e1033"') + '<g stroke="#f7c6da" stroke-width="3.4">' + rays(32, 32, 0, 24, 0, 20, 9) + '</g></g></svg>';
  }

  /* Картинка 1: видеокарта, у которой вентиляторы - тот же знак. */
  function card() {
    var b = '<rect class="a" x="52" y="92" width="336" height="150" rx="16"/><rect class="a" x="30" y="72" width="14" height="192" rx="3"/>';
    for (var i = 0; i < 14; i++) b += '<rect class="a" x="' + (118 + i * 13) + '" y="248" width="8" height="18"/>';
    b += '<circle class="b" cx="142" cy="167" r="57"/><circle class="b" cx="296" cy="167" r="57"/>';
    b += '<g class="ar fan">' + rays(296, 167, 12, 50, 0, 10, 36) + '</g><circle class="a" cx="142" cy="167" r="42"/><circle class="b" cx="142" cy="167" r="9"/>';
    return svg('0 0 420 320', b);
  }
  /* Картинка 2: награда с вестингом и свободные GNK меняются местами. */
  function swap() {
    var tip = function (x, y, d) { return '<path class="arrow" d="M' + (x - 13 * d) + ' ' + (y - 13) + 'L' + x + ' ' + y + 'L' + (x - 13 * d) + ' ' + (y + 13) + '"/>'; };
    return svg('0 0 420 320',
      '<g class="rays2 turn">' + rays(108, 160, 14, 74 * MORE, 0, 4, 90) + '</g><circle class="solid2" cx="312" cy="160" r="74"/>' +
      '<path class="arrow flow" d="M108 58C150 22 270 22 312 58"/>' + '<g transform="rotate(42 312 58)">' + tip(312, 58, 1) + '</g>' +
      '<path class="arrow flow" d="M312 262C270 298 150 298 108 262"/>' + '<g transform="rotate(42 108 262)">' + tip(108, 262, -1) + '</g>');
  }
  /* Картинка 3: лучи эпоха за эпохой становятся сплошными. */
  function payout() {
    return svg('0 0 420 320', '<g class="pr">' + rays(210, 160, 4, 128, 0, 2, 180) + '</g>' + '<circle class="ps" cx="210" cy="160" r="128"/>');
  }

  /* Шкала покупателя: полукруг из 180 лучей. list: [{h: длина 0..1, c: класс}] */
  function dialRays(list) {
    for (var s = '', i = 0; i < list.length; i++) s += ray(320, 320, 206, 206 + Math.max(0.03, list[i].h) * 104, -90 + (i + 0.5) * 180 / list.length, 'class="' + list[i].c + '"');
    return s;
  }
  /* Шкала майнера: сплошной полукруг и 40 делений - ближайшие 40 эпох.
   * lit - сколько первых делений светится или функция: деление i -> светится ли (выставленные эпохи бывают не подряд). */
  function dialSun(total, lit) {
    var on = typeof lit === 'function' ? lit : function (i) { return i < lit; }, s = sector(320, 320, 262, -90, 90, 'class="sun"');
    for (var i = 0; i < total; i++) s += ray(320, 320, 280, 310, -90 + (i + 0.5) * 180 / total, 'class="' + (on(i) ? 'on' : 'off') + '"');
    return s;
  }
  return { emblem: emblem, mark: mark, icon: icon, card: card, swap: swap, payout: payout, dialRays: dialRays, dialSun: dialSun };
});
