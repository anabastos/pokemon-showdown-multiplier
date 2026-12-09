/* Popup: mostra os dois Pokémon ativos e o matchup de tipos. */
'use strict';

function el(tag, className, text) {
  var node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function typeChips(types) {
  var wrap = el('div', 'types');
  (types || []).forEach(function (t) { wrap.appendChild(el('span', 'type', t)); });
  return wrap;
}

function multClass(mult) {
  if (mult >= 2) return 'mult good';
  if (mult === 0) return 'mult bad';
  if (mult < 1) return 'mult warn';
  return 'mult';
}

function row(label, result) {
  var r = el('div', 'row');
  r.appendChild(el('span', null, label));
  var m = el('span', multClass(result.multiplier), PokeTypes.label(result.multiplier));
  r.appendChild(m);
  return r;
}

/** Desenha um card; `other` é o Pokémon do outro lado (pra calcular ataque/defesa). */
function card(owner, data, other) {
  var node = document.getElementById(owner);
  node.innerHTML = '';

  if (!data) {
    node.className = 'card empty';
    node.appendChild(el('span', null, 'no data yet'));
    return;
  }

  node.className = 'card';

  node.appendChild(el('div', 'who', owner === 'trainer' ? 'you' : 'opponent'));

  if (!data.ok) {
    node.appendChild(el('div', 'err', data.error || 'could not find that Pokémon'));
    if (data.slug) node.appendChild(el('div', 'who', data.slug));
    return;
  }

  var poke = el('div', 'poke');
  if (data.sprite) {
    var img = document.createElement('img');
    img.src = data.sprite;
    img.alt = data.name;
    poke.appendChild(img);
  }
  poke.appendChild(el('div', 'name', data.name));
  if (data.approximate) {
    poke.appendChild(el('div', 'who', 'form not found — showing the base'));
  }
  node.appendChild(poke);
  node.appendChild(typeChips(data.types));
  if (data.speed) {
    node.appendChild(el('div', 'who', '⚡ base speed ' + data.speed));
  }

  if (other && other.ok) {
    var mine = PokeTypes.bestOffense(data.types, other.types);   // eu atacando
    var theirs = PokeTypes.bestOffense(other.types, data.types); // eu recebendo
    var rows = el('div', 'rows');
    rows.appendChild(row('atacando', mine));
    rows.appendChild(row('recebendo', theirs));
    node.appendChild(rows);
  }
}

function render() {
  chrome.storage.local.get(['trainer', 'opponent'], function (items) {
    card('trainer', items.trainer, items.opponent);
    card('opponent', items.opponent, items.trainer);

    var status = document.getElementById('status');
    var missing = !items.trainer || !items.opponent;
    status.textContent = missing
      ? 'abra uma batalha no Showdown e clique em atualizar'
      : 'tip: "taking" is the damage you would take from their best type';
    status.className = missing ? '' : 'hint';
  });
}

document.addEventListener('DOMContentLoaded', function () {
  document.getElementById('update').addEventListener('click', function () {
    chrome.runtime.sendMessage({ action: 'loadContents' });
    setTimeout(render, 900);
  });

  render();
  chrome.storage.onChanged.addListener(render);

  // pede uma leitura assim que abre o popup
  chrome.runtime.sendMessage({ action: 'loadContents' });
});
