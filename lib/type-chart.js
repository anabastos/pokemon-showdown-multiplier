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

  var LABELS = {
    0: 'imune', 0.25: '1/4×', 0.5: '½×', 1: '1×', 2: '2×', 4: '4×',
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
    label: label,
  };
});
