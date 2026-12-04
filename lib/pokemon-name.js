/* Normalização de nomes de Pokémon: do texto do Showdown pro slug da PokeAPI. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PokeNames = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // nomes que não sobrevivem a "lowercase + trocar espaço por hífen"
  var SPECIAL = {
    'nidoran♀': 'nidoran-f',
    'nidoran♂': 'nidoran-m',
    'nidoran-f': 'nidoran-f',
    'nidoran-m': 'nidoran-m',
    "farfetch'd": 'farfetchd',
    'sirfetch’d': 'sirfetchd',
    "sirfetch'd": 'sirfetchd',
    'mr. mime': 'mr-mime',
    'mr mime': 'mr-mime',
    'mime jr.': 'mime-jr',
    'mime jr': 'mime-jr',
    'type: null': 'type-null',
    'type null': 'type-null',
    'tapu koko': 'tapu-koko',
    'tapu lele': 'tapu-lele',
    'tapu bulu': 'tapu-bulu',
    'tapu fini': 'tapu-fini',
    'ho oh': 'ho-oh',
    'porygon z': 'porygon-z',
    'jangmo o': 'jangmo-o',
    'hakamo o': 'hakamo-o',
    'kommo o': 'kommo-o',
    'flabebe': 'flabebe',
    'wo chien': 'wo-chien',
    'chien pao': 'chien-pao',
    'ting lu': 'ting-lu',
    'chi yu': 'chi-yu',
  };

  // formas em que o slug do Showdown NÃO é o slug da PokeAPI
  var FORMS = {
    'ogerpon-wellspring': 'ogerpon-wellspring-mask',
    'ogerpon-hearthflame': 'ogerpon-hearthflame-mask',
    'ogerpon-cornerstone': 'ogerpon-cornerstone-mask',
    'tauros-paldea-combat': 'tauros-paldea-combat-breed',
    'tauros-paldea-blaze': 'tauros-paldea-blaze-breed',
    'tauros-paldea-aqua': 'tauros-paldea-aqua-breed',
    'indeedee-f': 'indeedee-female',
    'indeedee-m': 'indeedee-male',
    'meowstic-f': 'meowstic-female',
    'meowstic-m': 'meowstic-male',
    'basculegion-f': 'basculegion-female',
    'basculegion-m': 'basculegion-male',
    'oinkologne-f': 'oinkologne-female',
    'oinkologne-m': 'oinkologne-male',
  };

  var NOISE = /(,\s*(L\d+|M|F)|\bL\d+\b|\(.*?\)|\.{3,}|[!?]+)/g;

  /**
   * Limpa o que o Showdown cola no nome: nível, gênero, reticências, "!".
   * @param {string} raw
   * @returns {string}
   */
  function cleanName(raw) {
    if (!raw) return '';
    return String(raw)
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(NOISE, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Converte um nome do jogo no slug aceito pela PokeAPI.
   * @param {string} raw
   * @returns {string|null}
   */
  function toSlug(raw) {
    var name = cleanName(raw).toLowerCase();
    if (!name) return null;
    if (SPECIAL[name]) return SPECIAL[name];

    var slug = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // acentos
      .replace(/[.’'"]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    return FORMS[SPECIAL[slug] || slug] || SPECIAL[slug] || slug || null;
  }

  /**
   * Ordem de tentativas na PokeAPI quando o slug exato não existe:
   * "ogerpon-wellspring-mask" -> "ogerpon-wellspring" -> "ogerpon".
   * @param {string} slug
   * @returns {string[]}
   */
  function slugCandidates(slug) {
    if (!slug) return [];
    var parts = String(slug).split('-');
    var out = [];
    for (var n = parts.length; n >= 1; n -= 1) {
      var candidate = parts.slice(0, n).join('-');
      if (out.indexOf(candidate) === -1) out.push(candidate);
    }
    return out;
  }

  var PATTERNS = {
    // "Go! Pikachu" / "Vai, Pikachu!"
    trainer: /\b(?:go!|vai,?)\s+([^!.\n]+)/gi,
    // "Foe sent out Pikachu!" / "enviou Pikachu!"
    opponent: /(?:sent out|enviou)\s+([^!.\n]+)!/gi,
  };

  // linhas de protocolo: |switch|p1a: Apelido|Pikachu, L50, M|100/100
  var PROTO = /\|(?:switch|drag|replace|detailschange)\|p([12])[a-z]:[^|]*\|([^,|]+)/gi;

  function lastMatch(regex, text) {
    var last = null;
    var m;
    regex.lastIndex = 0;
    while ((m = regex.exec(text)) !== null) last = m;
    return last;
  }

  /**
   * Extrai o Pokémon ativo de um lado.
   *
   * Ordem: linhas de protocolo (sabem o lado com certeza) -> texto do log
   * ("Go!" pro jogador, "sent out" pro oponente).
   *
   * @param {string} text
   * @param {'trainer'|'opponent'} side
   * @returns {string|null} slug ou null
   */
  function extractPokemon(text, side) {
    if (!text) return null;
    var want = side === 'trainer' ? '1' : '2';

    // 1) protocolo: filtra pelo lado e pega o último
    var proto = null;
    var m;
    PROTO.lastIndex = 0;
    while ((m = PROTO.exec(text)) !== null) {
      if (m[1] === want) proto = m;
    }
    if (proto) {
      var fromProto = toSlug(proto[2]);
      if (fromProto) return fromProto;
    }

    // 2) texto do log
    var match = lastMatch(PATTERNS[side], text);
    if (!match) return null;
    return toSlug(match[1]);
  }

  return {
    cleanName: cleanName,
    toSlug: toSlug,
    extractPokemon: extractPokemon,
    slugCandidates: slugCandidates,
    SPECIAL: SPECIAL,
    FORMS: FORMS,
  };
});
