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

  var PATTERNS = [
    // "Opponent sent out Pikachu!" / "Foe sent out X!"
    /(?:sent out|enviou)\s+([^!.\n]+)!/i,
    // "Go! Pikachu" / "Vai, Pikachu!"
    /\b(?:go!|vai,?)\s+([^!.\n]+)/i,
    // protocolo do Showdown: |switch|p1a: Apelido|Pikachu, L50, M|
    /\|switch\|p[12][ab]:[^|]*\|([^,|]+)/i,
    // |drag|p1a: X|Pikachu, L50, M
    /\|drag\|p[12][ab]:[^|]*\|([^,|]+)/i,
  ];

  /**
   * Extrai o último Pokémon anunciado no texto (o mais recente ganha).
   * @param {string} text
   * @param {'trainer'|'opponent'} side
   * @returns {string|null} slug ou null
   */
  function extractPokemon(text, side) {
    if (!text) return null;

    var wanted = side === 'trainer' ? PATTERNS[1] : PATTERNS[0];
    var match = text.match(new RegExp(wanted.source, 'gi'));
    var last = match && match.length ? match[match.length - 1] : null;

    if (!last) {
      // fallback: linhas de protocolo (funcionam pros dois lados)
      var proto = text.match(new RegExp(PATTERNS[2].source, 'gi'));
      var protoLast = proto && proto.length ? proto[proto.length - 1] : null;
      if (!protoLast) return null;
      var name = (protoLast.match(PATTERNS[2]) || [])[1];
      return toSlug(name);
    }

    var found = (last.match(wanted) || [])[1];
    return toSlug(found);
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
