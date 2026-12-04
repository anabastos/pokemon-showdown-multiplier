/* Content script: painel fixo na direita com o matchup, atualizando a cada 3s,
   e uma janelinha no golpe que você está mirando. */
'use strict';

var POLL_MS = 3000;
var MAX_TEXT = 200000;

var panel = null;
var statusEl = null;
var trainerBody = null;
var opponentBody = null;
var matchupEl = null;
var teamEl = null;
var teamCache = {};
var badge = null;
var timer = null;
var data = { trainer: null, opponent: null };
var lastKey = '';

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

/* A barra de status do lado mostra o ativo de verdade — melhor fonte quando existe. */
function statbarPokemon(side) {
  var el = document.querySelector('.trainer.trainer-' + side + ' .statbar');
  if (!el || !el.getAttribute) return null;
  var tip = el.getAttribute('data-tooltip') || '';
  if (!tip) return null;

  var parts = tip.replace(/<[^>]+>/g, '|').split('|');
  for (var i = 0; i < parts.length; i += 1) {
    var token = parts[i].trim();
    if (!token) continue;
    if (/^(lv\.?|level|nível)\s*\d+/i.test(token)) continue;
    if (/^[\d\s\/%()]+$/.test(token)) continue;
    var slug = PokeNames.toSlug(token);
    if (slug) return slug;
  }
  return null;
}

function collect() {
  var text = battleText();
  var trainer = statbarPokemon(1) || PokeNames.extractPokemon(text, 'trainer');
  var opponent = statbarPokemon(2) || PokeNames.extractPokemon(text, 'opponent');
  return { trainer: trainer, opponent: opponent };
}

/* ------------------------------------------------------------------ painel */

function styleOnce() {
  if (document.getElementById('psm-style')) return;
  var style = document.createElement('style');
  style.id = 'psm-style';
  style.textContent = [
    '#psm-panel{position:fixed;top:72px;right:10px;width:236px;z-index:2147483001;',
    'font:12px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#e8e8ee;',
    'background:rgba(18,17,24,.94);border:1px solid #35333f;border-radius:12px;',
    'box-shadow:0 10px 30px rgba(0,0,0,.45);overflow:hidden}',
    '#psm-panel.psm-hidden{display:none}',
    '#psm-head{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid #2b2933}',
    '#psm-head b{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#9d97b5;flex:1}',
    '#psm-close{background:none;border:0;color:#7d7791;font-size:15px;cursor:pointer;line-height:1;padding:2px 4px}',
    '#psm-close:hover{color:#fff}',
    '.psm-card{padding:9px 10px;border-bottom:1px solid #24222c}',
    '.psm-who{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#7d7791;margin-bottom:4px}',
    '.psm-top{display:flex;align-items:center;gap:8px;margin-bottom:6px}',
    '.psm-top img{width:40px;height:40px;image-rendering:pixelated}',
    '.psm-name{font-weight:600;font-size:13px;text-transform:capitalize}',
    '.psm-types{display:flex;gap:4px;flex-wrap:wrap;margin-top:2px}',
    '.psm-type{font-size:10px;padding:1px 6px;border-radius:999px;background:#2e2b3a;color:#cfc9df;text-transform:capitalize}',
    '.psm-line{display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin-top:5px}',
    '.psm-lbl{font-size:10px;color:#7d7791;min-width:56px}',
    '.psm-chip{font-size:10px;padding:1px 5px;border-radius:5px;background:#2b2933;color:#cdc7db;text-transform:capitalize}',
    '.psm-chip.weak2{background:rgba(255,92,138,.18);color:#ff93b4}',
    '.psm-chip.weak4{background:rgba(255,92,138,.35);color:#ffd0de;font-weight:700}',
    '.psm-chip.resist{background:rgba(149,255,119,.12);color:#a8e88f}',
    '.psm-chip.immune{background:rgba(140,140,160,.18);color:#b9b4c9}',
    '#psm-team{padding:8px 10px;border-top:1px solid #24222c;font-size:11px}',
    '#psm-team.psm-hidden{display:none}',
    '#psm-team .psm-team-title{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#7d7791;margin-bottom:5px}',
    '#psm-team .psm-member{display:flex;align-items:center;gap:6px;justify-content:space-between;margin-top:4px}',
    '#psm-team .psm-member b{font-weight:600;text-transform:capitalize;font-size:11.5px}',
    '#psm-team .psm-mtypes{color:#8f89a6;font-size:10px;margin-left:2px}',
    '#psm-team .psm-verdict{font-size:10px;padding:1px 6px;border-radius:999px;white-space:nowrap}',
    '#psm-team .psm-verdict.good{background:rgba(149,255,119,.15);color:#a8e88f}',
    '#psm-team .psm-verdict.mid{background:#2b2933;color:#b9b4c9}',
    '#psm-team .psm-verdict.bad{background:rgba(255,92,138,.18);color:#ff93b4}',
    '#psm-matchup{padding:9px 10px;background:rgba(255,255,255,.02);font-size:11.5px}',
    '#psm-matchup .psm-good{color:#a8e88f}',
    '#psm-matchup .psm-bad{color:#ff93b4}',
    '#psm-status{padding:6px 10px;font-size:10.5px;color:#7d7791;border-top:1px solid #24222c}',
    '#psm-badge{position:fixed;z-index:2147483002;pointer-events:none;',
    'font:600 11.5px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;',
    'padding:5px 8px;border-radius:7px;background:rgba(18,17,24,.96);border:1px solid #35333f;',
    'color:#e8e8ee;box-shadow:0 6px 18px rgba(0,0,0,.5);max-width:200px}',
    '#psm-badge.psm-great{border-color:#95ff77;color:#c7ffb4}',
    '#psm-badge.psm-good{border-color:#b8e88f;color:#d4f5c2}',
    '#psm-badge.psm-bad{border-color:#ff5c8a;color:#ffb3c8}',
    '#psm-badge.psm-immune{border-color:#7d7791;color:#b9b4c9}',
    '#psm-badge.psm-hidden{display:none}'
  ].join('');
  document.head.appendChild(style);
}

function chip(text, cls) {
  var el = document.createElement('span');
  el.className = 'psm-chip ' + (cls || '');
  el.textContent = text;
  return el;
}

function line(label, chips, emptyText) {
  var wrap = document.createElement('div');
  wrap.className = 'psm-line';
  var lbl = document.createElement('span');
  lbl.className = 'psm-lbl';
  lbl.textContent = label;
  wrap.appendChild(lbl);
  if (!chips.length) {
    var none = document.createElement('span');
    none.className = 'psm-chip';
    none.textContent = emptyText || '—';
    wrap.appendChild(none);
    return wrap;
  }
  chips.forEach(function (c) { wrap.appendChild(c); });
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
  close.title = 'esconder o painel';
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

  matchupEl = document.createElement('div');
  matchupEl.id = 'psm-matchup';
  statusEl = document.createElement('div');
  statusEl.id = 'psm-status';
  statusEl.textContent = 'esperando a batalha…';

  panel.appendChild(head);
  panel.appendChild(trainerBody);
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
  who.textContent = owner === 'trainer' ? '🧑 você' : '🎯 oponente';
  container.appendChild(who);

  if (!poke || !poke.ok) {
    var msg = document.createElement('div');
    msg.className = 'psm-name';
    msg.style.fontSize = '12px';
    msg.style.color = '#7d7791';
    msg.textContent = poke && poke.error ? poke.error : 'sem dados ainda';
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
  (poke.types || []).forEach(function (t) {
    var chipEl = document.createElement('span');
    chipEl.className = 'psm-type';
    chipEl.textContent = PokeTypes.emoji(t) + ' ' + t;
    types.appendChild(chipEl);
  });
  info.appendChild(name);
  info.appendChild(types);
  top.appendChild(info);
  container.appendChild(top);

  var profile = PokeTypes.defenseProfile(poke.types);

  container.appendChild(line('💔 fraquezas', profile.weak.map(function (w) {
    return chip(PokeTypes.label(w.multiplier) + ' ' + PokeTypes.emoji(w.type) + ' ' + w.type, w.multiplier >= 4 ? 'weak4' : 'weak2');
  }), 'nenhuma'));

  container.appendChild(line('🛡️ resiste', profile.resist.map(function (r) {
    return chip(PokeTypes.label(r.multiplier) + ' ' + PokeTypes.emoji(r.type) + ' ' + r.type, 'resist');
  }), 'nada'));

  if (profile.immune.length) {
    container.appendChild(line('🚫 imune', profile.immune.map(function (i) {
      return chip(PokeTypes.emoji(i.type) + ' ' + i.type, 'immune');
    })));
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
    token = token.replace(/^(switch to|trocar para|switch|trocar)\s+/i, '').trim();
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
  title.textContent = '🔄 seu time vs ' + foe.name;
  teamEl.appendChild(title);

  buttons.forEach(function (btn) {
    var slug = nameFromButton(btn);
    if (!slug) return;

    var row = document.createElement('div');
    row.className = 'psm-member';

    var left = document.createElement('div');
    var nm = document.createElement('b');
    nm.textContent = slug.replace(/-/g, ' ');
    left.appendChild(nm);

    var poke = teamCache[slug];
    if (poke && poke.ok) {
      var mt = document.createElement('span');
      mt.className = 'psm-mtypes';
      mt.textContent = ' ' + (poke.types || []).map(function (t) { return PokeTypes.emoji(t); }).join('');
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

  var atk = PokeTypes.offenseProfile(me.types, foe.types);
  var def = PokeTypes.offenseProfile(foe.types, me.types);

  var a = document.createElement('div');
  a.className = 'psm-good';
  a.textContent = '⚔️ atacando: ' + atk.map(function (o) {
    return PokeTypes.emoji(o.type) + ' ' + PokeTypes.label(o.multiplier);
  }).join(' · ');
  matchupEl.appendChild(a);

  var d = document.createElement('div');
  d.className = 'psm-bad';
  d.textContent = '💥 levando: ' + def.map(function (o) {
    return PokeTypes.emoji(o.type) + ' ' + PokeTypes.label(o.multiplier);
  }).join(' · ');
  matchupEl.appendChild(d);
}

function render() {
  if (!panel) return;
  renderCard(trainerBody, 'trainer', data.trainer);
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
  if (key !== lastKey) {
    lastKey = key;
    if (!found.trainer) data.trainer = null;
    if (!found.opponent) data.opponent = null;
    request('trainer', found.trainer);
    request('opponent', found.opponent);
    render();
  }
  renderTeam();
  if (statusEl) {
    statusEl.textContent = found.trainer || found.opponent
      ? '🔄 atualiza a cada 3s · ' + new Date().toLocaleTimeString()
      : 'sem Pokémon identificado no log ainda';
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
  badge.textContent = PokeTypes.emoji(type) + ' ' + type + ' vs ' + foe.name + ' · ' + icon + ' ' + v.text;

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
