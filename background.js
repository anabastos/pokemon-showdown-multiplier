/* Service worker (MV3): busca o Pokémon na PokeAPI, guarda um resumo em cache. */
'use strict';

// service worker clássico: dá pra puxar a lib de nomes sem bundler
importScripts('lib/pokemon-name.js');

var CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 dias
var API = 'https://pokeapi.co/api/v2/pokemon/';

function readCache(key) {
  return new Promise(function (resolve) {
    chrome.storage.local.get(key, function (items) {
      resolve(items[key] || null);
    });
  });
}

function writeCache(key, value) {
  return new Promise(function (resolve) {
    var payload = {};
    payload[key] = value;
    chrome.storage.local.set(payload, resolve);
  });
}

/** Só o que a extensão usa — evita guardar 200KB de JSON por Pokémon. */
function slim(data) {
  var sprites = data.sprites || {};
  var artwork = sprites.other && sprites.other['official-artwork'] ? sprites.other['official-artwork'].front_default : null;

  return {
    slug: data.name,
    name: data.name,
    id: data.id,
    types: (data.types || []).map(function (t) { return t.type.name; }),
    sprite: artwork || sprites.front_default || null,
    fetchedAt: Date.now(),
  };
}

async function getPokemon(slug) {
  var key = 'poke:' + slug;
  var cached = await readCache(key);

  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached;

  // forma exata -> forma base -> espécie base ("ogerpon-wellspring-mask" -> "ogerpon")
  var candidates = PokeNames.slugCandidates(slug);
  var response;
  var used = slug;
  var lastStatus = 0;

  for (var i = 0; i < candidates.length; i += 1) {
    response = await fetch(API + encodeURIComponent(candidates[i]));
    if (response.ok) {
      used = candidates[i];
      break;
    }
    lastStatus = response.status;
    if (response.status !== 404) break;
  }

  if (!response || !response.ok) {
    if (lastStatus === 404) {
      throw new Error('"' + slug + '" não existe na Pokédex (o nome pode ter vindo abreviado).');
    }
    throw new Error('PokeAPI respondeu ' + lastStatus);
  }

  var data = slim(await response.json());
  data.query = slug;
  data.approximate = used !== slug;
  await writeCache(key, data);
  return data;
}

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (!message) return false;

  if (message.action === 'loadContents') {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || !tab.id) return;
      chrome.tabs.sendMessage(tab.id, { action: 'checkPokemons' }, function () {
        void chrome.runtime.lastError; // aba sem content script: ignora
      });
    });
    return false;
  }

  if (message.action === 'fetchPokemon') {
    var owner = message.pokemonOwner === 'opponent' ? 'opponent' : 'trainer';

    if (!message.pokemonName) {
      sendResponse({ owner: owner, ok: false, error: 'Nenhum Pokémon encontrado na tela ainda.' });
      return false;
    }

    getPokemon(message.pokemonName)
      .then(function (data) {
        sendResponse({ owner: owner, ok: true, data: data });
      })
      .catch(function (err) {
        sendResponse({ owner: owner, ok: false, error: err && err.message ? err.message : String(err) });
      });

    return true; // resposta assíncrona
  }

  return false;
});
