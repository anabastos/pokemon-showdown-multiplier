/* Golpes: tipo/poder de um golpe, quais golpes o oponente já revelou no log e
   quanto cada golpe faz contra os tipos do defensor. Sem dependência de DOM aqui:
   o content.js lê o menu e passa nome/tipo pra cá. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PokeMoves = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var CATEGORY = { 1: 'physical', 2: 'special', 3: 'status' };

  /** Tabela gerada (lib/move-table.js) — no node vem por require, no browser pelo global. */
  function table() {
    if (typeof module !== 'undefined' && module.exports) return require('./move-table').MOVES;
    return (typeof PokeMoveTable !== 'undefined' ? PokeMoveTable : {}).MOVES || {};
  }

  /** Mesmo id do Showdown: minúsculas, só letras e números ("King's Shield" -> kingsshield). */
  function toMoveId(raw) {
    if (!raw) return '';
    return String(raw)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  }

  /**
   * Dados de um golpe a partir do nome ou do id.
   * @returns {{id:string,name:string,type:string,power:number,category:string}|null}
   */
  function move(raw) {
    var id = toMoveId(raw);
    if (!id) return null;
    var row = table()[id];
    if (!row) return null;
    return {
      id: id,
      name: row[3] || raw,
      type: row[0],
      power: row[1] || 0,
      category: CATEGORY[row[2]] || 'status',
    };
  }

  /** Tipos do golpe (alguns golpes mudam de tipo com habilidade — aí o menu manda). */
  function overrideType(entry, type) {
    if (!entry || !type) return entry;
    var copy = {
      id: entry.id, name: entry.name, type: String(type).toLowerCase(),
      power: entry.power, category: entry.category,
    };
    return copy;
  }

  /**
   * Quanto um golpe faz no defensor.
   * @param {{type:string,power:number,category:string}} entry
   * @param {string[]} defenderTypes
   * @param {string[]} attackerTypes  (pra marcar STAB)
   * @param {Object} types  PokeTypes
   */
  function rate(entry, defenderTypes, attackerTypes, types) {
    var multiplier = types.effectiveness(entry.type, defenderTypes || []);
    var stab = (attackerTypes || []).indexOf(entry.type) !== -1;
    var power = entry.category === 'status' ? 0 : entry.power || 0;
    var score = power * multiplier * (stab ? 1.5 : 1);
    return {
      id: entry.id,
      name: entry.name,
      type: entry.type,
      power: entry.power,
      category: entry.category,
      multiplier: multiplier,
      stab: stab,
      score: Math.round(score * 10) / 10,
    };
  }

  /**
   * Lista de golpes avaliada contra o defensor: golpes de dano do melhor pro pior
   * (poder × efetividade × STAB), depois os de status, depois os que não existem na tabela.
   * @returns {Array}
   */
  function rateAll(entries, defenderTypes, attackerTypes, types) {
    return (entries || [])
      .map(function (e) { return rate(e, defenderTypes, attackerTypes, types); })
      .sort(function (a, b) {
        var aStatus = a.category === 'status' ? 1 : 0;
        var bStatus = b.category === 'status' ? 1 : 0;
        if (aStatus !== bStatus) return aStatus - bStatus;
        if (b.score !== a.score) return b.score - a.score;
        if (b.multiplier !== a.multiplier) return b.multiplier - a.multiplier;
        return String(a.name).localeCompare(String(b.name));
      });
  }

  // "Garchomp used Earthquake!" / "The opposing Garchomp used Earthquake!"
  var USED = /^\s*(?:The opposing\s+)?(.+?)\s+used\s+(.+?)!/;
  // linha de protocolo, se o log vier cru: |move|p1a: Garchomp|Earthquake|p2a: …
  var PROTO = /^\|move\|p([12])[a-z]?:[^|]*\|([^|]+)/;

  /**
   * Golpes que já apareceram no log. No lado do oponente a linha é
   * "The opposing Garchomp used Earthquake!"; no seu, "Garchomp used Earthquake!".
   * @param {string} text   log da batalha (innerText)
   * @param {'trainer'|'opponent'} side
   * @returns {Array<{id:string,name:string,type:(string|null),power:number,category:string}>}
   */
  function revealed(text, side) {
    if (!text) return [];
    var wantFoe = side === 'opponent';
    var seen = {};
    var out = [];

    // quem é p1/p2, quando o log traz protocolo (trainer = p1 por convenção do cliente)
    String(text).split('\n').forEach(function (line) {
      var trimmed = String(line).trim();
      var name = null;
      var raw = trimmed.match(PROTO);

      if (raw) {
        if ((raw[1] === '2') !== wantFoe) return;
        name = raw[2];
      } else {
        var clean = trimmed.replace(/^[|›»>\-\u2022]+\s*/, '');
        var isFoe = /^The opposing\b/i.test(clean);
        if (isFoe !== wantFoe) return;
        var used = clean.match(USED);
        if (!used) return;
        name = used[2];
      }
      if (!name) return;

      // "(move: X)" e sobras de texto não são o nome do golpe
      name = name.replace(/\s*\((?:move|base):.*?\)\s*$/i, '').trim();
      var id = toMoveId(name);
      if (!id || seen[id]) return;
      seen[id] = true;

      var known = move(id);
      out.push(known || { id: id, name: name, type: null, power: 0, category: 'unknown' });
    });

    return out;
  }

  return {
    toMoveId: toMoveId,
    move: move,
    overrideType: overrideType,
    rate: rate,
    rateAll: rateAll,
    revealed: revealed,
    CATEGORY: CATEGORY,
  };
});
