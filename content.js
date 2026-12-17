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
var speedEl = null;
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

// golpes guardados por Pokémon seu já visto na frente — o painel de troca usa
var movesetCache = {};
// quando a PokeAPI falha, tenta de novo depois (senão o painel fica vazio a batalha toda)
var RETRY_MS = 8000;
var MAX_ATTEMPTS = 4;
// troca de Pokémon no log dispara leitura na hora (o poll de 3s é só rede de segurança)
var logObserver = null;
var observedLog = null;
var pendingTick = null;
var switchOpen = {};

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

  // o <strong> tem o nome da espécie mesmo com apelido e mesmo sem tooltip
  var strong = el.querySelector('strong');
  if (strong && strong.childNodes.length) {
    var rawName = String(strong.childNodes[0].nodeValue || '').trim();
    var byName = rawName ? PokeNames.toSlug(rawName) : null;
    if (byName && byName.length > 2) return byName;
  }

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

/**
 * Espécie pelo sprite do statbar (`/gen9/coalossal.png`) — funciona com apelido,
 * onde o nome do log é o apelido e a PokeAPI devolve 404.
 */
function statbarSpriteSlug(which) {
  var sel = which === 'left'
    ? '.statbar.lstatbar, .statbar.leftstatbar'
    : '.statbar.rstatbar, .statbar.rightstatbar';
  var el = document.querySelector(sel);
  var img = el && el.querySelector ? el.querySelector('img[src*="/gen"]') : null;
  if (!img) return null;
  var m = String(img.getAttribute('src') || '').match(/\/([a-z0-9-]+)\.(?:png|gif)/i);
  return m ? PokeNames.toSlug(m[1]) : null;
}

/**
 * Sprite que o próprio Showdown já está mostrando no statbar daquele lado.
 * A extensão não baixa nem distribui arte: reaproveita a imagem que já está na página.
 */
function statbarSpriteSrc(which) {
  var sel = which === 'left'
    ? '.statbar.lstatbar, .statbar.leftstatbar'
    : '.statbar.rstatbar, .statbar.rightstatbar';
  var el = document.querySelector(sel);
  var img = el && el.querySelector ? el.querySelector('img[src*="/gen"]') : null;
  return img ? img.src : null;
}

/** Só usa o sprite do statbar se ele for do mesmo Pokémon do card (o statbar pode estar atrasado na troca). */
function pageSpriteFor(owner, poke) {
  var which = owner === 'trainer' ? 'left' : 'right';
  var spriteSlug = statbarSpriteSlug(which);
  if (!spriteSlug || !poke) return null;
  var norm = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
  var a = norm(spriteSlug);
  var names = [poke.slug, poke.name];
  for (var i = 0; i < names.length; i += 1) {
    var b = norm(names[i]);
    if (b && (a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0)) return statbarSpriteSrc(which);
  }
  return null;
}

function collect() {
  var text = battleText();
  var near = trainerName('near');
  var far = trainerName('far');

  // 1) texto do log: "Go! X!" (você) e "<jogador> sent out X!" (oponente).
  //    Vem primeiro porque é o que muda na hora da troca; o statbar pode estar
  //    atrasado mostrando o Pokémon que acabou de sair.
  var trainer = PokeNames.extractPokemon(text, 'trainer');
  var opponent = sentOutOf(text, far) || PokeNames.extractPokemon(text, 'opponent');

  // 2) statbar: nome no <strong> (o tooltip só existe depois de interação)
  if (!trainer) trainer = statbarPokemon('left');
  if (!opponent) opponent = statbarPokemon('right');

  // 3) sprite do statbar como alternativa (apelidos)
  var trainerAlt = statbarSpriteSlug('left');
  var opponentAlt = statbarSpriteSlug('right');

  return { trainer: trainer, opponent: opponent, trainerAlt: trainerAlt, opponentAlt: opponentAlt };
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
    '#psm-panel{position:fixed;top:60px;right:12px;width:620px;max-width:calc(100vw - 24px);z-index:2147483001;',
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
    '.psm-card+.psm-card{border-top:1px solid rgba(255,255,255,.09)}',
    '.psm-top{display:flex;align-items:center;gap:10px}',
    '.psm-top+.psm-sec{margin-top:15px}',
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
    '.psm-speed{font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:5px;line-height:1.5;',
    'background:rgba(255,255,255,.07);color:#cfcbe0;font-variant-numeric:tabular-nums}',
    '.psm-speedline{display:flex;align-items:center;gap:7px;padding:7px 9px;border-radius:10px;',
    'background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.05);margin-top:0}',
    '#psm-speed{padding:9px 12px;border-bottom:1px solid rgba(255,255,255,.07)}',
    '#psm-speed.psm-hidden{display:none}',
    '#psm-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start}',
    '.psm-col{min-width:0}',
    '.psm-col+.psm-col{border-left:1px solid rgba(255,255,255,.07)}',
    '.psm-col--me .psm-who{color:#95ff77}',
    '.psm-col--foe .psm-who{color:#ff5c8a}',
    '#psm-matchup.psm-hidden{display:none}',
    '.psm-speedline .psm-slabel{font-size:8.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;',
    'color:#7d7795;flex:0 0 auto}',
    '.psm-speedline .psm-svals{display:flex;align-items:center;gap:6px;margin-left:auto;',
    'font-variant-numeric:tabular-nums;font-size:10.5px;font-weight:800;color:#e7e4f1}',
    '.psm-speedline .psm-sarrow{color:#5f5a75;font-weight:700}',
    '.psm-speedline .psm-verdict{font-size:9px;font-weight:800;padding:2px 6px;border-radius:6px;flex:0 0 auto}',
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
    '#psm-moves{padding:13px 13px 17px;border-top:1px solid rgba(255,255,255,.055);',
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
    'color:#7d7795;margin-bottom:7px;display:flex;align-items:center;gap:6px}',
    '#psm-team .psm-team-title:before{content:"";width:10px;height:2px;border-radius:2px;background:#4a4560}',
    '#psm-team .psm-team-title .psm-n{margin-left:auto;font-size:8.5px;letter-spacing:0;color:#5f5a75;font-weight:700}',
    '.psm-sw{display:flex;flex-direction:column;gap:6px}',
    '.psm-swrow{display:block;width:100%;text-align:left;cursor:pointer;font:inherit;color:inherit;',
    'padding:7px 8px;border-radius:10px;background:rgba(255,255,255,.035);',
    'border:1px solid rgba(255,255,255,.05);transition:background .15s,border-color .15s}',
    '.psm-swrow:hover{background:rgba(255,255,255,.06)}',
    '.psm-swrow.open{background:rgba(149,255,119,.055);border-color:rgba(149,255,119,.22)}',
    '.psm-swrow.best{box-shadow:inset 3px 0 0 #95ff77}',
    '.psm-swhead{display:flex;align-items:center;gap:7px;min-width:0}',
    '.psm-swhead .psm-swdots{font-size:10px;line-height:1;flex:0 0 auto;letter-spacing:-1px}',
    '.psm-swhead .psm-swname{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
    'font-size:11.5px;font-weight:700;color:#e7e4f1;text-transform:capitalize}',
    '.psm-swhead .psm-verdict{font-size:9px;font-weight:800;padding:2px 6px;border-radius:6px;',
    'white-space:nowrap;font-variant-numeric:tabular-nums;flex:0 0 auto}',
    '.psm-verdict.good{background:rgba(149,255,119,.16);color:#b6f5a0}',
    '.psm-verdict.mid{background:rgba(255,255,255,.06);color:#a9a4bd}',
    '.psm-verdict.bad{background:rgba(255,92,138,.18);color:#ffa8c2}',
    '.psm-swbody{display:none;margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,.06)}',
    '.psm-swrow.open .psm-swbody{display:block}',
    '.psm-swtypes{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:7px}',
    '.psm-swrow .psm-move{margin-top:4px;padding:5px 7px 5px 9px;background:rgba(255,255,255,.03)}',
    '.psm-swrow .psm-none{font-size:10px;line-height:1.45;display:block}',
    '#psm-team .psm-member{display:flex;align-items:center;gap:7px;padding:5px 0}',
    '#psm-team .psm-member+.psm-member{border-top:1px solid rgba(255,255,255,.04)}',
    '#psm-team .psm-mname{font-weight:600;font-size:11px;flex:1;min-width:0;overflow:hidden;',
    'text-overflow:ellipsis;white-space:nowrap;text-transform:capitalize;color:#dcd9e8}',
    '#psm-team .psm-dots{display:inline-flex;gap:2px;margin-left:4px;font-size:9.5px}',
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
    '#psm-badge.psm-hidden{display:none}',
    '@media (max-width:680px){#psm-cols{grid-template-columns:1fr}',
    '.psm-col+.psm-col{border-left:0;border-top:1px solid rgba(255,255,255,.09)}}'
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

  speedEl = document.createElement('div');
  speedEl.id = 'psm-speed';
  speedEl.className = 'psm-hidden';

  matchupEl = document.createElement('div');
  matchupEl.id = 'psm-matchup';
  statusEl = document.createElement('div');
  statusEl.id = 'psm-status';
  statusEl.textContent = 'waiting for the battle…';

  // duas colunas: você à esquerda (card, seus golpes, trocas), oponente à direita
  var cols = document.createElement('div');
  cols.id = 'psm-cols';

  var meCol = document.createElement('div');
  meCol.className = 'psm-col psm-col--me';
  meCol.appendChild(trainerBody);
  meCol.appendChild(movesEl);
  meCol.appendChild(teamEl);

  var foeCol = document.createElement('div');
  foeCol.className = 'psm-col psm-col--foe';
  foeCol.appendChild(opponentBody);

  cols.appendChild(meCol);
  cols.appendChild(foeCol);

  panel.appendChild(head);
  panel.appendChild(speedEl);
  panel.appendChild(cols);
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
  var spriteSrc = pageSpriteFor(owner, poke);
  if (spriteSrc) {
    var img = document.createElement('img');
    img.src = spriteSrc;
    img.alt = poke.name;
    tile.appendChild(img);
  } else {
    // sem sprite na página: fica o emoji do tipo, não um buraco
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
  if (poke.speed) {
    var sp = document.createElement('span');
    sp.className = 'psm-speed';
    sp.textContent = '⚡ ' + poke.speed;
    sp.title = 'base Speed ' + poke.speed + ' — before items, nature and boosts';
    types.appendChild(sp);
  }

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
    .filter(function (btn) { return btn.offsetParent !== null || btn.getClientRects().length > 0; })
    // desmaiado / indisponível não é opção de troca
    .filter(function (btn) { return btn.getAttribute('aria-disabled') !== 'true'; });
}

/**
 * Nome do Pokémon no botão de troca.
 *
 * O cliente (panel-battle.tsx → renderPokemonButton) usa `data-tooltip` como
 * COMANDO (`switchpokemon|0`), não como texto: o nome é o próprio texto do
 * botão (a barra de HP e o status são spans vazios). Ler o tooltip aqui dá
 * "switchpokemon" para todos os botões — era o bug que deixava a lista inútil.
 * @param {Element} btn
 * @returns {string|null} slug
 */
function nameFromButton(btn) {
  var label = (btn.textContent || '').replace(/\s+/g, ' ').trim();
  if (label && !/^\(empty slot\)$/i.test(label)) {
    label = label.replace(/\s*\d+%$/, '').trim();
    var byLabel = PokeNames.toSlug(label);
    if (byLabel && byLabel.length > 2) return byLabel;
  }

  // formato antigo do tooltip: "switch|p1: Nick|Species, L82, M|100/100"
  var tip = btn.getAttribute('data-tooltip') || btn.getAttribute('aria-label') || '';
  if (!/^(switch|switchpokemon|teampokemon)\|/i.test(tip)) return null;

  var parts = tip.replace(/<[^>]+>/g, '|').split('|');
  for (var i = 1; i < parts.length; i += 1) {
    var token = parts[i].replace(/^p\d[a-z]?:\s*/i, '').trim();
    if (!token) continue;
    if (/^[\d\s\/%()]+$/.test(token)) continue;
    if (/^(lv\.?|level)\b/i.test(token)) continue;
    if (/\s\/\s/.test(token)) continue; // linha de tipos
    if (PokeTypes.TYPES.indexOf(token.toLowerCase()) !== -1) continue;
    var slug = PokeNames.toSlug(token);
    if (slug && slug.length > 2) return slug;
  }
  return null;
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
  title.textContent = 'switch vs ' + foe.name;
  var legend = document.createElement('span');
  legend.className = 'psm-n';
  legend.textContent = '→ deal ← take';
  legend.title = 'first number: how hard this Pokémon hits the target · second: how hard it gets hit back (by type)';
  title.appendChild(legend);
  teamEl.appendChild(title);

  var list = document.createElement('div');
  list.className = 'psm-sw';
  teamEl.appendChild(list);

  var seen = {};
  var scored = [];

  buttons.forEach(function (btn) {
    var slug = nameFromButton(btn);
    if (!slug || seen[slug]) return;
    seen[slug] = true;
    // você não troca pelo que já está na frente
    if (data.trainer && data.trainer.ok && data.trainer.slug === slug) return;

    var poke = teamCache[slug];

    var row = document.createElement('button');
    row.type = 'button';
    row.className = 'psm-swrow' + (switchOpen[slug] ? ' open' : '');
    row.addEventListener('click', function () {
      switchOpen[slug] = !switchOpen[slug];
      row.classList.toggle('open', !!switchOpen[slug]);
    });

    var head = document.createElement('div');
    head.className = 'psm-swhead';

    var dots = document.createElement('span');
    dots.className = 'psm-swdots';
    dots.textContent = poke && poke.ok && poke.types && poke.types.length
      ? poke.types.map(function (t) { return PokeTypes.emoji(t); }).join('')
      : '❔';
    head.appendChild(dots);

    var nm = document.createElement('span');
    nm.className = 'psm-swname';
    nm.textContent = slug.replace(/-/g, ' ');
    head.appendChild(nm);

    if (poke && poke.ok) {
      if (poke.speed) {
        var edge = PokeTypes.speedEdge(poke.speed, foe.speed);
        var sp = document.createElement('span');
        sp.className = 'psm-speed';
        sp.textContent = '⚡' + poke.speed;
        sp.style.color = edge.faster === 'mine' ? '#b6f5a0' : edge.faster === 'theirs' ? '#ffa8c2' : '#cfcbe0';
        sp.title = edge.faster === 'mine'
          ? 'faster than ' + foe.name + ' by ' + edge.delta + ' base Speed'
          : edge.faster === 'theirs'
            ? 'slower than ' + foe.name + ' by ' + edge.delta + ' base Speed'
            : 'same base Speed as ' + foe.name;
        head.appendChild(sp);
      }

      var d = PokeTypes.duel(poke.types, foe.types);
      var v = document.createElement('span');
      var tone = d.out > d.inc ? 'good' : d.out === d.inc ? 'mid' : 'bad';
      v.className = 'psm-verdict ' + tone;
      v.textContent = '→ ' + PokeTypes.label(d.out) + ' · ← ' + PokeTypes.label(d.inc);
      v.title = 'deal ' + PokeTypes.label(d.out) + ' · take ' + PokeTypes.label(d.inc) + ' (by type)';
      head.appendChild(v);
      scored.push({ row: row, score: d.out - d.inc, out: d.out });
    } else if (poke && poke.ok === false) {
      var bad = document.createElement('span');
      bad.className = 'psm-verdict mid';
      bad.textContent = '?';
      bad.title = 'could not load this Pokémon';
      head.appendChild(bad);
    } else {
      var wait = document.createElement('span');
      wait.className = 'psm-verdict mid';
      wait.textContent = '…';
      head.appendChild(wait);
      requestTeamPoke(slug);
    }

    row.appendChild(head);

    var body = document.createElement('div');
    body.className = 'psm-swbody';

    if (poke && poke.ok) {
      var typeRow = document.createElement('div');
      typeRow.className = 'psm-swtypes';
      (poke.types || []).forEach(function (t) { typeRow.appendChild(typePill(t)); });
      body.appendChild(typeRow);

      var moves = movesetCache[poke.slug] || movesetCache[slug];
      if (moves && moves.length) {
        var rated = PokeMoves.rateAll(moves, foe.types, poke.types, PokeTypes);
        var max = 0;
        rated.forEach(function (m) { if (m.category !== 'status' && m.score > max) max = m.score; });
        rated.forEach(function (m) { body.appendChild(moveRow(m, { max: max })); });
      } else {
        var none = document.createElement('div');
        none.className = 'psm-none';
        none.textContent = 'moves unknown — it has not been on the field yet in this battle.';
        body.appendChild(none);
      }
    } else {
      var loading = document.createElement('div');
      loading.className = 'psm-none';
      loading.textContent = poke && poke.ok === false ? 'could not load this Pokémon.' : 'loading…';
      body.appendChild(loading);
    }

    row.appendChild(body);
    list.appendChild(row);
  });

  if (!list.childNodes.length) teamEl.classList.add('psm-hidden');

  // marca a melhor opção de troca pelos tipos (só quando alguma é realmente boa)
  if (scored.length > 1) {
    var top = scored[0];
    scored.forEach(function (s) {
      if (s.score > top.score || (s.score === top.score && s.out > top.out)) top = s;
    });
    if (top.score > 0) {
      top.row.classList.add('best');
      top.row.title = 'best type matchup on your bench right now';
    }
  }
}

function requestTeamPoke(slug) {
  if (teamCache[slug]) return;
  teamCache[slug] = { pending: true };
  chrome.runtime.sendMessage({ action: 'fetchPokemon', pokemonName: slug, pokemonOwner: 'team' }, function (response) {
    if (chrome.runtime.lastError || !response) return;
    teamCache[slug] = response.ok
      ? {
        ok: true,
        slug: response.data.slug,
        types: response.data.types,
        name: response.data.name,
        speed: response.data.speed || 0
      }
      : { ok: false };
    // fora do render atual: senão o loop que chamou é atropelado
    setTimeout(renderTeam, 30);
  });
}

/** Linha "quem é mais rápido", com a diferença de Speed base. */
function speedBlock(me, foe) {
  var wrap = document.createElement('div');
  wrap.className = 'psm-speedline';

  var lbl = document.createElement('span');
  lbl.className = 'psm-slabel';
  lbl.textContent = 'speed';
  wrap.appendChild(lbl);

  var edge = PokeTypes.speedEdge(me.speed, foe.speed);
  var vals = document.createElement('span');
  vals.className = 'psm-svals';
  vals.textContent = 'you ' + (me.speed || '?') + ' · foe ' + (foe.speed || '?');
  wrap.appendChild(vals);

  var v = document.createElement('span');
  v.className = 'psm-verdict ' + (edge.faster === 'mine' ? 'good' : edge.faster === 'theirs' ? 'bad' : 'mid');
  if (edge.faster === 'mine') v.textContent = 'you +' + edge.delta;
  else if (edge.faster === 'theirs') v.textContent = 'foe +' + edge.delta;
  else if (edge.faster === 'tie') v.textContent = 'even';
  else v.textContent = '?';
  v.title = edge.faster === 'unknown'
    ? 'base Speed not loaded yet'
    : 'base Speed: you ' + me.speed + ' vs ' + foe.speed + ' — difference of ' + edge.delta +
      ' (before items, nature, boosts)';
  wrap.appendChild(v);
  return wrap;
}

/** Faixa do topo: quem é mais rápido (Speed base dos dois, com a diferença). */
function renderSpeed() {
  if (!speedEl) return;
  speedEl.textContent = '';
  var me = data.trainer;
  var foe = data.opponent;
  if (!me || !me.ok || !foe || !foe.ok) {
    speedEl.classList.add('psm-hidden');
    return;
  }
  speedEl.classList.remove('psm-hidden');
  speedEl.appendChild(speedBlock(me, foe));
}

function renderMatchup() {
  var me = data.trainer;
  var foe = data.opponent;
  matchupEl.textContent = '';
  if (!me || !me.ok || !foe || !foe.ok) {
    matchupEl.classList.add('psm-hidden');
    return;
  }

  // com os golpes na mão (bloco acima) o "por tipo" vira redundante: só cai nele sem moves
  if (!myMoves.length) {
    matchupEl.appendChild(section('by type', PokeTypes.offenseProfile(me.types, foe.types)));
  }

  matchupEl.appendChild(section('taking', PokeTypes.offenseProfile(foe.types, me.types)));
  matchupEl.classList.toggle('psm-hidden', !matchupEl.childNodes.length);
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
  renderSpeed();
  renderCard(trainerBody, 'trainer', data.trainer);
  renderMoves();
  renderCard(opponentBody, 'opponent', data.opponent);
  renderMatchup();
  renderTeam();
}

/* ------------------------------------------------------------------ fetch */

/* Resumo pequeno pro popup (chrome.storage) — sprite fica de fora pra não inflar. */
function slimForStorage(entry) {
  if (!entry) return null;
  if (!entry.ok) return { ok: false, slug: entry.slug || null, error: entry.error || null };
  return { ok: true, slug: entry.slug, name: entry.name, types: entry.types, approximate: !!entry.approximate };
}

function persist() {
  try {
    chrome.storage.local.set({
      trainer: slimForStorage(data.trainer),
      opponent: slimForStorage(data.opponent)
    });
  } catch (e) { /* noop */ }
}

/**
 * Pede um Pokémon pro service worker.
 * `force` ignora cache/erro anterior (botão de atualizar, troca de Pokémon).
 */
function request(owner, slug, alt, force) {
  if (!slug) {
    data[owner] = null;
    persist();
    return;
  }

  var cur = data[owner];
  var same = cur && cur.slug === slug;
  if (!force) {
    if (same && cur.ok) return;                       // já temos
    if (same && cur.pending) return;                  // request em voo
    if (same && cur.retryAt && Date.now() < cur.retryAt) return; // esperando o retry
  }

  var attempts = same && cur.attempts ? cur.attempts : 0;
  data[owner] = { pending: true, slug: slug, attempts: attempts + 1 };

  chrome.runtime.sendMessage({
    action: 'fetchPokemon',
    pokemonName: slug,
    alternates: alt && alt !== slug ? [alt] : [],
    pokemonOwner: owner
  }, function (response) {
    if (chrome.runtime.lastError || !response) {
      // extensão recarregada: o contexto morreu, só F5 resolve
      data[owner] = {
        ok: false, slug: slug, error: 'extension was reloaded — refresh the page (F5)',
        attempts: attempts + 1, retryAt: Date.now() + RETRY_MS
      };
      persist();
      render();
      return;
    }
    if (response.ok) {
      data[owner] = {
        ok: true,
        slug: response.data.slug,
        name: response.data.name,
        types: response.data.types,
        speed: response.data.speed || 0,
        approximate: !!response.data.approximate
      };
    } else {
      data[owner] = {
        ok: false, slug: slug, error: response.error,
        attempts: attempts + 1,
        retryAt: Date.now() + RETRY_MS
      };
    }
    persist();
    render();
  });
}

/** Re-tenta quem falhou (erro de rede/API não pode condenar a batalha inteira). */
function retryFailed(found) {
  ['trainer', 'opponent'].forEach(function (owner) {
    var cur = data[owner];
    if (!cur || cur.ok !== false || cur.pending) return;
    if ((cur.attempts || 0) >= MAX_ATTEMPTS) return;
    if (Date.now() < (cur.retryAt || 0)) return;
    var slug = found[owner] || cur.slug;
    var alt = owner === 'trainer' ? found.trainerAlt : found.opponentAlt;
    request(owner, slug, alt, true);
  });
}

function tick(force) {
  if (!inBattle()) {
    if (panel) panel.classList.add('psm-hidden');
    return;
  }

  var found = collect();
  var key = (found.trainer || '') + '|' + (found.opponent || '');
  var changed = key !== lastKey || !!force;
  if (changed) {
    lastKey = key;
    // não zera o lado que não foi encontrado neste tick: zerar faz o card
    // piscar "no data yet" no meio de uma troca. Some só quando sai da batalha.
    if (found.trainer) request('trainer', found.trainer, found.trainerAlt, !!force);
    if (found.opponent) request('opponent', found.opponent, found.opponentAlt, !!force);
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
    // guarda o moveset de cada Pokémon seu que já esteve na frente (painel de troca)
    if (found.trainer && myMoves.length) movesetCache[found.trainer] = myMoves.slice();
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

  // PokeAPI falhou uma vez? tenta de novo — senão o painel fica vazio a batalha toda
  retryFailed(found);

  if (changed) render();
  renderTeam();
  if (statusEl) {
    statusEl.textContent = found.trainer || found.opponent
      ? 'live · auto-refresh · ' + new Date().toLocaleTimeString()
      : 'no Pokémon found in the log yet';
  }
}

/** O log muda a cada turno: lê na hora em vez de esperar o poll de 3s. */
function watchBattle() {
  var log = battleLogEl();
  if (!log || log === observedLog) return;
  observedLog = log;
  if (logObserver) logObserver.disconnect();
  logObserver = new MutationObserver(function () {
    if (pendingTick) return;
    pendingTick = setTimeout(function () {
      pendingTick = null;
      tick();
    }, 120);
  });
  logObserver.observe(log, { childList: true, subtree: true, characterData: true });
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
  // 12px de folga: em cima por padrão (o menu fica no rodapé), embaixo se não couber
  var h = badge.offsetHeight || 30;
  var GAP = 12;
  var top = rect.top - h - GAP;
  if (top < 8) top = rect.bottom + GAP;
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

/** O menu de troca aparece sem o log mudar: observa o DOM da batalha e compara. */
var uiObserver = null;
var uiTimer = null;
var lastSwitchSig = '';

function switchSignature() {
  return switchMenuButtons().map(function (btn) { return nameFromButton(btn) || ''; }).join(',');
}

function scheduleUiCheck() {
  if (uiTimer) return;
  uiTimer = setTimeout(function () {
    uiTimer = null;
    var sig = switchSignature();
    if (sig !== lastSwitchSig) {
      lastSwitchSig = sig;
      renderTeam();
    }
  }, 400);
}

function watchUi() {
  if (uiObserver) return;
  var box = document.querySelector('.battle, .innerbattle') || document.body;
  uiObserver = new MutationObserver(scheduleUiCheck);
  uiObserver.observe(box, { childList: true, subtree: true });
}

/* ------------------------------------------------------------------ ciclo */

function boot() {
  buildPanel();
  watchBattle();
  watchUi();
  tick();
  if (timer) clearInterval(timer);
  timer = setInterval(function () {
    watchBattle();
    watchUi();
    tick();
  }, POLL_MS);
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
    // o "atualizar" do popup também reabre o painel e re-busca o que falhou
    if (panel) panel.classList.remove('psm-hidden');
    ['trainer', 'opponent'].forEach(function (owner) {
      if (data[owner]) data[owner].retryAt = 0;
    });
    tick(true);
    sendResponse({ ok: true, found: collect() });
  }
  return false;
});
