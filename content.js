/* Content script: fixed panel on the right with the matchup, refreshed every 3s,
   plus a small badge on the move you are aiming at. */
'use strict';

var POLL_MS = 3000;
var MAX_TEXT = 200000;

var panel = null;
var statusEl = null;
var trainerBody = null;
var opponentBody = null;
var matchupEl = null;
var movesEl = null;
var teamEl = null;
var teamCache = {};
var badge = null;
var timer = null;
var data = { trainer: null, opponent: null };
var lastKey = '';

// golpes lidos do menu de luta (só existem no seu turno, então ficam guardados)
var myMoves = [];
var myMovesOwner = null;
var myMovesSig = '';
var foeMoves = [];
var logSig = '';

/* ------------------------------------------------------------------ leitura */

function battleLogEl() {
  return document.querySelector('.battle-log, .battle-history');
}

function inBattle() {
  return !!battleLogEl();
}

function battleText() {
  var log = battleLogEl();
  var text = log && log.innerText ? log.innerText : document.body.innerText;
  return (text || '').slice(-MAX_TEXT);
}

function tooltipPokemon(selector) {
  var el = document.querySelector(selector);
  if (!el || !el.getAttribute) return null;
  var tip = el.getAttribute('data-tooltip') || '';
  var match = tip.match(/([A-Z][A-Za-z'.-]+(?:\s[A-Z][A-Za-z'.-]+)?)\s*(?:Lv|\()/);
  return match ? PokeNames.toSlug(match[1]) : null;
}

/* ---- descobrir quem é quem no DOM de verdade -------------------------------
   O cliente usa .trainer-near (você) e .trainer-far (oponente), e os statbars
   são .statbar.lstatbar / .rstatbar — não existe .trainer-1/.trainer-2. */

function trainerName(side) {
  var el = document.querySelector('.trainer.trainer-' + side + ' strong');
  return el && el.textContent ? el.textContent.trim() : null;
}

function escapeRe(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** "<nome do jogador> sent out X!" -> slug do X (último que aparecer). */
function sentOutOf(text, name) {
  if (!name) return null;
  var re = new RegExp('(?:^|\\n)\\s*' + escapeRe(name) + '\\s+(?:sent out|enviou)\\s+([^!.\\n]+)!', 'gi');
  var last = null;
  var m;
  while ((m = re.exec(text)) !== null) last = m;
  return last ? PokeNames.toSlug(last[1]) : null;
}

/** Nome do Pokémon no tooltip do statbar (quando o cliente já preencheu). */
function statbarPokemon(which) {
  var sel = which === 'left'
    ? '.statbar.lstatbar, .statbar.leftstatbar'
    : '.statbar.rstatbar, .statbar.rightstatbar';
  var el = document.querySelector(sel);
  if (!el || !el.getAttribute) return null;

  var tip = el.getAttribute('data-tooltip') || '';
  if (!tip) return null;

  var parts = tip.replace(/<[^>]+>/g, '|').split('|');
  for (var i = 0; i < parts.length; i += 1) {
    var token = parts[i].trim();
    if (!token) continue;
    if (/^(lv\.?|level)\s*\d+/i.test(token)) continue;
    if (/^[\d\s\/%()]+$/.test(token)) continue;
    if (/^pokemon\|/i.test(token)) continue;
    var slug = PokeNames.toSlug(token);
    if (slug && slug.length > 2) return slug;
  }
  return null;
}

function collect() {
  var text = battleText();
  var near = trainerName('near');
  var far = trainerName('far');

  // 1) "quem mandou pra fora", com o nome de quem mandou (o mais confiável)
  var trainer = sentOutOf(text, near);
  var opponent = sentOutOf(text, far);

  // 2) barra de status (quando o tooltip já está preenchido)
  if (!trainer) trainer = statbarPokemon('left');
  if (!opponent) opponent = statbarPokemon('right');

  // 3) protocolo / texto genérico
  if (!trainer) trainer = PokeNames.extractPokemon(text, 'trainer');
  if (!opponent) opponent = PokeNames.extractPokemon(text, 'opponent');

  return { trainer: trainer, opponent: opponent };
}

/* ---- seus golpes: o menu de luta traz nome + tipo de cada um ---------------- */

/**
 * Lê os botões do .movemenu. Cada um tem data-tooltip="move|Flamethrower|0" e a
 * classe type-fire — que é o tipo *efetivo* (Pixilate, Aerilate, Protean já aplicados).
 * @returns {Array|null}
 */
function moveButtonEntry(btn) {
  var tip = btn.getAttribute('data-tooltip') || btn.getAttribute('aria-label') || '';
  var found = tip.match(/^(move|maxmove|zmove)\|([^|]+)\|/);
  var label = (btn.childNodes[0] && btn.childNodes[0].nodeValue || '').trim() || (found ? found[2] : '');

  var type = null;
  var cls = String(btn.className || '').match(/\btype-([a-z]+)\b/);
  if (cls && PokeTypes.TYPES.indexOf(cls[1]) !== -1) type = cls[1];
  if (!type) {
    var small = btn.querySelector('small.type');
    var text = small && small.textContent ? small.textContent.trim().split(/\s+/)[0].toLowerCase() : '';
    if (text && PokeTypes.TYPES.indexOf(text) !== -1) type = text;
  }
  // último recurso: o nome do tipo escrito em algum lugar do botão
  if (!type) type = moveType(tip) || moveType(btn.textContent || '');

  var name = found ? found[2] : label;
  var entry = PokeMoves.move(name) || PokeMoves.move(label);
  if (!entry) {
    entry = { id: PokeMoves.toMoveId(name || label), name: label || name, type: type, power: 0, category: 'unknown' };
  }
  return PokeMoves.overrideType(entry, type) || entry;
}

/**
 * Lê os botões do .movemenu. Cada um tem data-tooltip="move|Flamethrower|0" e a
 * classe type-fire — que é o tipo *efetivo* (Pixilate, Aerilate, Protean já aplicados).
 * @returns {Array|null}
 */
function readMoveMenu() {
  var menu = document.querySelector('.movemenu');
  if (!menu) return null;

  var out = [];
  var seen = {};
  Array.prototype.slice.call(menu.querySelectorAll('button')).forEach(function (btn) {
    var tip = btn.getAttribute('data-tooltip') || '';
    if (!/^(move|maxmove|zmove)\|/.test(tip)) return; // botão de alvo/terastallize, não é golpe

    var entry = moveButtonEntry(btn);
    if (seen[entry.id]) return;
    seen[entry.id] = true;
    out.push(entry);
  });

  return out.length ? out : null;
}

/** Golpes revelados do oponente no log (só os que ele já usou). */
function readFoeMoves(text) {
  return PokeMoves.revealed(text, 'opponent').filter(function (m) { return !!m.type; });
}

/**
 * Só o trecho do log desde a última vez que o oponente colocou um Pokémon na
 * frente — senão a lista mistura os golpes de todos os Pokémon dele na batalha.
 * @param {string} text
 * @returns {string}
 */
function foeSegment(text) {
  var far = trainerName('far');
  var lines = String(text).split('\n');
  var start = 0;

  for (var i = 0; i < lines.length; i += 1) {
    var line = lines[i].trim();
    if (!line) continue;
    var sentOut = far && new RegExp('^' + escapeRe(far) + '\\s+(?:sent out|enviou)\\b').test(line);
    if (sentOut || /^The opposing\s+.+\s+was dragged out/i.test(line)) start = i;
  }
  return lines.slice(start).join('\n');
}

/* ------------------------------------------------------------------ painel */

function styleOnce() {
  if (document.getElementById('psm-style')) return;
  var style = document.createElement('style');
  style.id = 'psm-style';
  style.textContent = [
    '#psm-panel{position:fixed;top:60px;right:12px;width:298px;z-index:2147483001;',
    'font:12px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,sans-serif;color:#e9e7f0;',
    'background:linear-gradient(180deg,#15151f 0%,#0e0e15 55%,#0b0b12 100%);',
    'border:1px solid rgba(255,255,255,.08);border-radius:18px;',
    'box-shadow:0 26px 64px -18px rgba(0,0,0,.85),inset 0 1px 0 rgba(255,255,255,.045);',
    'overflow-y:auto;overflow-x:hidden;max-height:calc(100vh - 84px);',
    'scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.16) transparent;backdrop-filter:blur(14px)}',
    '#psm-panel.psm-hidden{display:none}',
    '#psm-panel::-webkit-scrollbar{width:7px}',
    '#psm-panel::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:99px}',
    '#psm-panel::-webkit-scrollbar-thumb:hover{background:rgba(255,255,255,.26)}',
    '#psm-panel::-webkit-scrollbar-track{background:transparent}',
    '#psm-head{position:sticky;top:0;z-index:3;display:flex;align-items:center;gap:8px;padding:11px 12px;',
    'background:linear-gradient(90deg,rgba(149,255,119,.10),rgba(255,92,138,.10)),rgba(13,13,20,.94);',
    'border-bottom:1px solid rgba(255,255,255,.07);backdrop-filter:blur(10px)}',
    '.psm-brand{display:flex;align-items:center;gap:7px;flex:1;min-width:0}',
    '.psm-live{width:6px;height:6px;border-radius:50%;background:#95ff77;flex:0 0 auto;',
    'box-shadow:0 0 9px rgba(149,255,119,.85)}',
    '#psm-head b{font-size:9.5px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:#cbc6de}',
    '#psm-close{background:rgba(255,255,255,.05);border:0;color:#8f8aa6;cursor:pointer;',
    'font:400 15px/1 system-ui;width:22px;height:22px;border-radius:7px;padding:0;',
    'transition:background .15s,color .15s}',
    '#psm-close:hover{background:rgba(255,92,138,.22);color:#ffd8e2}',
    '.psm-card{padding:13px}',
    '.psm-card+.psm-card{border-top:1px solid rgba(255,255,255,.055)}',
    '.psm-top{display:flex;align-items:center;gap:10px}',
    '.psm-sprite{width:50px;height:50px;flex:0 0 auto;border-radius:13px;display:grid;place-items:center;',
    'background:radial-gradient(circle at 50% 25%,color-mix(in srgb,var(--tint,#888) 26%,transparent),',
    'rgba(255,255,255,.02) 72%);border:1px solid color-mix(in srgb,var(--tint,#888) 30%,rgba(255,255,255,.06))}',
    '.psm-sprite img{width:46px;height:46px;image-rendering:pixelated;',
    'filter:drop-shadow(0 4px 8px rgba(0,0,0,.55))}',
    '.psm-sprite .psm-glyph{font-size:20px;filter:saturate(1.15)}',
    '.psm-id{min-width:0;flex:1}',
    '.psm-who{font-size:8.5px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;',
    'color:#807a99;margin-bottom:3px}',
    '.psm-name{font-size:14.5px;font-weight:800;letter-spacing:-.015em;line-height:1.15;',
    'text-transform:capitalize;color:#f5f3fb;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.psm-types{display:flex;gap:4px;flex-wrap:wrap;margin-top:6px}',
    '.psm-type{font-size:9px;font-weight:900;padding:2px 7px;border-radius:5px;text-transform:uppercase;',
    'letter-spacing:.06em;color:#15141c;line-height:1.5}',
    '.psm-sec{margin-top:12px}',
    '.psm-lbl{display:flex;align-items:center;gap:6px;font-size:8.5px;font-weight:800;letter-spacing:.14em;',
    'text-transform:uppercase;color:#7d7795;margin-bottom:6px}',
    '.psm-lbl:before{content:"";width:10px;height:2px;border-radius:2px;background:#4a4560;flex:0 0 auto}',
    '.psm-lbl .psm-n{margin-left:auto;font-size:8.5px;letter-spacing:0;color:#5f5a75;font-weight:700}',
    '.psm-list{display:grid;grid-template-columns:1fr 1fr;gap:4px 5px}',
    '.psm-item{display:flex;align-items:center;gap:6px;min-width:0;padding:4px 6px;border-radius:8px;',
    'background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.045)}',
    '.psm-item .psm-swatch{width:7px;height:7px;border-radius:2px;flex:0 0 auto}',
    '.psm-item .psm-tname{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
    'font-size:10px;font-weight:600;color:#c9c5db;text-transform:capitalize}',
    '.psm-item b{font-size:9px;font-weight:900;padding:1px 4px;border-radius:4px;color:#cfcbe0;',
    'background:rgba(255,255,255,.07);flex:0 0 auto}',
    '.psm-item.weak b{background:#ff4d80;color:#1c040c}',
    '.psm-item.weak4 b{background:#ff2f69;color:#fff}',
    '.psm-item.resist b{background:#9dff80;color:#0a1a05}',
    '.psm-item.immune b{background:#a9a4bd;color:#141320}',
    '.psm-none{font-size:10.5px;color:#6b6580}',
    '#psm-moves{padding:12px 13px 13px;border-top:1px solid rgba(255,255,255,.055);',
    'background:linear-gradient(180deg,rgba(149,255,119,.05),transparent 72%)}',
    '#psm-moves.psm-hidden{display:none}',
    '.psm-move{position:relative;display:flex;align-items:center;gap:7px;margin-top:5px;',
    'padding:6px 8px 6px 10px;border-radius:9px;background:rgba(255,255,255,.03);overflow:hidden}',
    '.psm-move .psm-edge{position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--tc,#8a8798)}',
    '.psm-move .psm-bar{position:absolute;left:0;bottom:0;height:2px;width:var(--bar,0%);',
    'background:linear-gradient(90deg,rgba(149,255,119,.95),rgba(149,255,119,.25))}',
    '.psm-move .psm-memoji{font-size:11px;flex:0 0 auto;line-height:1}',
    '.psm-move .psm-mname{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
    'font-size:11.5px;font-weight:600;color:#e7e4f1}',
    '.psm-move.psm-status .psm-mname{color:#8b86a1;font-weight:500;font-style:italic}',
    '.psm-move .psm-mbp{font-size:9px;color:#736e88;flex:0 0 22px;text-align:right;',
    'font-variant-numeric:tabular-nums}',
    '.psm-move b.psm-mmult{flex:0 0 auto;min-width:32px;text-align:center;font-size:10px;font-weight:900;',
    'padding:2px 5px;border-radius:6px;background:rgba(255,255,255,.07);color:#cfcbe0}',
    '.psm-move.great b.psm-mmult{background:#95ff77;color:#0b1a06}',
    '.psm-move.good b.psm-mmult{background:rgba(149,255,119,.5);color:#0b1a06}',
    '.psm-move.bad b.psm-mmult{background:rgba(255,77,128,.9);color:#1c040c}',
    '.psm-move.immune b.psm-mmult{background:rgba(169,164,189,.85);color:#141320}',
    '.psm-move.best{background:rgba(149,255,119,.09);box-shadow:inset 0 0 0 1px rgba(149,255,119,.22)}',
    '.psm-move:hover{background:rgba(255,255,255,.055)}',
    '.psm-star{font-size:8.5px;color:#f7d02c;flex:0 0 auto}',
    '#psm-team{padding:12px 13px 13px;border-top:1px solid rgba(255,255,255,.055)}',
    '#psm-team.psm-hidden{display:none}',
    '#psm-team .psm-team-title{font-size:8.5px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;',
    'color:#7d7795;margin-bottom:7px}',
    '#psm-team .psm-member{display:flex;align-items:center;gap:7px;padding:5px 0}',
    '#psm-team .psm-member+.psm-member{border-top:1px solid rgba(255,255,255,.04)}',
    '#psm-team .psm-mname{font-weight:600;font-size:11px;flex:1;min-width:0;overflow:hidden;',
    'text-overflow:ellipsis;white-space:nowrap;text-transform:capitalize;color:#dcd9e8}',
    '#psm-team .psm-dots{display:inline-flex;gap:2px;margin-left:4px;font-size:9.5px}',
    '#psm-team .psm-verdict{font-size:9px;font-weight:800;padding:2px 7px;border-radius:6px;',
    'white-space:nowrap;font-variant-numeric:tabular-nums}',
    '#psm-team .psm-verdict.good{background:rgba(149,255,119,.16);color:#b6f5a0}',
    '#psm-team .psm-verdict.mid{background:rgba(255,255,255,.06);color:#a9a4bd}',
    '#psm-team .psm-verdict.bad{background:rgba(255,92,138,.18);color:#ffa8c2}',
    '#psm-matchup{padding:12px 13px 13px;border-top:1px solid rgba(255,255,255,.055)}',
    '#psm-status{padding:7px 13px 8px;font-size:8.5px;letter-spacing:.04em;color:#5c5771;',
    'border-top:1px solid rgba(255,255,255,.045);display:flex;justify-content:space-between;gap:8px}',
    '#psm-badge{position:fixed;z-index:2147483002;pointer-events:none;display:flex;align-items:center;gap:7px;',
    'font:800 11px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:7px 10px;',
    'border-radius:10px;background:rgba(12,12,19,.97);border:1px solid rgba(255,255,255,.14);color:#eceaf3;',
    'box-shadow:0 14px 34px rgba(0,0,0,.7);backdrop-filter:blur(8px)}',
    '#psm-badge .psm-bmult{font-size:11px;font-weight:900;padding:1px 6px;border-radius:5px;',
    'background:rgba(255,255,255,.12)}',
    '#psm-badge.psm-great{border-color:rgba(149,255,119,.6)}',
    '#psm-badge.psm-great .psm-bmult{background:#95ff77;color:#0b1a06}',
    '#psm-badge.psm-good{border-color:rgba(184,232,143,.45)}',
    '#psm-badge.psm-bad{border-color:rgba(255,92,138,.55)}',
    '#psm-badge.psm-bad .psm-bmult{background:#ff4d80;color:#1c040c}',
    '#psm-badge.psm-immune{border-color:rgba(169,164,189,.5)}',
    '#psm-badge.psm-immune .psm-bmult{background:#a9a4bd;color:#141320}',
    '#psm-badge.psm-hidden{display:none}'
  ].join('');
  document.head.appendChild(style);
}

function typePill(type) {
  var el = document.createElement('span');
  el.className = 'psm-type';
  el.style.background = PokeTypes.color(type);
  el.textContent = type;
  return el;
}

/** Cor da etiqueta conforme o multiplicador (vale pra fraqueza, resistência e "taking"). */
function toneOf(multiplier) {
  if (multiplier === 0) return 'immune';
  if (multiplier >= 4) return 'weak weak4';
  if (multiplier > 1) return 'weak';
  if (multiplier < 1) return 'resist';
  return '';
}

function typeItem(entry) {
  var el = document.createElement('div');
  el.className = 'psm-item ' + toneOf(entry.multiplier);

  var swatch = document.createElement('span');
  swatch.className = 'psm-swatch';
  swatch.style.background = PokeTypes.color(entry.type);

  var name = document.createElement('span');
  name.className = 'psm-tname';
  name.textContent = entry.type;

  var mult = document.createElement('b');
  mult.textContent = PokeTypes.label(entry.multiplier);

  el.title = entry.type + ' · ' + PokeTypes.label(entry.multiplier);
  el.appendChild(swatch);
  el.appendChild(name);
  el.appendChild(mult);
  return el;
}

/** Seção com contador: "WEAK TO 3" e as linhas em duas colunas. */
function section(label, entries, emptyText) {
  var wrap = document.createElement('div');
  wrap.className = 'psm-sec';

  var lbl = document.createElement('div');
  lbl.className = 'psm-lbl';
  lbl.textContent = label;
  if (entries && entries.length) {
    var count = document.createElement('span');
    count.className = 'psm-n';
    count.textContent = entries.length;
    lbl.appendChild(count);
  }
  wrap.appendChild(lbl);

  if (!entries || !entries.length) {
    var none = document.createElement('span');
    none.className = 'psm-none';
    none.textContent = emptyText || '—';
    wrap.appendChild(none);
    return wrap;
  }

  var list = document.createElement('div');
  list.className = 'psm-list';
  entries.forEach(function (entry) { list.appendChild(typeItem(entry)); });
  wrap.appendChild(list);
  return wrap;
}

/* ---- linha de golpe: emoji do tipo, nome, poder e multiplicador ------------- */

function moveTone(entry) {
  if (entry.category === 'status' || entry.category === 'unknown') return '';
  if (entry.multiplier === 0) return 'immune';
  if (entry.multiplier >= 2) return 'great';
  if (entry.multiplier > 1) return 'good';
  if (entry.multiplier < 1) return 'bad';
  return '';
}

function moveRow(entry, opts) {
  var status = entry.category === 'status' || entry.category === 'unknown';
  var row = document.createElement('div');
  row.className = 'psm-move ' + moveTone(entry) + (status ? ' psm-status' : '') +
    (opts && opts.best ? ' best' : '');
  if (entry.type) row.style.setProperty('--tc', PokeTypes.color(entry.type));
  if (opts && opts.max > 0 && entry.score > 0) {
    row.style.setProperty('--bar', Math.max(6, Math.round((entry.score / opts.max) * 100)) + '%');
  }

  var edge = document.createElement('span');
  edge.className = 'psm-edge';

  var bar = document.createElement('span');
  bar.className = 'psm-bar';

  var em = document.createElement('span');
  em.className = 'psm-memoji';
  em.textContent = entry.type ? PokeTypes.emoji(entry.type) : '❔';

  var name = document.createElement('span');
  name.className = 'psm-mname';
  name.textContent = entry.name;

  var mult = document.createElement('b');
  mult.className = 'psm-mmult';
  mult.textContent = status ? '—' : PokeTypes.label(entry.multiplier);

  row.appendChild(edge);
  row.appendChild(bar);
  row.appendChild(em);
  row.appendChild(name);
  if (opts && opts.best) {
    var star = document.createElement('span');
    star.className = 'psm-star';
    star.textContent = '★';
    star.title = 'your best move on this target';
    row.appendChild(star);
  }

  var bp = document.createElement('span');
  bp.className = 'psm-mbp';
  bp.textContent = status ? '' : (entry.power ? String(entry.power) : '');
  row.appendChild(bp);
  row.appendChild(mult);

  row.title = (entry.name || '') +
    (entry.type ? ' · ' + entry.type : '') +
    (status ? ' · status move' : ' · ' + entry.power + ' BP') +
    ' · ' + PokeTypes.label(entry.multiplier) + ' on this target' +
    (entry.stab ? ' · STAB' : '');
  return row;
}

/**
 * Bloco de golpes avaliados, com barrinha do dano relativo ao melhor golpe.
 * @param {string} title
 * @param {Array} entries  saída de PokeMoves.rateAll
 * @param {string} [emptyText]
 */
function movesBlock(title, entries, emptyText) {
  var wrap = document.createElement('div');
  wrap.className = 'psm-sec';
  var lbl = document.createElement('div');
  lbl.className = 'psm-lbl';
  lbl.textContent = title;
  wrap.appendChild(lbl);

  if (!entries || !entries.length) {
    var none = document.createElement('span');
    none.className = 'psm-none';
    none.textContent = emptyText || 'no moves yet';
    wrap.appendChild(none);
    return wrap;
  }

  var max = 0;
  entries.forEach(function (entry) {
    if (entry.category !== 'status' && entry.score > max) max = entry.score;
  });

  var starred = false;
  entries.forEach(function (entry) {
    var best = false;
    if (!starred && entry.category !== 'status' && entry.score > 0) {
      best = true;
      starred = true;
    }
    wrap.appendChild(moveRow(entry, { best: best, max: max }));
  });
  return wrap;
}

function buildPanel() {
  styleOnce();
  panel = document.createElement('div');
  panel.id = 'psm-panel';

  var head = document.createElement('div');
  head.id = 'psm-head';

  var brand = document.createElement('div');
  brand.className = 'psm-brand';
  var live = document.createElement('span');
  live.className = 'psm-live';
  var title = document.createElement('b');
  title.textContent = 'matchup';
  brand.appendChild(live);
  brand.appendChild(title);

  var close = document.createElement('button');
  close.id = 'psm-close';
  close.type = 'button';
  close.textContent = '×';
  close.title = 'hide panel';
  close.addEventListener('click', function () {
    panel.classList.add('psm-hidden');
    try { chrome.storage.local.set({ panelClosed: true }); } catch (e) { /* noop */ }
  });

  head.appendChild(brand);
  head.appendChild(close);

  trainerBody = document.createElement('div');
  trainerBody.className = 'psm-card';
  opponentBody = document.createElement('div');
  opponentBody.className = 'psm-card';
  teamEl = document.createElement('div');
  teamEl.id = 'psm-team';
  teamEl.className = 'psm-hidden';

  movesEl = document.createElement('div');
  movesEl.id = 'psm-moves';
  movesEl.className = 'psm-hidden';

  matchupEl = document.createElement('div');
  matchupEl.id = 'psm-matchup';
  statusEl = document.createElement('div');
  statusEl.id = 'psm-status';
  statusEl.textContent = 'waiting for the battle…';

  panel.appendChild(head);
  panel.appendChild(trainerBody);
  panel.appendChild(movesEl);
  panel.appendChild(opponentBody);
  panel.appendChild(teamEl);
  panel.appendChild(matchupEl);
  panel.appendChild(statusEl);
  document.body.appendChild(panel);

  badge = document.createElement('div');
  badge.id = 'psm-badge';
  badge.className = 'psm-hidden';
  document.body.appendChild(badge);

  try {
    chrome.storage.local.get('panelClosed', function (items) {
      if (items && items.panelClosed) panel.classList.add('psm-hidden');
    });
  } catch (e) { /* noop */ }
}

function renderCard(container, owner, poke) {
  container.textContent = '';

  if (!poke || !poke.ok) {
    var who = document.createElement('div');
    who.className = 'psm-who';
    who.textContent = owner === 'trainer' ? 'you' : 'opponent';
    container.appendChild(who);

    var msg = document.createElement('div');
    msg.className = 'psm-none';
    msg.textContent = poke && poke.error ? poke.error : 'no data yet';
    container.appendChild(msg);
    return;
  }

  var top = document.createElement('div');
  top.className = 'psm-top';

  var tile = document.createElement('div');
  tile.className = 'psm-sprite';
  tile.style.setProperty('--tint', PokeTypes.color((poke.types || [])[0]));
  if (poke.sprite) {
    var img = document.createElement('img');
    img.src = poke.sprite;
    img.alt = poke.name;
    tile.appendChild(img);
  } else {
    // sem arte da PokeAPI: fica o emoji do tipo, não um buraco
    var glyph = document.createElement('span');
    glyph.className = 'psm-glyph';
    glyph.textContent = PokeTypes.emoji((poke.types || [])[0]);
    tile.appendChild(glyph);
  }
  top.appendChild(tile);

  var info = document.createElement('div');
  info.className = 'psm-id';

  var who = document.createElement('div');
  who.className = 'psm-who';
  who.textContent = owner === 'trainer' ? 'you' : 'opponent';

  var name = document.createElement('div');
  name.className = 'psm-name';
  name.textContent = poke.name;

  var types = document.createElement('div');
  types.className = 'psm-types';
  (poke.types || []).forEach(function (t) { types.appendChild(typePill(t)); });

  info.appendChild(who);
  info.appendChild(name);
  info.appendChild(types);
  top.appendChild(info);
  container.appendChild(top);

  var profile = PokeTypes.defenseProfile(poke.types);
  container.appendChild(section('weak to', profile.weak, 'none 🎉'));
  container.appendChild(section('resists', profile.resist, 'nothing'));
  if (profile.immune.length) {
    container.appendChild(section('immune', profile.immune));
  }

  // golpes que o oponente já mostrou: o que eles fariam em você agora
  var me = data.trainer;
  if (owner === 'opponent' && foeMoves.length && me && me.ok) {
    var rated = PokeMoves.rateAll(foeMoves, me.types, poke.types, PokeTypes);
    container.appendChild(movesBlock('revealed moves vs you', rated));
  }
}

/* ---- menu de troca: mostra os seus Pokémon com o duelo contra o ativo ---- */

function switchMenuButtons() {
  return Array.prototype.slice
    .call(document.querySelectorAll('.switchmenu button, .teampreview button, .party .picon, .party button'))
    // só vale quando o menu está realmente na tela (ele fica escondido entre turnos)
    .filter(function (btn) { return btn.offsetParent !== null || btn.getClientRects().length > 0; });
}

function nameFromButton(btn) {
  var tip = btn.getAttribute('data-tooltip') || btn.getAttribute('aria-label') || '';
  var parts = tip.replace(/<[^>]+>/g, '|').split('|');

  for (var i = 0; i < parts.length; i += 1) {
    var token = parts[i].trim();
    if (!token) continue;

    // "Switch to Gyarados" / "Trocar para Gyarados"
    token = token.replace(/^(switch to|switch|swap to)\s+/i, '').trim();
    if (!token) continue;
    if (/^[\d\s\/%()]+$/.test(token)) continue;
    if (/^(lv\.?|level)\b/i.test(token)) continue;
    // "Water / Flying" é a linha de tipos, não o nome
    if (/\s\/\s/.test(token)) continue;
    if (PokeTypes.TYPES.indexOf(token.toLowerCase()) !== -1) continue;

    var slug = PokeNames.toSlug(token);
    if (slug && slug.length > 2) return slug;
  }

  // fallback: texto do botão
  var label = (btn.textContent || '').trim();
  return label ? PokeNames.toSlug(label) : null;
}

function renderTeam() {
  if (!teamEl) return;
  var buttons = switchMenuButtons();
  var foe = data.opponent;
  if (!buttons.length || !foe || !foe.ok) {
    teamEl.classList.add('psm-hidden');
    return;
  }

  teamEl.classList.remove('psm-hidden');
  teamEl.textContent = '';

  var title = document.createElement('div');
  title.className = 'psm-team-title';
  title.textContent = 'your team vs ' + foe.name;
  teamEl.appendChild(title);

  buttons.forEach(function (btn) {
    var slug = nameFromButton(btn);
    if (!slug) return;

    var row = document.createElement('div');
    row.className = 'psm-member';

    var left = document.createElement('div');
    left.style.cssText = 'display:flex;align-items:center;min-width:0;flex:1';
    var nm = document.createElement('span');
    nm.className = 'psm-mname';
    nm.textContent = slug.replace(/-/g, ' ');
    left.appendChild(nm);

    var poke = teamCache[slug];
    if (poke && poke.ok) {
      var mt = document.createElement('span');
      mt.className = 'psm-dots';
      mt.textContent = (poke.types || []).map(function (t) { return PokeTypes.emoji(t); }).join('');
      left.appendChild(mt);

      var d = PokeTypes.duel(poke.types, foe.types);
      var v = document.createElement('span');
      var tone = d.out > d.inc ? 'good' : d.out === d.inc ? 'mid' : 'bad';
      v.className = 'psm-verdict ' + tone;
      v.textContent = '→ ' + PokeTypes.label(d.out) + ' · ← ' + PokeTypes.label(d.inc);
      v.title = 'deal ' + PokeTypes.label(d.out) + ' · take ' + PokeTypes.label(d.inc);
      row.appendChild(left);
      row.appendChild(v);
    } else {
      var wait = document.createElement('span');
      wait.className = 'psm-verdict mid';
      if (poke && poke.ok === false) {
        wait.textContent = '?';
      } else {
        wait.textContent = '…';
        requestTeamPoke(slug);
      }
      row.appendChild(left);
      row.appendChild(wait);
    }

    teamEl.appendChild(row);
  });
}

function requestTeamPoke(slug) {
  if (teamCache[slug]) return;
  teamCache[slug] = { pending: true };
  chrome.runtime.sendMessage({ action: 'fetchPokemon', pokemonName: slug, pokemonOwner: 'team' }, function (response) {
    if (chrome.runtime.lastError || !response) return;
    teamCache[slug] = response.ok
      ? { ok: true, types: response.data.types, name: response.data.name }
      : { ok: false };
    // fora do render atual: senão o loop que chamou é atropelado
    setTimeout(renderTeam, 30);
  });
}

function renderMatchup() {
  var me = data.trainer;
  var foe = data.opponent;
  matchupEl.textContent = '';
  if (!me || !me.ok || !foe || !foe.ok) return;

  // com os golpes na mão (bloco acima) o "por tipo" vira redundante: só cai nele sem moves
  if (!myMoves.length) {
    matchupEl.appendChild(section('by type', PokeTypes.offenseProfile(me.types, foe.types)));
  }

  matchupEl.appendChild(section('taking', PokeTypes.offenseProfile(foe.types, me.types)));
}

/** Bloco "seus golpes contra o que está na frente" — só existe quando o menu foi lido. */
function renderMoves() {
  if (!movesEl) return;
  movesEl.textContent = '';

  var me = data.trainer;
  var foe = data.opponent;
  if (!me || !me.ok || !foe || !foe.ok || !myMoves.length) {
    movesEl.classList.add('psm-hidden');
    return;
  }

  movesEl.classList.remove('psm-hidden');
  var rated = PokeMoves.rateAll(myMoves, foe.types, me.types, PokeTypes);
  movesEl.appendChild(movesBlock('your moves vs ' + foe.name, rated));
}

function render() {
  if (!panel) return;
  renderCard(trainerBody, 'trainer', data.trainer);
  renderMoves();
  renderCard(opponentBody, 'opponent', data.opponent);
  renderMatchup();
  renderTeam();
}

/* ------------------------------------------------------------------ fetch */

function request(owner, slug) {
  if (!slug) {
    data[owner] = null;
    return;
  }
  if (data[owner] && data[owner].slug === slug && data[owner].ok) return;

  chrome.runtime.sendMessage({ action: 'fetchPokemon', pokemonName: slug, pokemonOwner: owner }, function (response) {
    if (chrome.runtime.lastError || !response) return;
    if (response.ok) {
      data[owner] = {
        ok: true,
        slug: response.data.slug,
        name: response.data.name,
        types: response.data.types,
        sprite: response.data.sprite,
        approximate: !!response.data.approximate
      };
    } else {
      data[owner] = { ok: false, slug: slug, error: response.error };
    }
    render();
  });
}

function tick() {
  if (!inBattle()) {
    if (panel) panel.classList.add('psm-hidden');
    return;
  }

  var found = collect();
  var key = (found.trainer || '') + '|' + (found.opponent || '');
  var changed = key !== lastKey;
  if (changed) {
    lastKey = key;
    if (!found.trainer) data.trainer = null;
    if (!found.opponent) data.opponent = null;
    request('trainer', found.trainer);
    request('opponent', found.opponent);
  }

  // outro Pokémon seu na frente -> outro moveset
  if (found.trainer !== myMovesOwner) {
    myMovesOwner = found.trainer;
    myMoves = [];
    myMovesSig = '';
    changed = true;
  }

  // o menu de golpes só existe no seu turno: guarda o que aparecer
  var fresh = readMoveMenu();
  if (fresh) {
    var sig = fresh.map(function (m) { return m.id + ':' + m.type; }).join(',');
    if (sig !== myMovesSig) {
      myMoves = fresh;
      myMovesSig = sig;
      changed = true;
    }
  }

  // golpes que o oponente já revelou (reparse só quando o log muda)
  var text = battleText();
  var logKey = text.length + '|' + text.slice(-180);
  if (logKey !== logSig) {
    logSig = logKey;
    var foe = readFoeMoves(foeSegment(text));
    var before = foeMoves.map(function (m) { return m.id; }).join(',');
    var after = foe.map(function (m) { return m.id; }).join(',');
    foeMoves = foe;
    if (before !== after) changed = true;
  }

  if (changed) render();
  renderTeam();
  if (statusEl) {
    statusEl.textContent = found.trainer || found.opponent
      ? 'live · refreshes every 3s · ' + new Date().toLocaleTimeString()
      : 'no Pokémon found in the log yet';
  }
}

/* ------------------------------------------- janelinha no golpe (hover) */

var TYPE_NAMES = null;

function moveType(tooltip) {
  if (!tooltip) return null;
  if (!TYPE_NAMES) TYPE_NAMES = PokeTypes.TYPES.slice();
  var text = String(tooltip).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
  for (var i = 0; i < TYPE_NAMES.length; i += 1) {
    var re = new RegExp('\\b' + TYPE_NAMES[i] + '\\b', 'i');
    if (re.test(text)) return TYPE_NAMES[i];
  }
  return null;
}

function hideBadge() {
  if (badge) badge.className = 'psm-hidden';
}

function showBadge(target) {
  if (!badge) return;
  var foe = data.opponent;
  if (!foe || !foe.ok) { hideBadge(); return; }

  var el = target.closest('.movemenu button, .movebutton, [data-move]');
  if (!el) { hideBadge(); return; }

  var move = moveButtonEntry(el);
  var type = move && move.type;
  if (!type) { hideBadge(); return; }

  var mult = PokeTypes.effectiveness(type, foe.types);
  var v = PokeTypes.verdict(mult);

  badge.className = 'psm-' + v.tone;
  var icon = v.tone === 'great' ? '💥' : v.tone === 'good' ? '✅' : v.tone === 'bad' ? '🛡️' : v.tone === 'immune' ? '🚫' : '➖';
  badge.textContent = '';
  var tp = document.createElement('span');
  tp.className = 'psm-type';
  tp.style.background = PokeTypes.color(type);
  tp.textContent = PokeTypes.emoji(type) + ' ' + type;
  var mb = document.createElement('span');
  mb.className = 'psm-bmult';
  mb.textContent = PokeTypes.label(mult);
  var nm = document.createElement('span');
  nm.textContent = move.name;
  nm.style.fontWeight = '700';
  var tx = document.createElement('span');
  tx.style.color = '#a9a4bd';
  tx.style.fontWeight = '600';
  tx.textContent = icon + ' ' + String(v.text).replace(/^[^—]*—\s*/, '');
  badge.appendChild(nm);
  badge.appendChild(tp);
  badge.appendChild(mb);
  badge.appendChild(tx);

  var rect = el.getBoundingClientRect();
  var top = rect.top - 34;
  if (top < 8) top = rect.bottom + 8;
  var left = Math.min(window.innerWidth - 210, Math.max(8, rect.left));
  badge.style.top = top + 'px';
  badge.style.left = left + 'px';
}

document.addEventListener('mouseover', function (e) {
  if (e.target && e.target.closest) showBadge(e.target);
}, true);

// mousemove também: se o ponteiro já estava no golpe, o badge aparece igual
document.addEventListener('mousemove', function (e) {
  if (e.target && e.target.closest && e.target.closest('[data-move], .movemenu button, .movebutton')) showBadge(e.target);
}, { passive: true });

document.addEventListener('mouseout', function (e) {
  if (e.target && e.target.closest && e.target.closest('[data-move], .movemenu button, .movebutton')) hideBadge();
}, true);

/* ------------------------------------------------------------------ ciclo */

function boot() {
  buildPanel();
  tick();
  if (timer) clearInterval(timer);
  timer = setInterval(tick, POLL_MS);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}

/* o popup continua funcionando: pede uma leitura na hora */
chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (message && message.action === 'checkPokemons') {
    lastKey = '';
    tick();
    sendResponse({ ok: true, found: collect() });
  }
  return false;
});
