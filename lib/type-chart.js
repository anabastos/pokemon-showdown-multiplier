/* Tabela de efetividade de tipos (Gen 6+) — compartilhada entre content, popup e testes. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PokeTypes = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TYPES = [
    'normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground',
    'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy',
  ];

  // CHART[atacante][defensor] = multiplicador (ausente = 1)
  var CHART = {
    normal: { rock: 0.5, ghost: 0, steel: 0.5 },
    fire: { fire: 0.5, water: 0.5, grass: 2, ice: 2, bug: 2, rock: 0.5, dragon: 0.5, steel: 2 },
    water: { fire: 2, water: 0.5, grass: 0.5, ground: 2, rock: 2, dragon: 0.5 },
    electric: { water: 2, electric: 0.5, grass: 0.5, ground: 0, flying: 2, dragon: 0.5 },
    grass: { fire: 0.5, water: 2, grass: 0.5, poison: 0.5, ground: 2, flying: 0.5, bug: 0.5, rock: 2, dragon: 0.5, steel: 0.5 },
    ice: { fire: 0.5, water: 0.5, grass: 2, ice: 0.5, ground: 2, flying: 2, dragon: 2, steel: 0.5 },
    fighting: { normal: 2, ice: 2, poison: 0.5, flying: 0.5, psychic: 0.5, bug: 0.5, rock: 2, ghost: 0, dark: 2, steel: 2, fairy: 0.5 },
    poison: { grass: 2, poison: 0.5, ground: 0.5, rock: 0.5, ghost: 0.5, steel: 0, fairy: 2 },
    ground: { fire: 2, electric: 2, grass: 0.5, poison: 2, flying: 0, bug: 0.5, rock: 2, steel: 2 },
    flying: { electric: 0.5, grass: 2, fighting: 2, bug: 2, rock: 0.5, steel: 0.5 },
    psychic: { fighting: 2, poison: 2, psychic: 0.5, dark: 0, steel: 0.5 },
    bug: { fire: 0.5, grass: 2, fighting: 0.5, poison: 0.5, flying: 0.5, psychic: 2, ghost: 0.5, dark: 2, steel: 0.5, fairy: 0.5 },
    rock: { fire: 2, ice: 2, fighting: 0.5, ground: 0.5, flying: 2, bug: 2, steel: 0.5 },
    ghost: { normal: 0, psychic: 2, ghost: 2, dark: 0.5 },
    dragon: { dragon: 2, steel: 0.5, fairy: 0 },
    dark: { fighting: 0.5, psychic: 2, ghost: 2, dark: 0.5, fairy: 0.5 },
    steel: { fire: 0.5, water: 0.5, electric: 0.5, ice: 2, rock: 2, steel: 0.5, fairy: 2 },
    fairy: { fire: 0.5, fighting: 2, poison: 0.5, dragon: 2, dark: 2, steel: 0.5 },
  };

  function chartValue(attackType, defendType) {
    var row = CHART[attackType];
    if (!row) return 1;
    return row[defendType] === undefined ? 1 : row[defendType];
  }

  /** Multiplicador de UM tipo atacante contra uma (ou duas) defesas. */
  function effectiveness(attackType, defendTypes) {
    return (defendTypes || []).reduce(function (acc, t) {
      return acc * chartValue(attackType, t);
    }, 1);
  }

  /**
   * Melhor ataque possível: percorre os tipos do atacante e devolve o maior
   * multiplicador contra os tipos do defensor.
   * @returns {{multiplier:number, type:(string|null), byType:Object}}
   */
  function bestOffense(attackerTypes, defenderTypes) {
    var best = { multiplier: 0, type: null, byType: {} };
    (attackerTypes || []).forEach(function (atk) {
      var mult = effectiveness(atk, defenderTypes);
      best.byType[atk] = mult;
      if (best.type === null || mult > best.multiplier) {
        best.multiplier = mult;
        best.type = atk;
      }
    });
    return best;
  }

  /**
   * Perfil defensivo de um Pokémon: o que machuca, o que ele aguenta e o que não encosta.
   * @param {string[]} defendTypes
   * @returns {{weak: Array, resist: Array, immune: Array}}
   */
  function defenseProfile(defendTypes) {
    var out = { weak: [], resist: [], immune: [] };
    TYPES.forEach(function (atk) {
      var mult = effectiveness(atk, defendTypes);
      if (mult === 0) out.immune.push({ type: atk, multiplier: 0 });
      else if (mult > 1) out.weak.push({ type: atk, multiplier: mult });
      else if (mult < 1) out.resist.push({ type: atk, multiplier: mult });
    });
    out.weak.sort(function (a, b) { return b.multiplier - a.multiplier; });
    out.resist.sort(function (a, b) { return a.multiplier - b.multiplier; });
    return out;
  }

  /**
   * Todos os seus tipos ordenados pelo dano que fazem no defensor.
   * @returns {Array<{type:string, multiplier:number}>}
   */
  function offenseProfile(attackerTypes, defenderTypes) {
    return (attackerTypes || [])
      .map(function (t) { return { type: t, multiplier: effectiveness(t, defenderTypes) }; })
      .sort(function (a, b) { return b.multiplier - a.multiplier; });
  }

  /** Veredito curto pra um golpe de tipo X contra um defensor. */
  function verdict(multiplier) {
    if (multiplier === 0) return { tone: 'immune', text: 'no effect' };
    if (multiplier >= 4) return { tone: 'great', text: 'devastating' };
    if (multiplier >= 2) return { tone: 'great', text: 'super effective' };
    if (multiplier > 1) return { tone: 'good', text: 'good' };
    if (multiplier < 1) return { tone: 'bad', text: 'resisted' };
    return { tone: 'neutral', text: 'neutral' };
  }

  // emoji de cada tipo (o mesmo do jogo, mais ou menos)
  var EMOJI = {
    normal: '⚪', fire: '🔥', water: '💧', electric: '⚡', grass: '🌿', ice: '❄️',
    fighting: '🥊', poison: '☠️', ground: '⛰️', flying: '🪶', psychic: '🔮', bug: '🐛',
    rock: '🪨', ghost: '👻', dragon: '🐉', dark: '🌑', steel: '⚙️', fairy: '🧚',
  };

  // cores oficiais dos tipos (as do jogo)
  var COLOR = {
    normal: '#a8a77a', fire: '#ee8130', water: '#6390f0', electric: '#f7d02c', grass: '#7ac74c',
    ice: '#96d9d6', fighting: '#c22e28', poison: '#a33ea1', ground: '#e2bf65', flying: '#a98ff3',
    psychic: '#f95587', bug: '#a6b91a', rock: '#b6a136', ghost: '#735797', dragon: '#6f35fc',
    dark: '#705746', steel: '#b7b7ce', fairy: '#d685ad',
  };

  function color(type) {
    return COLOR[type] || '#8a8798';
  }

  function emoji(type) {
    return EMOJI[type] || '❔';
  }

  /**
   * Duelo rápido: quanto esse Pokémon bate no oponente (melhor tipo)
   * e quanto ele leva (pior tipo do oponente).
   * @returns {{out:number, inc:number}}
   */
  function duel(myTypes, foeTypes) {
    var out = bestOffense(myTypes, foeTypes).multiplier;
    var inc = 0;
    (foeTypes || []).forEach(function (t) {
      var mult = effectiveness(t, myTypes || []);
      if (mult > inc) inc = mult;
    });
    return { out: out, inc: inc };
  }

  /**
   * Quem é mais rápido pelos stats base: diferença absoluta e veredito.
   * Sem multiplicadores de item/natureza/boost — é a comparação "no papel".
   * @param {number} mine   base speed do seu Pokémon
   * @param {number} theirs base speed do oponente
   * @returns {{delta:number, faster:('mine'|'theirs'|'tie'), ratio:number}}
   */
  function speedEdge(mine, theirs) {
    var a = Number(mine) || 0;
    var b = Number(theirs) || 0;
    if (!a || !b) return { delta: 0, faster: 'unknown', ratio: 1 };
    var delta = a - b;
    var faster = delta > 0 ? 'mine' : delta < 0 ? 'theirs' : 'tie';
    return { delta: Math.abs(delta), faster: faster, ratio: Math.round((a / b) * 100) / 100 };
  }

  var LABELS = {
    0: '0×', 0.25: '¼×', 0.5: '½×', 1: '1×', 2: '2×', 4: '4×',
  };

  function label(multiplier) {
    if (LABELS[multiplier] !== undefined) return LABELS[multiplier];
    return multiplier + '×';
  }

  return {
    TYPES: TYPES,
    CHART: CHART,
    chartValue: chartValue,
    effectiveness: effectiveness,
    bestOffense: bestOffense,
    defenseProfile: defenseProfile,
    offenseProfile: offenseProfile,
    verdict: verdict,
    label: label,
    emoji: emoji,
    color: color,
    duel: duel,
    speedEdge: speedEdge,
    COLOR: COLOR,
    EMOJI: EMOJI,
  };
});
