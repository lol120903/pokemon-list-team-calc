export const TYPE_NAMES = [
  "normal", "fire", "water", "electric", "grass", "ice", "fighting", "poison",
  "ground", "flying", "psychic", "bug", "rock", "ghost", "dragon", "dark",
  "steel", "fairy",
];

export const TYPE_COLORS = {
  normal: "#b7b7a4", fire: "#ff976c", water: "#71bdff", electric: "#f2cb50",
  grass: "#76c98d", ice: "#76d5d0", fighting: "#e87870", poison: "#bd85d6",
  ground: "#d8b576", flying: "#95a9e8", psychic: "#ed82a6", bug: "#a9bd4e",
  rock: "#c5b274", ghost: "#8e83c8", dragon: "#7c87d9", dark: "#8d7b70",
  steel: "#9cb1c4", fairy: "#e79bc7",
};

export const GEN_RANGES = {
  1: [1, 151], 2: [152, 251], 3: [252, 386], 4: [387, 493], 5: [494, 649],
  6: [650, 721], 7: [722, 809], 8: [810, 905], 9: [906, 1025],
};

export const STAT_KEYS = ["hp", "attack", "defense", "special-attack", "special-defense", "speed"];
export const STAT_LABELS = { hp: "HP", attack: "Atk", defense: "Def", "special-attack": "SpA", "special-defense": "SpD", speed: "Spe" };
export const NATURES = [
  ["Hardy"], ["Lonely", "attack", "defense"], ["Brave", "attack", "speed"],
  ["Adamant", "attack", "special-attack"], ["Naughty", "attack", "special-defense"],
  ["Bold", "defense", "attack"], ["Docile"], ["Relaxed", "defense", "speed"],
  ["Impish", "defense", "special-attack"], ["Lax", "defense", "special-defense"],
  ["Timid", "speed", "attack"], ["Hasty", "speed", "defense"], ["Serious"],
  ["Jolly", "speed", "special-attack"], ["Naive", "speed", "special-defense"],
  ["Modest", "special-attack", "attack"], ["Mild", "special-attack", "defense"],
  ["Quiet", "special-attack", "speed"], ["Bashful"], ["Rash", "special-attack", "special-defense"],
  ["Calm", "special-defense", "attack"], ["Gentle", "special-defense", "defense"],
  ["Sassy", "special-defense", "speed"], ["Careful", "special-defense", "special-attack"],
  ["Quirky"],
];

const NATURE_MAP = new Map(NATURES.map(([name, up, down]) => [name.toLowerCase(), { up, down }]));
const TYPE_CHART = {
  normal: { weak: [], resist: ["rock", "steel"], immune: ["ghost"] },
  fire: { weak: ["grass", "ice", "bug", "steel"], resist: ["fire", "water", "rock", "dragon"] },
  water: { weak: ["fire", "ground", "rock"], resist: ["water", "grass", "dragon"] },
  electric: { weak: ["water", "flying"], resist: ["electric", "grass", "dragon"], immune: ["ground"] },
  grass: { weak: ["water", "ground", "rock"], resist: ["flying", "poison", "bug", "steel", "fire", "grass", "dragon"] },
  ice: { weak: ["grass", "ground", "flying", "dragon"], resist: ["fire", "water", "ice", "steel"] },
  fighting: { weak: ["normal", "rock", "steel", "ice", "dark"], resist: ["flying", "poison", "bug", "psychic", "fairy"], immune: ["ghost"] },
  poison: { weak: ["grass", "fairy"], resist: ["poison", "ground", "rock", "ghost"], immune: ["steel"] },
  ground: { weak: ["fire", "electric", "poison", "rock", "steel"], resist: ["bug", "grass"], immune: ["flying"] },
  flying: { weak: ["grass", "fighting", "bug"], resist: ["rock", "steel", "electric"] },
  psychic: { weak: ["fighting", "poison"], resist: ["psychic", "steel"], immune: ["dark"] },
  bug: { weak: ["grass", "psychic", "dark"], resist: ["fighting", "flying", "poison", "ghost", "steel", "fire", "fairy"] },
  rock: { weak: ["fire", "ice", "flying", "bug"], resist: ["fighting", "ground", "steel"] },
  ghost: { weak: ["ghost", "psychic"], resist: ["dark"], immune: ["normal"] },
  dragon: { weak: ["dragon"], resist: ["steel"], immune: ["fairy"] },
  dark: { weak: ["psychic", "ghost"], resist: ["fighting", "dark", "fairy"] },
  steel: { weak: ["ice", "rock", "fairy"], resist: ["fire", "water", "electric", "steel"] },
  fairy: { weak: ["fighting", "dragon", "dark"], resist: ["poison", "steel", "fire"] },
};

export function calculateStats(baseStats, member, level) {
  const nature = NATURE_MAP.get(member.nature) || {};
  return Object.fromEntries(STAT_KEYS.map((key) => {
    const base = baseStats[key] || 0;
    const iv = member.ivs[key] ?? 31;
    const ev = member.evs[key] ?? 0;
    let value;
    if (key === "hp") value = base === 1 ? 1 : Math.floor((2 * base + iv + Math.floor(ev / 4)) * level / 100) + level + 10;
    else {
      const core = Math.floor((2 * base + iv + Math.floor(ev / 4)) * level / 100) + 5;
      const modifier = nature.up === key ? 1.1 : nature.down === key ? 0.9 : 1;
      value = Math.floor(core * modifier);
    }
    return [key, value];
  }));
}

export function normalizeEvs(values) {
  let remaining = 510;
  return Object.fromEntries(STAT_KEYS.map((key) => {
    const requested = Math.min(252, Math.max(0, Math.floor(Number(values?.[key]) || 0)));
    const allowed = Math.min(requested, remaining);
    remaining -= allowed;
    return [key, allowed];
  }));
}

const HIDDEN_VARIANT_NAMES = new Set([
  'cramorant-gulping',
  'cramorant-gorging',
  'morpeko-hangry',
  'pumpkaboo-small',
  'pumpkaboo-large',
  'pumpkaboo-super',
  'gourgeist-small',
  'gourgeist-large',
  'gourgeist-super',
  'magearna-original',
  'squawkabilly-blue-plumage',
  'squawkabilly-yellow-plumage',
  'squawkabilly-white-plumage',
  'maushold-family-of-three',
  'tatsugiri-droopy',
  'tatsugiri-stretchy',
  'tatsugiri-curly-mega',
  'tatsugiri-droopy-mega',
  'tatsugiri-stretchy-mega',
  'dudunsparce-three-segment',
]);

export function isSpecialPokemon(data) {
  const name = String(data?.name || '').toLowerCase();
  const formName = String(data?.formName || '').toLowerCase();
  const text = `${name} ${formName}`;
  if (HIDDEN_VARIANT_NAMES.has(name)) return true;
  if (/^minior-(?!red(?:-meteor)?$).+/.test(name) || /^minior-red-meteor(?:-form)?$/.test(name)) return true;
  if (/^magearna-.*mega/.test(name)) return true;
  if (/^koraidon-/.test(name) && name !== 'koraidon') return true;
  if (/^miraidon-/.test(name) && name !== 'miraidon') return true;
  if (name.startsWith('pikachu-')) return true;
  if (/(^|-)starter($|-)/.test(name)) return true;
  if (/(^|-)totem($|-)/.test(name)) return true;
  if (/(^|-)cap($|-)/.test(name)) return true;
  if (name === 'greninja-ash' || name === 'floette-eternal') return true;
  if (name === 'meloetta-pirouette' || name === 'keldeo-resolute' || name === 'zarude-dada') return false;
  if (/(^|-)gmax($|-)/.test(name)) return true;
  if (text.includes('cosplay') || text.includes('world cap')) return true;
  return false;
}

export function matchesDexFilter(data, key, rawFilter) {
  if (rawFilter && typeof rawFilter === "object" && !Array.isArray(rawFilter)) {
    const values = dexFilterValues(data, key).map((value) => String(value ?? "").trim()).filter(Boolean);
    const operator = rawFilter.operator || "contains";
    if (operator === "isBlank") return values.length === 0;
    if (operator === "isNotBlank") return values.length > 0;

    const selectedValues = (rawFilter.selectedValues || []).map((value) => String(value).toLowerCase());
    if (selectedValues.length) return values.some((value) => selectedValues.includes(value.toLowerCase()));

    const filter = String(rawFilter.value ?? "").trim().toLowerCase();
    if (!filter) return true;
    if (NUMERIC_FILTER_KEYS.has(key)) {
      const value = Number(dexFilterValues(data, key)[0]);
      if (!Number.isFinite(value)) return false;
      if (operator === "between") {
        const second = Number(rawFilter.valueTo);
        return Number.isFinite(second) && value >= Math.min(Number(filter), second) && value <= Math.max(Number(filter), second);
      }
      const target = Number(filter);
      if (!Number.isFinite(target)) return false;
      if (operator === "greaterThan") return value > target;
      if (operator === "greaterOrEqual") return value >= target;
      if (operator === "lessThan") return value < target;
      if (operator === "lessOrEqual") return value <= target;
      return value === target;
    }

    const normalizedFilter = normalizeDexSearchText(filter);
    const normalizedValues = values.map(normalizeDexSearchText);
    if (operator === "notContains") return normalizedValues.every((value) => !value.includes(normalizedFilter));
    if (operator === "equals") return normalizedValues.some((value) => value === normalizedFilter);
    if (operator === "notEquals") return normalizedValues.every((value) => value !== normalizedFilter);
    return normalizedValues.some((value) => value.includes(normalizedFilter));
  }

  const filter = String(rawFilter).trim().toLowerCase();
  if (!filter) return true;
  if (NUMERIC_FILTER_KEYS.has(key)) {
    const value = dexFilterValues(data, key)[0];
    return numericFilterMatches(value, filter);
  }
  const values = dexFilterValues(data, key);
  const filters = filter.split(",").map(normalizeDexSearchText).filter(Boolean);
  return values.some((value) => filters.some((part) => normalizeDexSearchText(value).includes(part)));
}

function normalizeDexSearchText(value) {
  return String(value ?? "").trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
}

const NUMERIC_FILTER_KEYS = new Set([
  ...STAT_KEYS, "id", "bst", "weight", "height", "generation", "evolutionStage",
]);

function dexFilterValues(data, key) {
  if (NUMERIC_FILTER_KEYS.has(key)) {
    const value = key === "id" ? data.speciesId
      : key === "bst" ? Object.values(data.stats).reduce((sum, stat) => sum + stat, 0)
        : key === "weight" || key === "height" ? data[key] / 10
          : data[key] ?? data.stats[key];
    return [value];
  }
  return {
    name: [data.name],
    types: data.types,
    abilities: data.abilities.map((ability) => ability.name),
    isMega: [data.isMega ? "yes" : "no"],
    category: [data.category],
    region: [data.region, data.formName].filter(Boolean),
    eggGroups: data.eggGroups,
    previousEvolution: [data.previousEvolution],
    evolvesInto: data.evolvesInto,
    moves: data.moves.map((move) => move.name),
  }[key] || [];
}

function numericFilterMatches(value, filter) {
  const match = filter.match(/^(>=|<=|>|<|=)?\s*(-?\d+(?:\.\d+)?)(?:\s*-\s*(-?\d+(?:\.\d+)?))?$/);
  if (!match) return String(value).includes(filter);
  const [, operator, firstText, secondText] = match;
  const first = Number(firstText);
  if (secondText !== undefined) return value >= Math.min(first, Number(secondText)) && value <= Math.max(first, Number(secondText));
  if (operator === ">") return value > first;
  if (operator === ">=") return value >= first;
  if (operator === "<") return value < first;
  if (operator === "<=") return value <= first;
  return value === first;
}

export function typeEffectiveness(attackType, defendingTypes) {
  const chart = TYPE_CHART[attackType];
  if (!chart) throw new RangeError(`Unknown attacking type: ${attackType}`);
  return defendingTypes.reduce((multiplier, type) => {
    if (!TYPE_CHART[type]) throw new RangeError(`Unknown defending type: ${type}`);
    if (chart.immune?.includes(type)) return multiplier * 0;
    if (chart.weak.includes(type)) return multiplier * 2;
    if (chart.resist.includes(type)) return multiplier * 0.5;
    return multiplier;
  }, 1);
}

export function generationForId(id) {
  for (const [generation, [min, max]] of Object.entries(GEN_RANGES)) {
    if (id >= min && id <= max) return Number(generation);
  }
  return 9;
}

export function speciesIdFromUrl(url) {
  return Number(String(url).match(/\/pokemon-species\/(\d+)\/?$/)?.[1] || 0);
}

export function matchesPokemonFormRule(name, rule) {
  const pokemonName = String(name || "").trim().toLowerCase().replace(/\s+/g, "-");
  const ruleName = String(rule || "").trim().toLowerCase().replace(/\s+/g, "-");
  return pokemonName === ruleName
    || pokemonName === `${ruleName}-mega`
    || pokemonName.startsWith(`${ruleName}-mega-`);
}

export function isPokemonIncludedBySpeciesRules(name, rules = [], mode = "blacklist") {
  const isListed = rules.some((rule) => matchesPokemonFormRule(name, rule));
  return mode === "whitelist" ? isListed : !isListed;
}

const MEGA_STONE_STEMS = {
  abomasnow: "abomasite", alakazam: "alakazite", altaria: "altarianite", audino: "audinite",
  banette: "banettite", blastoise: "blastoisinite", diancie: "diancite", glalie: "glalitite",
  garchomp: "garchompite", gallade: "galladite", heracross: "heracronite", houndoom: "houndoominite",
  lopunny: "lopunnite", lucario: "lucarionite", manectric: "manectite", mewtwo: "mewtwonite",
  raichu: "raichunite", salamence: "salamencite", sableye: "sablenite", sceptile: "sceptilite",
  sharpedo: "sharpedonite", slowbro: "slowbronite",
};

export function megaStoneForPokemon(name) {
  const match = String(name || "").toLowerCase().match(/^(.+?)(?:-(?:alola|galar|hisui|paldea))?-mega(?:-([xyz]))?$/);
  if (!match || match[1] === "rayquaza") return "";
  const baseName = match[1];
  const stem = MEGA_STONE_STEMS[baseName] || `${baseName.replace(/e$/, "")}ite`;
  return match[2] ? `${stem}-${match[2]}` : stem;
}

export function getMovesForVersion(moves, version) {
  const found = new Map();
  for (const move of moves || []) {
    const versions = (move.version_group_details || [])
      .filter((entry) => version === "national-dex" || entry.version_group.name === version)
      .map((entry) => ({
        method: entry.move_learn_method.name,
        level: entry.level_learned_at,
      }));
    if (versions.length) found.set(move.move.name, { name: move.move.name, url: move.move.url, versions });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}
