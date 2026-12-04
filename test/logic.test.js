'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const types = require('../lib/type-chart');
const names = require('../lib/pokemon-name');

test('efetividade: casos básicos', () => {
  assert.equal(types.effectiveness('fire', ['grass']), 2);
  assert.equal(types.effectiveness('fire', ['water']), 0.5);
  assert.equal(types.effectiveness('electric', ['ground']), 0);
  assert.equal(types.effectiveness('dragon', ['fairy']), 0);
  assert.equal(types.effectiveness('normal', ['ghost']), 0);
});

test('efetividade: dobro de tipo empilha', () => {
  assert.equal(types.effectiveness('fire', ['grass', 'bug']), 4);
  assert.equal(types.effectiveness('water', ['fire', 'ground']), 4);
  assert.equal(types.effectiveness('grass', ['water', 'rock']), 4);
});

test('bestOffense: escolhe o melhor tipo do atacante', () => {
  const r = types.bestOffense(['fire', 'flying'], ['grass', 'bug']);
  assert.equal(r.multiplier, 4);
  assert.equal(r.type, 'fire');
});

test('bestOffense: imune não vira "melhor" quando existe opção', () => {
  const r = types.bestOffense(['normal', 'fighting'], ['ghost']);
  assert.equal(r.multiplier, 0);
  assert.equal(r.type, 'normal');
});

test('bestOffense: sem tipos devolve 0 e null', () => {
  const r = types.bestOffense([], ['grass']);
  assert.equal(r.multiplier, 0);
  assert.equal(r.type, null);
});

test('label formata frações', () => {
  assert.equal(types.label(0), 'imune');
  assert.equal(types.label(0.25), '1/4×');
  assert.equal(types.label(0.5), '½×');
  assert.equal(types.label(2), '2×');
});

test('toSlug: nomes especiais', () => {
  assert.equal(names.toSlug('Mr. Mime'), 'mr-mime');
  assert.equal(names.toSlug('Nidoran♀'), 'nidoran-f');
  assert.equal(names.toSlug('Nidoran♂'), 'nidoran-m');
  assert.equal(names.toSlug("Farfetch'd"), 'farfetchd');
  assert.equal(names.toSlug('Type: Null'), 'type-null');
  assert.equal(names.toSlug('Tapu Koko'), 'tapu-koko');
  assert.equal(names.toSlug('Ho-Oh'), 'ho-oh');
});

test('toSlug: limpa nível, gênero e pontuação', () => {
  assert.equal(names.toSlug('Pikachu, L50, M'), 'pikachu');
  assert.equal(names.toSlug('Garchomp (M)'), 'garchomp');
  assert.equal(names.toSlug('  Charizard...  '), 'charizard');
  assert.equal(names.toSlug(''), null);
});

test('extractPokemon: pega o último "sent out" do oponente', () => {
  const text = 'Opponent sent out Pikachu!\n...\nOpponent sent out Garchomp!';
  assert.equal(names.extractPokemon(text, 'opponent'), 'garchomp');
});

test('extractPokemon: pega o último "Go!" do jogador', () => {
  const text = 'Go! Charizard\nGo! Blastoise';
  assert.equal(names.extractPokemon(text, 'trainer'), 'blastoise');
});

test('extractPokemon: entende linha de protocolo do Showdown', () => {
  const text = '|switch|p2a: Nidoran♀|Nidoran♀, L50, F|100/100';
  assert.equal(names.extractPokemon(text, 'opponent'), 'nidoran-f');
});

test('extractPokemon: sem nada devolve null', () => {
  assert.equal(names.extractPokemon('nada aqui', 'trainer'), null);
});

// --- formas que a PokeAPI nomeia diferente do Showdown ---
var forms = [
  ['Ogerpon-Wellspring', 'ogerpon-wellspring-mask'],
  ['Ogerpon-Hearthflame', 'ogerpon-hearthflame-mask'],
  ['Tauros-Paldea-Blaze', 'tauros-paldea-blaze-breed'],
  ['Indeedee-F', 'indeedee-female'],
  ['Basculegion-F', 'basculegion-female'],
  ['Meowstic-F', 'meowstic-female'],
];
forms.forEach(function (pair) {
  test('toSlug: forma ' + pair[0], function () {
    assert.equal(names.toSlug(pair[0]), pair[1]);
  });
});

test('slugCandidates: cai da forma pra espécie base', function () {
  assert.deepEqual(names.slugCandidates('ogerpon-wellspring-mask'), [
    'ogerpon-wellspring-mask',
    'ogerpon-wellspring',
    'ogerpon',
  ]);
  assert.deepEqual(names.slugCandidates('pikachu'), ['pikachu']);
  assert.deepEqual(names.slugCandidates(''), []);
});

test('extractPokemon: protocolo separa os lados (p1 x p2)', function () {
  var log = [
    '|switch|p1a: Tusk|Great Tusk, L50, M|100/100',
    '|switch|p2a: Treads|Iron Treads, L50, N|100/100',
    'Ana sent out Great Tusk!',
    'Foe sent out Iron Treads!',
  ].join('\n');
  assert.equal(names.extractPokemon(log, 'trainer'), 'great-tusk');
  assert.equal(names.extractPokemon(log, 'opponent'), 'iron-treads');
});

test('extractPokemon: texto puro ainda funciona sem protocolo', function () {
  var log = 'Ana sent out Great Tusk!\nGo! Iron Treads!';
  assert.equal(names.extractPokemon(log, 'trainer'), 'iron-treads');
  assert.equal(names.extractPokemon(log, 'opponent'), 'great-tusk');
});

test('duel: ataque e defesa do candidato contra o oponente', function () {
  // Great Tusk (ground/fighting) vs Gyarados (water/flying)
  var d = types.duel(['ground', 'fighting'], ['water', 'flying']);
  assert.equal(d.out, 0.5); // ground é imune a flying; fighting faz só ½ em flying
  assert.equal(d.inc, 2); // water faz 2× em ground
});
