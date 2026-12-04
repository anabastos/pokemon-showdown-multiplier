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
function readMoveMenu() {
  var menu = document.querySelector('.movemenu');
  if (!menu) return null;

  var out = [];
  var seen = {};
  Array.prototype.slice.call(menu.querySelectorAll('button')).forEach(function (btn) {
    var tip = btn.getAttribute('data-tooltip') || '';
    var found = tip.match(/^(move|maxmove|zmove)\|([^|]+)\|/);
    if (!found) return; // botão de alvo/terastallize, não é golpe

    var label = (btn.childNodes[0] && btn.childNodes[0].nodeValue || '').trim() || found[2];

    var type = null;
    var cls = String(btn.className || '').match(/\btype-([a-z]+)\b/);
    if (cls) type = cls[1];
    if (!type) {
      var small = btn.querySelector('small.type');
      var text = small && small.textContent ? small.textContent.trim().split(/\s+/)[0] : '';
      if (text) type = text.toLowerCase();
    }

    var entry = PokeMoves.move(found[2]) || PokeMoves.move(label);
    if (!entry) {
      entry = { id: PokeMoves.toMoveId(label), name: label, type: type, power: 0, category: 'unknown' };
    }
    entry = PokeMoves.overrideType(entry, type) || entry;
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
    '#psm-panel{position:fixed;top:64px;right:12px;width:258px;z-index:2147483001;',
    'font:12px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#eceaf3;',
    'background:linear-gradient(180deg,rgba(24,22,32,.97),rgba(15,14,20,.97));',
    'border:1px solid rgba(255,255,255,.09);border-radius:16px;',
    'box-shadow:0 18px 44px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.06);overflow:hidden;',
    'backdrop-filter:blur(10px);max-height:calc(100vh - 84px);overflow-y:auto;overflow-x:hidden}',
    '#psm-panel.psm-hidden{display:none}',
    '#psm-panel::-webkit-scrollbar{width:8px}',
    '#psm-panel::-webkit-scrollbar-thumb{background:rgba(255,255,255,.16);border-radius:99px}',
    '#psm-panel::-webkit-scrollbar-track{background:transparent}',
    '#psm-head{display:flex;align-items:center;gap:8px;padding:10px 12px 9px;',
    'background:linear-gradient(90deg,rgba(149,255,119,.12),rgba(255,92,138,.12));',
    'border-bottom:1px solid rgba(255,255,255,.07)}',
    '#psm-head b{font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:#cfc9df;flex:1}',
    '#psm-close{background:rgba(255,255,255,.06);border:0;color:#b9b4c9;font-size:14px;cursor:pointer;',
    'line-height:1;width:20px;height:20px;border-radius:6px;padding:0}',
    '#psm-close:hover{background:rgba(255,255,255,.14);color:#fff}',
    '.psm-card{padding:11px 12px;border-bottom:1px solid rgba(255,255,255,.05)}',
    '.psm-who{font-size:9.5px;letter-spacing:.14em;text-transform:uppercase;color:#8f89a6;margin-bottom:7px}',
    '.psm-top{display:flex;align-items:center;gap:9px;margin-bottom:9px}',
    '.psm-top img{width:44px;height:44px;image-rendering:pixelated;filter:drop-shadow(0 3px 6px rgba(0,0,0,.5))}',
    '.psm-name{font-weight:700;font-size:13px;text-transform:capitalize;letter-spacing:-.01em}',
    '.psm-types{display:flex;gap:4px;flex-wrap:wrap;margin-top:4px}',
    '.psm-type{font-size:9.5px;font-weight:700;padding:2px 7px;border-radius:6px;text-transform:uppercase;',
    'letter-spacing:.04em;color:#12111a;text-shadow:none}',
    '.psm-sec{margin-top:7px}',
    '.psm-lbl{display:flex;align-items:center;gap:4px;font-size:9.5px;letter-spacing:.1em;',
    'text-transform:uppercase;color:#8f89a6;margin-bottom:4px}',
    '.psm-chips{display:flex;gap:4px;flex-wrap:wrap}',
    '.psm-pill{display:inline-flex;align-items:center;gap:5px;font-size:10.5px;padding:2px 7px 2px 5px;',
    'border-radius:7px;background:rgba(255,255,255,.05);border-left:3px solid var(--tc,#8a8798);',
    'color:#d8d3e6;text-transform:capitalize;white-space:nowrap}',
    '.psm-pill b{font-size:10px;font-weight:800;padding:0 4px;border-radius:4px;background:rgba(255,255,255,.1);color:#fff}',
    '.psm-pill.weak b{background:rgba(255,92,138,.9);color:#1a0a10}',
    '.psm-pill.weak4 b{background:#ff3d6e;color:#fff}',
    '.psm-pill.resist b{background:rgba(149,255,119,.85);color:#0b1a08}',
    '.psm-pill.immune b{background:rgba(160,160,180,.8);color:#12111a}',
    '.psm-pill.weak{border-left-color:#ff5c8a}',
    '.psm-pill.resist{border-left-color:#95ff77}',
    '.psm-pill.immune{border-left-color:#9d97b5}',
    '.psm-none{font-size:10.5px;color:#6f6a83}',
    '.psm-moves{margin-top:8px}',
    '.psm-move{display:flex;align-items:center;gap:6px;margin-top:4px;',
    'font-size:11.5px;line-height:1.3}',
    '.psm-move .psm-memoji{font-size:11px;flex:0 0 auto;filter:saturate(1.1)}',
    '.psm-move .psm-mname{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;',
    'white-space:nowrap;color:#ddd8e8}',
    '.psm-move.psm-status .psm-mname{color:#8f89a6;font-style:italic}',
    '.psm-move .psm-mbp{font-size:9.5px;color:#6f6a83;flex:0 0 auto}',
    '.psm-move .psm-mmult{font-size:10px;font-weight:800;padding:1px 5px;border-radius:4px;',
    'background:rgba(255,255,255,.08);color:#cfc9df;flex:0 0 auto}',
    '.psm-move.great .psm-mmult{background:#95ff77;color:#0b1a08}',
    '.psm-move.good .psm-mmult{background:rgba(149,255,119,.6);color:#0b1a08}',
    '.psm-move.bad .psm-mmult{background:rgba(255,92,138,.75);color:#1a0a10}',
    '.psm-move.immune .psm-mmult{background:rgba(160,160,180,.75);color:#12111a}',
    '.psm-move.best .psm-mname{font-weight:800;color:#fff}',
    '.psm-move .psm-star{font-size:9px;color:#f7d02c}',
    '#psm-moves{padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.05);background:rgba(149,255,119,.03)}',
    '#psm-moves.psm-hidden{display:none}',
    '#psm-matchup{padding:10px 12px;background:rgba(255,255,255,.02);font-size:11px}',
    '#psm-matchup .psm-row{display:flex;align-items:flex-start;gap:6px;margin-top:6px}',
    '#psm-matchup .psm-row:first-child{margin-top:0}',
    '#psm-matchup .psm-k{font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;color:#8f89a6;min-width:62px;padding-top:2px}',
    '#psm-team{padding:10px 12px;border-top:1px solid rgba(255,255,255,.06);font-size:11px}',
    '#psm-team.psm-hidden{display:none}',
    '#psm-team .psm-team-title{font-size:9.5px;letter-spacing:.12em;text-transform:uppercase;color:#8f89a6;margin-bottom:6px}',
    '#psm-team .psm-member{display:flex;align-items:center;gap:6px;justify-content:space-between;margin-top:5px}',
    '#psm-team .psm-mname{font-weight:600;text-transform:capitalize;font-size:11.5px;flex:1;min-width:0;',
    'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#psm-team .psm-dots{display:inline-flex;gap:2px;margin-left:4px;font-size:10px}',
    '#psm-team .psm-verdict{font-size:10px;padding:1px 7px;border-radius:999px;white-space:nowrap;font-weight:700}',
    '#psm-team .psm-verdict.good{background:rgba(149,255,119,.16);color:#b3f39b}',
    '#psm-team .psm-verdict.mid{background:rgba(255,255,255,.07);color:#b9b4c9}',
    '#psm-team .psm-verdict.bad{background:rgba(255,92,138,.18);color:#ff9fbc}',
    '#psm-status{padding:7px 12px;font-size:10px;color:#6f6a83;border-top:1px solid rgba(255,255,255,.05);',
    'display:flex;justify-content:space-between;gap:6px}',
    '#psm-badge{position:fixed;z-index:2147483002;pointer-events:none;display:flex;align-items:center;gap:6px;',
    'font:700 11.5px/1.25 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;',
    'padding:6px 9px;border-radius:9px;background:rgba(16,15,21,.97);border:1px solid rgba(255,255,255,.12);',
    'color:#eceaf3;box-shadow:0 10px 26px rgba(0,0,0,.6)}',
    '#psm-badge .psm-bmult{font-size:12px;padding:1px 6px;border-radius:5px;background:rgba(255,255,255,.12)}',
    '#psm-badge.psm-great{border-color:rgba(149,255,119,.65)}',
    '#psm-badge.psm-great .psm-bmult{background:#95ff77;color:#0b1a08}',
    '#psm-badge.psm-good{border-color:rgba(184,232,143,.5)}',
    '#psm-badge.psm-bad{border-color:rgba(255,92,138,.6)}',
    '#psm-badge.psm-bad .psm-bmult{background:#ff5c8a;color:#1a0a10}',
    '#psm-badge.psm-immune{border-color:rgba(160,160,180,.5)}',
    '#psm-badge.psm-immune .psm-bmult{background:#9d97b5;color:#12111a}',
    '#psm-badge.psm-hidden{display:none}'
  ].join('');
  document.head.appendChild(style);
}

function typePill(type) {
  var el = document.createElement('span');
  el.className = 'psm-type';
  el.style.background = PokeTypes.color(type);
  el.textContent = PokeTypes.emoji(type) + ' ' + type;
  return el;
}

function multPill(entry, tone) {
  var el = document.createElement('span');
  el.className = 'psm-pill ' + (tone || '');
  el.style.setProperty('--tc', PokeTypes.color(entry.type));
  var t = document.createElement('span');
  t.textContent = PokeTypes.emoji(entry.type) + ' ' + entry.type;
  var b = document.createElement('b');
  b.textContent = entry.multiplier === 0 ? '0×' : PokeTypes.label(entry.multiplier);
  el.appendChild(t);
  el.appendChild(b);
  return el;
}

function section(label, entries, tone, emptyText) {
  var wrap = document.createElement('div');
  wrap.className = 'psm-sec';
  var lbl = document.createElement('div');
  lbl.className = 'psm-lbl';
  lbl.textContent = label;
  wrap.appendChild(lbl);

  if (!entries.length) {
    var none = document.createElement('span');
    none.className = 'psm-none';
    none.textContent = emptyText || '—';
    wrap.appendChild(none);
    return wrap;
  }

  var chips = document.createElement('div');
  chips.className = 'psm-chips';
  entries.forEach(function (e) {
    var t = tone;
    if (tone === 'weak') t = e.multiplier >= 4 ? 'weak weak4' : 'weak';
    chips.appendChild(multPill(e, t));
  });
  wrap.appendChild(chips);
  return wrap;
}

/* ---- linha de golpe: emoji do tipo, nome, poder e multiplicador ------------- */

function moveTone(entry) {
  if (entry.category === 'status') return '';
  if (entry.multiplier === 0) return 'immune';
  if (entry.multiplier >= 2) return 'great';
  if (entry.multiplier > 1) return 'good';
  if (entry.multiplier < 1) return 'bad';
  return '';
}

function moveRow(entry, opts) {
  var status = entry.category === 'status' || entry.category === 'unknown';
  var row = document.createElement('div');
  row.className = 'psm-move ' + moveTone(entry) + (status ? ' psm-status' : '') + (opts && opts.best ? ' best' : '');

  var em = document.createElement('span');
  em.className = 'psm-memoji';
  em.textContent = entry.type ? PokeTypes.emoji(entry.type) : '❔';
  em.title = entry.type || 'unknown type';

  var name = document.createElement('span');
  name.className = 'psm-mname';
  name.textContent = entry.name;

  var bp = document.createElement('span');
  bp.className = 'psm-mbp';
  bp.textContent = status ? '' : (entry.power ? String(entry.power) : '—');

  var mult = document.createElement('b');
  mult.className = 'psm-mmult';
  mult.textContent = status ? '—' : PokeTypes.label(entry.multiplier);

  row.appendChild(em);
  row.appendChild(name);
  if (opts && opts.best) {
    var star = document.createElement('span');
    star.className = 'psm-star';
    star.textContent = '★';
    star.title = 'your best move on this target';
    row.appendChild(star);
  }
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
 * Bloco de golpes avaliados. O melhor golpe de dano ganha a estrela.
 * @param {string} title
 * @param {Array} entries  saída de PokeMoves.rateAll
 * @param {string} [emptyText]
 */
function movesBlock(title, entries, emptyText) {
  var wrap = document.createElement('div');
  wrap.className = 'psm-sec psm-moves';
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

  var starred = false;
  entries.forEach(function (entry) {
    var best = false;
    if (!starred && entry.category !== 'status' && entry.score > 0) {
      best = true;
      starred = true;
    }
    wrap.appendChild(moveRow(entry, { best: best }));
  });
  return wrap;
}

function buildPanel() {
  styleOnce();
  panel = document.createElement('div');
  panel.id = 'psm-panel';

  var head = document.createElement('div');
  head.id = 'psm-head';
  var title = document.createElement('b');
  title.textContent = '⚡ matchup';
  var close = document.createElement('button');
  close.id = 'psm-close';
  close.type = 'button';
  close.textContent = '×';
  close.title = 'hide panel';
  close.addEventListener('click', function () {
    panel.classList.add('psm-hidden');
    try { chrome.storage.local.set({ panelClosed: true }); } catch (e) { /* noop */ }
  });
  head.appendChild(title);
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
  var who = document.createElement('div');
  who.className = 'psm-who';
  who.textContent = owner === 'trainer' ? '🧑 you' : '🎯 opponent';
  container.appendChild(who);

  if (!poke || !poke.ok) {
    var msg = document.createElement('div');
    msg.className = 'psm-none';
    msg.style.fontSize = '12px';
    msg.textContent = poke && poke.error ? poke.error : 'no data yet';
    container.appendChild(msg);
    return;
  }

  var top = document.createElement('div');
  top.className = 'psm-top';
  if (poke.sprite) {
    var img = document.createElement('img');
    img.src = poke.sprite;
    img.alt = poke.name;
    top.appendChild(img);
  }
  var info = document.createElement('div');
  var name = document.createElement('div');
  name.className = 'psm-name';
  name.textContent = poke.name;
  var types = document.createElement('div');
  types.className = 'psm-types';
  (poke.types || []).forEach(function (t) { types.appendChild(typePill(t)); });
  info.appendChild(name);
  info.appendChild(types);
  top.appendChild(info);
  container.appendChild(top);

  var profile = PokeTypes.defenseProfile(poke.types);
  container.appendChild(section('💔 weak to', profile.weak, 'weak', 'none 🎉'));
  container.appendChild(section('🛡️ resists', profile.resist, 'resist', 'nothing'));
  if (profile.immune.length) {
    container.appendChild(section('🚫 immune', profile.immune, 'immune'));
  }

  // golpes que o oponente já mostrou: o que eles fariam em você agora
  var me = data.trainer;
  if (owner === 'opponent' && foeMoves.length && me && me.ok) {
    var rated = PokeMoves.rateAll(foeMoves, me.types, poke.types, PokeTypes);
    container.appendChild(movesBlock('🎬 revealed moves vs you', rated));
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
  title.textContent = '🔄 your team vs ' + foe.name;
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
      v.textContent = '⚔️ ' + PokeTypes.label(d.out) + ' · 💥 ' + PokeTypes.label(d.inc);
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

  var def = PokeTypes.offenseProfile(foe.types, me.types);

  function row(icon, label, entries) {
    var r = document.createElement('div');
    r.className = 'psm-row';
    var k = document.createElement('span');
    k.className = 'psm-k';
    k.textContent = icon + ' ' + label;
    var chips = document.createElement('div');
    chips.className = 'psm-chips';
    entries.forEach(function (e) {
      chips.appendChild(multPill(e, e.multiplier > 1 ? 'weak' : e.multiplier < 1 ? 'resist' : ''));
    });
    r.appendChild(k);
    r.appendChild(chips);
    return r;
  }

  // com os golpes na mão (bloco acima) o "por tipo" vira redundante: só cai nele sem moves
  if (!myMoves.length) {
    matchupEl.appendChild(row('⚔️', 'by type', PokeTypes.offenseProfile(me.types, foe.types)));
  }

  matchupEl.appendChild(row('💥', 'taking', def));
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
  movesEl.appendChild(movesBlock('🎯 your moves vs ' + foe.name, rated));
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
      ? '🔄 refreshes every 3s · ' + new Date().toLocaleTimeString()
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

  var el = target.closest('[data-move], .movemenu button, .movebutton');
  if (!el) { hideBadge(); return; }

  var tip = el.getAttribute('data-tooltip') || el.getAttribute('aria-label') || '';
  var type = moveType(tip) || moveType(el.textContent || '');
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
  var tx = document.createElement('span');
  tx.textContent = icon + ' ' + String(v.text).replace(/^[^—]*—\s*/, '');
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
