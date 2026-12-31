import test from "node:test";
import assert from "node:assert/strict";
import { calculateStats, generationForId, getMovesForVersion, isPokemonIncludedBySpeciesRules, isSpecialPokemon, matchesDexFilter, matchesPokemonFormRule, megaStoneForPokemon, normalizeEvs, speciesIdFromUrl, typeEffectiveness } from "../domain.mjs";
import { createTeamMember, formatShowdownSet, parseShowdownTeam } from "../team-format.mjs";

test("calculates modern level-50 stats and applies nature only to non-HP stats", () => {
  const baseStats = {
    hp: 100, attack: 100, defense: 100,
    "special-attack": 100, "special-defense": 100, speed: 100,
  };
  const member = {
    nature: "adamant",
    evs: { hp: 0, attack: 0, defense: 0, "special-attack": 0, "special-defense": 0, speed: 0 },
    ivs: { hp: 31, attack: 31, defense: 31, "special-attack": 31, "special-defense": 31, speed: 31 },
  };

  const stats = calculateStats(baseStats, member, 50);
  assert.equal(stats.hp, 175);
  assert.equal(stats.attack, 132);
  assert.equal(stats["special-attack"], 108);
  assert.equal(stats.speed, 120);
});

test("applies EVs in quarter-point increments before level scaling", () => {
  const stats = calculateStats(
    { hp: 80, attack: 80, defense: 80, "special-attack": 80, "special-defense": 80, speed: 80 },
    { nature: "hardy", evs: { attack: 252 }, ivs: { attack: 31 } },
    100,
  );
  assert.equal(stats.attack, 259);
});

test("keeps Shedinja at 1 HP", () => {
  const stats = calculateStats(
    { hp: 1, attack: 90, defense: 45, "special-attack": 30, "special-defense": 30, speed: 40 },
    { nature: "hardy", evs: {}, ivs: {} },
    100,
  );
  assert.equal(stats.hp, 1);
});

test("enforces 252 per stat and a 510 total EV budget", () => {
  const evs = normalizeEvs({
    hp: 300, attack: 252, defense: 252, "special-attack": 252,
    "special-defense": 252, speed: 252,
  });
  assert.equal(evs.hp, 252);
  assert.equal(Object.values(evs).reduce((sum, value) => sum + value, 0), 510);
  assert.equal(evs.attack, 252);
  assert.equal(evs.defense, 6);
});

test("multi-value dex filters use any-match semantics and numeric ranges", () => {
  const pikachu = {
    speciesId: 25,
    types: ["electric"],
    abilities: [{ name: "static" }, { name: "lightning-rod" }],
    stats: { hp: 35, attack: 55, defense: 40, "special-attack": 50, "special-defense": 50, speed: 90 },
    isMega: false,
    category: "Standard",
    region: "",
    formName: "Default",
    eggGroups: ["field", "fairy"],
    generation: 1,
    evolutionStage: 2,
    previousEvolution: "pichu",
    evolvesInto: ["raichu"],
    moves: [{ name: "thunderbolt" }, { name: "weather-ball" }],
  };
  assert.equal(matchesDexFilter(pikachu, "types", "fire, electric"), true);
  assert.equal(matchesDexFilter(pikachu, "abilities", "levitate, lightning"), true);
  assert.equal(matchesDexFilter(pikachu, "speed", ">=90"), true);
  assert.equal(matchesDexFilter(pikachu, "bst", "300-330"), true);
  assert.equal(matchesDexFilter(pikachu, "moves", "thunder, ice"), true);
  assert.equal(matchesDexFilter(pikachu, "moves", { operator: "contains", value: "Weather Ball" }), true);
  assert.equal(matchesDexFilter(pikachu, "moves", "Weather Ball"), true);
  assert.equal(matchesDexFilter(pikachu, "eggGroups", "monster"), false);
  assert.equal(matchesDexFilter(pikachu, "types", { selectedValues: ["electric"] }), true);
  assert.equal(matchesDexFilter(pikachu, "abilities", { selectedValues: ["static"] }), true);
  assert.equal(matchesDexFilter(pikachu, "speed", { operator: "greaterOrEqual", value: "90" }), true);
  assert.equal(matchesDexFilter(pikachu, "speed", { operator: "between", value: "80", valueTo: "100" }), true);
  assert.equal(matchesDexFilter(pikachu, "speed", { operator: "between", value: "91", valueTo: "100" }), false);
  assert.equal(matchesDexFilter(pikachu, "previousEvolution", { operator: "isNotBlank" }), true);
  assert.equal(matchesDexFilter(pikachu, "evolvesInto", { operator: "isBlank" }), false);
  assert.equal(matchesDexFilter({ ...pikachu, previousEvolution: "", evolvesInto: [] }, "previousEvolution", { operator: "isBlank" }), true);
});

test("combines dual-type weaknesses, resistances, and immunities", () => {
  assert.equal(typeEffectiveness("fire", ["grass", "steel"]), 4);
  assert.equal(typeEffectiveness("water", ["grass", "dragon"]), 0.25);
  assert.equal(typeEffectiveness("normal", ["ghost"]), 0);
  assert.equal(typeEffectiveness("electric", ["water", "flying"]), 4);
});

test("maps National Dex numbers to generations", () => {
  assert.equal(generationForId(1), 1);
  assert.equal(generationForId(905), 8);
  assert.equal(generationForId(906), 9);
});

test("parses PokéAPI species URLs separately from Pokémon form URLs", () => {
  assert.equal(speciesIdFromUrl("https://pokeapi.co/api/v2/pokemon-species/132/"), 132);
  assert.equal(speciesIdFromUrl("https://pokeapi.co/api/v2/pokemon/10091/"), 0);
});

test("species rules include Mega forms without crossing into regional forms", () => {
  assert.equal(matchesPokemonFormRule("charizard", "charizard"), true);
  assert.equal(matchesPokemonFormRule("charizard-mega-x", "charizard"), true);
  assert.equal(matchesPokemonFormRule("charizard-mega-y", "charizard"), true);
  assert.equal(matchesPokemonFormRule("charizard-alola", "charizard"), false);
  assert.equal(matchesPokemonFormRule("raichu-alola", "raichu-alola"), true);
  assert.equal(matchesPokemonFormRule("raichu", "raichu-alola"), false);
  assert.equal(matchesPokemonFormRule("raichu-mega-y", "raichu-alola"), false);
  assert.equal(isPokemonIncludedBySpeciesRules("charizard-mega-x", ["charizard"], "blacklist"), false);
  assert.equal(isPokemonIncludedBySpeciesRules("charizard-alola", ["charizard"], "blacklist"), true);
  assert.equal(isPokemonIncludedBySpeciesRules("raichu-alola", ["raichu-alola"], "whitelist"), true);
  assert.equal(isPokemonIncludedBySpeciesRules("raichu", ["raichu-alola"], "whitelist"), false);
  assert.equal(isPokemonIncludedBySpeciesRules("pikachu", [], "blacklist"), true);
  assert.equal(isPokemonIncludedBySpeciesRules("pikachu", [], "whitelist"), false);
});

test("chooses Mega Stones for base Mega forms and X/Y/Z variants", () => {
  assert.equal(megaStoneForPokemon("charizard-mega-x"), "charizardite-x");
  assert.equal(megaStoneForPokemon("charizard-mega-y"), "charizardite-y");
  assert.equal(megaStoneForPokemon("sceptile-mega"), "sceptilite");
  assert.equal(megaStoneForPokemon("raichu-mega-y"), "raichunite-y");
  assert.equal(megaStoneForPokemon("garchomp-mega-z"), "garchompite-z");
  assert.equal(megaStoneForPokemon("rayquaza-mega"), "");
  assert.equal(megaStoneForPokemon("charizard"), "");
  assert.equal(createTeamMember(6, { name: "charizard-mega-x" }).item, "charizardite-x");
});

test("round-trips a Showdown team set including form, item, stats, nature, and moves", () => {
  const catalog = [{ id: 101, name: "indeedee-female", abilities: [{ name: "psychic-surge" }] }];
  const member = createTeamMember(101, catalog[0], 50);
  member.item = "sitrus-berry";
  member.level = 72;
  member.nature = "timid";
  member.evs = { hp: 4, attack: 0, defense: 0, "special-attack": 252, "special-defense": 0, speed: 252 };
  member.ivs = { hp: 31, attack: 0, defense: 31, "special-attack": 31, "special-defense": 31, speed: 31 };
  member.moves = ["psychic", "follow-me", "helping-hand", "protect"];

  const exported = formatShowdownSet(member, catalog[0].name, member.level);
  const [imported] = parseShowdownTeam(exported, catalog);
  assert.match(exported, /^Indeedee-F @ Sitrus Berry/m);
  assert.equal(imported.id, 101);
  assert.equal(imported.item, "sitrus-berry");
  assert.equal(imported.level, 72);
  assert.equal(imported.ability, "psychic-surge");
  assert.equal(imported.nature, "timid");
  assert.equal(imported.evs.hp, 4);
  assert.equal(imported.evs["special-attack"], 252);
  assert.equal(imported.ivs.attack, 0);
  assert.deepEqual(imported.moves, ["psychic", "follow-me", "helping-hand", "protect"]);
});

test("returns learnset entries for the selected version group or all groups in National Dex", () => {
  const moves = [
    {
      move: { name: "thunderbolt", url: "move/1" },
      version_group_details: [
        { version_group: { name: "red-blue" }, move_learn_method: { name: "machine" }, level_learned_at: 0 },
        { version_group: { name: "scarlet-violet" }, move_learn_method: { name: "machine" }, level_learned_at: 0 },
      ],
    },
    {
      move: { name: "quick-attack", url: "move/2" },
      version_group_details: [
        { version_group: { name: "scarlet-violet" }, move_learn_method: { name: "level-up" }, level_learned_at: 1 },
      ],
    },
  ];

  assert.deepEqual(getMovesForVersion(moves, "red-blue").map((move) => move.name), ["thunderbolt"]);
  assert.deepEqual(getMovesForVersion(moves, "scarlet-violet").map((move) => move.name), ["quick-attack", "thunderbolt"]);
  assert.deepEqual(getMovesForVersion(moves, "national-dex").map((move) => move.name), ["quick-attack", "thunderbolt"]);
});

test("flags special/costume and duplicate variant forms for hiding", () => {
  assert.equal(isSpecialPokemon({ name: "cramorant" }), false);
  assert.equal(isSpecialPokemon({ name: "cramorant-gulping" }), true);
  assert.equal(isSpecialPokemon({ name: "cramorant-gorging" }), true);
  assert.equal(isSpecialPokemon({ name: "morpeko" }), false);
  assert.equal(isSpecialPokemon({ name: "morpeko-hangry" }), true);
  assert.equal(isSpecialPokemon({ name: "pumpkaboo-average" }), false);
  assert.equal(isSpecialPokemon({ name: "pumpkaboo-super" }), true);
  assert.equal(isSpecialPokemon({ name: "gourgeist-average" }), false);
  assert.equal(isSpecialPokemon({ name: "gourgeist-small" }), true);
  assert.equal(isSpecialPokemon({ name: "minior-red" }), false);
  assert.equal(isSpecialPokemon({ name: "minior-red-meteor" }), true);
  assert.equal(isSpecialPokemon({ name: "minior-blue" }), true);
  assert.equal(isSpecialPokemon({ name: "magearna-original" }), true);
  assert.equal(isSpecialPokemon({ name: "magearna-mega" }), true);
  assert.equal(isSpecialPokemon({ name: "pikachu-rock-star" }), true);
  assert.equal(isSpecialPokemon({ name: "pikachu-original-cap" }), true);
  assert.equal(isSpecialPokemon({ name: "greninja-ash" }), true);
  assert.equal(isSpecialPokemon({ name: "squawkabilly-blue-plumage" }), true);
  assert.equal(isSpecialPokemon({ name: "squawkabilly-green-plumage" }), false);
  assert.equal(isSpecialPokemon({ name: "maushold-family-of-three" }), true);
  assert.equal(isSpecialPokemon({ name: "maushold-family-of-four" }), false);
  assert.equal(isSpecialPokemon({ name: "tatsugiri-droopy" }), true);
  assert.equal(isSpecialPokemon({ name: "tatsugiri-curly" }), false);
  assert.equal(isSpecialPokemon({ name: "tatsugiri-droopy-mega" }), true);
  assert.equal(isSpecialPokemon({ name: "dudunsparce-three-segment" }), true);
  assert.equal(isSpecialPokemon({ name: "dudunsparce-two-segment" }), false);
  assert.equal(isSpecialPokemon({ name: "koraidon-limited-build" }), true);
  assert.equal(isSpecialPokemon({ name: "koraidon" }), false);
  assert.equal(isSpecialPokemon({ name: "miraidon-glide-mode" }), true);
  assert.equal(isSpecialPokemon({ name: "miraidon" }), false);
});
