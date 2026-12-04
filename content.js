/* Content script: descobre os Pokémon ativos na batalha do Showdown e pede os dados. */
'use strict';

var MAX_TEXT = 200000; // innerText pode ser gigante em salas cheias

function battleText() {
  // o log da batalha é bem menor que o body inteiro; cai pro body se não achar
  var log = document.querySelector('.battle-log, .battle-history, .message-bar');
  var text = log && log.innerText ? log.innerText : document.body.innerText;
  return (text || '').slice(-MAX_TEXT);
}

function collect() {
  var text = battleText();
  var opponent = PokeNames.extractPokemon(text, 'opponent');
  var trainer = PokeNames.extractPokemon(text, 'trainer');

  // fallback: nome do Pokémon ativo na barra de status (tooltip do Showdown)
  if (!trainer) trainer = tooltipPokemon('.trainer.trainer-1 .statbar');
  if (!opponent) opponent = tooltipPokemon('.trainer.trainer-2 .statbar');

  return { trainer: trainer, opponent: opponent };
}

function tooltipPokemon(selector) {
  var el = document.querySelector(selector);
  if (!el || !el.getAttribute) return null;

  var tip = el.getAttribute('data-tooltip') || '';
  var match = tip.match(/([A-Z][A-Za-z'.-]+(?:\s[A-Z][A-Za-z'.-]+)?)\s*(?:Lv|\()/);
  return match ? PokeNames.toSlug(match[1]) : null;
}

function save(owner, payload) {
  var value = {};
  value[owner] = payload;
  chrome.storage.local.set(value);
}

function request(owner, slug) {
  if (!slug) {
    save(owner, { ok: false, error: 'Nenhum Pokémon encontrado na tela ainda.' });
    return;
  }

  chrome.runtime.sendMessage({ action: 'fetchPokemon', pokemonName: slug, pokemonOwner: owner }, function (response) {
    if (chrome.runtime.lastError) {
      save(owner, { ok: false, error: 'Não consegui falar com o background: ' + chrome.runtime.lastError.message });
      return;
    }
    if (!response) {
      save(owner, { ok: false, error: 'Sem resposta do background.' });
      return;
    }
    if (!response.ok) {
      save(owner, { ok: false, slug: slug, error: response.error });
      return;
    }

    var data = response.data;
    save(owner, {
      ok: true,
      slug: data.slug,
      name: data.name,
      id: data.id,
      types: data.types,
      sprite: data.sprite,
      approximate: !!data.approximate,
    });
  });
}

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (message && message.action === 'checkPokemons') {
    var found = collect();
    request('trainer', found.trainer);
    request('opponent', found.opponent);
    sendResponse({ ok: true, found: found });
  }
  return false;
});

// primeira leitura assim que a página carrega (silenciosa)
if (document.readyState === 'complete' || document.readyState === 'interactive') {
  setTimeout(function () {
    var f = collect();
    if (f.trainer || f.opponent) {
      request('trainer', f.trainer);
      request('opponent', f.opponent);
    }
  }, 2500);
}
