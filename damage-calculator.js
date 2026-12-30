import { calculate, Field, Generations, Move, Pokemon, toID } from "@smogon/calc";
import { TYPE_COLORS } from "./domain.mjs";

const STAT_KEYS = ["hp", "atk", "def", "spa", "spd", "spe"];
const STAT_LABELS = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };
const STAGE_STATS = ["atk", "def", "spa", "spd", "spe"];
const VERSION_GENERATIONS = {
  "red-blue": 1, "gold-silver": 2, "ruby-sapphire": 3, "diamond-pearl": 4,
  "black-white": 5, "x-y": 6, "sun-moon": 7, "sword-shield": 8, "scarlet-violet": 9,
};
const GENERATION_LABELS = ["Red / Blue", "Gold / Silver", "Ruby / Sapphire", "Diamond / Pearl", "Black / White", "X / Y", "Sun / Moon", "Sword / Shield", "Scarlet / Violet"];
const STATUS_OPTIONS = [["", "Healthy"], ["brn", "Burned"], ["par", "Paralyzed"], ["psn", "Poisoned"], ["tox", "Badly poisoned"], ["slp", "Asleep"], ["frz", "Frozen"]];
const TERRAIN_OPTIONS = ["", "Electric", "Grassy", "Psychic", "Misty"];
const WEATHER_OPTIONS = ["", "Sun", "Rain", "Sand", "Hail", "Snow", "Harsh Sunshine", "Heavy Rain", "Strong Winds"];
const TYPE_OPTIONS = ["", "Normal", "Fire", "Water", "Electric", "Grass", "Ice", "Fighting", "Poison", "Ground", "Flying", "Psychic", "Bug", "Rock", "Ghost", "Dragon", "Dark", "Steel", "Fairy", "Stellar"];
const SIDE_FIELD_CONTROLS = [
  ["isSR", "Stealth Rock", "check"], ["steelsurge", "G-Max Steelsurge", "check"],
  ["vinelash", "Vine Lash", "check"], ["wildfire", "Wildfire", "check"],
  ["cannonade", "Cannonade", "check"], ["volcalith", "Volcalith", "check"],
  ["spikes", "Spikes layers", "number"], ["isReflect", "Reflect", "check"],
  ["isLightScreen", "Light Screen", "check"], ["isProtected", "Protect", "check"],
  ["isSeeded", "Leech Seed", "check"], ["isNightmared", "Nightmare", "check"],
  ["isSaltCured", "Salt Cure", "check"], ["isForesight", "Foresight / Odor Sleuth", "check"],
  ["isCharge", "Charge", "check"], ["isTailwind", "Tailwind", "check"],
  ["isHelpingHand", "Helping Hand", "check"], ["isFlowerGift", "Flower Gift", "check"],
  ["isPowerTrick", "Power Trick", "check"], ["isFriendGuard", "Friend Guard", "check"],
  ["isAuroraVeil", "Aurora Veil", "check"], ["isBattery", "Battery", "check"],
  ["isPowerSpot", "Power Spot", "check"], ["isSteelySpirit", "Steely Spirit", "check"],
  ["isSwitching", "Switching", "switch"],
];
const STAT_ABBREVIATIONS = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };
const state = {
  context: { teams: [], activeTeamId: "", version: "scarlet-violet" },
  attackerPreset: "",
  defenderPreset: "",
  activeMoveSide: "attacker",
  attackerMove: "",
  generationManuallyChanged: false,
  renderTimer: 0,
  initialized: false,
};

const $ = (selector, root = document) => root.querySelector(selector);
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const titleCase = (value) => String(value || "").replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

function sets() {
  return state.context.teams.flatMap((team) => (team.team || []).map((member, index) => ({ team, member, index })));
}

function presetKey(team, index) {
  return `${team.id}::${index}`;
}

function getPreset(key) {
  const separator = String(key || "").lastIndexOf("::");
  if (separator < 0) return null;
  const teamId = key.slice(0, separator);
  const index = Number(key.slice(separator + 2));
  const team = state.context.teams.find((entry) => entry.id === teamId);
  const member = team?.team?.[index];
  return team && member ? { team, member, index } : null;
}

function getPresetName(preset) {
  return preset?.member.name || `Pokémon ${preset?.member.id ?? ""}`;
}

function currentLevel(preset) {
  return preset.team.sharedLevel === false ? preset.member.level : preset.team.teamLevel;
}

function levelForSide(preset, side) {
  const fallback = currentLevel(preset);
  const input = document.querySelector("#damage-" + side + "-level-override");
  if (!input?.value) return fallback;
  const level = Number(input.value);
  if (!Number.isInteger(level) || level < 1 || level > 100) throw new Error((side === "attacker" ? "Pokémon 1" : "Pokémon 2") + " level must be between 1 and 100.");
  return level;
}

function presetLabel(preset) {
  const versionLabel = GENERATION_LABELS[(VERSION_GENERATIONS[preset.team.version] || 9) - 1];
  return `${preset.team.name || "Untitled team"} · ${titleCase(getPresetName(preset))} · Gen ${VERSION_GENERATIONS[preset.team.version] || 9} (${versionLabel})`;
}

function currentGeneration() {
  return Math.min(9, Math.max(1, Number($("#damage-generation")?.value) || VERSION_GENERATIONS[state.context.version] || 9));
}

function spreadToCalc(spread = {}) {
  return Object.fromEntries(STAT_KEYS.map((key) => [key, Number(spread[key] ?? spread[({ atk: "attack", def: "defense", spa: "special-attack", spd: "special-defense", spe: "speed" })[key]] ?? (key === "hp" ? 31 : 31))]));
}

function evsToCalc(spread = {}) {
  return Object.fromEntries(STAT_KEYS.map((key) => [key, Number(spread[key] ?? spread[({ atk: "attack", def: "defense", spa: "special-attack", spd: "special-defense", spe: "speed" })[key]] ?? 0)]));
}

function getBoosts(side) {
  const sideName = side === "attacker" ? "Pokémon 1" : "Pokémon 2";
  const allStats = document.querySelector("#damage-" + side + "-all-stats")?.checked;
  return Object.fromEntries(STAGE_STATS.map((key) => {
    const value = Number($(`[data-damage-boost-side="${side}"][data-damage-boost-stat="${key}"]`)?.value || 0);
    if (!Number.isInteger(value) || value < -6 || value > 6) throw new Error(`${sideName} ${STAT_LABELS[key]} stage must be between -6 and 6.`);
    return [key, allStats ? 1 : value];
  }));
}

function readInteger(selector, label, min, max) {
  const value = Number($(selector)?.value);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${label} must be between ${min} and ${max}.`);
  return value;
}

function createPokemonWithCurrentHP(gen, name, options, side) {
  const percent = readInteger(`#damage-${side}-hp`, `${side === "attacker" ? "Pokémon 1" : "Pokémon 2"} HP`, 1, 100);
  const pokemon = new Pokemon(gen, name, options);
  if (percent === 100) return pokemon;
  const curHP = Math.max(1, Math.floor(pokemon.maxHP(true) * percent / 100));
  return new Pokemon(gen, name, { ...options, curHP });
}

function selectMarkup(options, value = "") {
  return options.map(([optionValue, label]) => `<option value="${escapeHTML(optionValue)}" ${optionValue === value ? "selected" : ""}>${escapeHTML(label)}</option>`).join("");
}

function renderPresets(side, selectNewPreset = false) {
  const element = $(`#damage-${side}-preset`);
  if (!element) return;
  const previous = side === "attacker" ? state.attackerPreset : state.defenderPreset;
  const allSets = sets();
  const options = side === "defender" ? [["custom", "Custom Pokémon (default stats)"]] : [];
  for (const { team, index, member } of allSets) {
    options.push([presetKey(team, index), presetLabel({ team, index, member })]);
  }
  let next = previous;
  if (!options.some(([value]) => value === next)) {
    const activePreset = allSets.find(({ team }) => team.id === state.context.activeTeamId);
    if (side === "attacker") next = activePreset ? presetKey(activePreset.team, activePreset.index) : allSets[0] ? presetKey(allSets[0].team, allSets[0].index) : "";
    else {
      const attacker = getPreset(state.attackerPreset);
      const otherPreset = allSets.find((entry) => !attacker || presetKey(entry.team, entry.index) !== state.attackerPreset);
      next = otherPreset ? presetKey(otherPreset.team, otherPreset.index) : "custom";
    }
  }
  if (side === "defender" && selectNewPreset && previous === "custom") next = previous;
  element.innerHTML = options.map(([value, label]) => `<option value="${escapeHTML(value)}">${escapeHTML(label)}</option>`).join("");
  element.value = next;
  if (side === "attacker") state.attackerPreset = next;
  else state.defenderPreset = next;
  syncPresetPanel(side, selectNewPreset);
}

function describePreset(preset, side) {
  if (!preset) return "";
  const member = preset.member;
  const nature = titleCase(member.nature || "hardy");
  let level = currentLevel(preset);
  try { level = levelForSide(preset, side); } catch {}
  const fields = [
    ["Level", `Lv. ${level}`],
    ["Nature", nature],
    ["Ability", titleCase(member.ability || "No ability")],
    ["Item", member.item ? titleCase(member.item) : "No item"],
  ];
  return fields.map(([label, value]) => `<span class="damage-set-meta"><span class="damage-set-meta-label">${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong></span>`).join("");
}

function renderPresetStats(preset, side) {
  if (!preset) return "";
  try {
    const gen = Generations.get(currentGeneration());
    const name = titleCase(getPresetName(preset));
    const species = gen.species.get(toID(name));
    const evs = evsToCalc(preset.member.evs);
    const ivs = spreadToCalc(preset.member.ivs);
    const pokemon = new Pokemon(gen, name, {
      level: levelForSide(preset, side),
      nature: titleCase(preset.member.nature || "hardy"),
      ability: preset.member.ability ? titleCase(preset.member.ability) : undefined,
      item: preset.member.item ? titleCase(preset.member.item) : undefined,
      evs,
      ivs,
    });
    return '<div class="damage-set-stat-row damage-set-stat-head"><span></span><span>Base</span><span>IV</span><span>EV</span><span>Stat</span></div>' + STAT_KEYS.map((key) => '<div class="damage-set-stat-row"><strong>' + STAT_LABELS[key] + '</strong><span>' + (species?.baseStats?.[key] ?? "—") + '</span><span>' + ivs[key] + '</span><span>' + evs[key] + '</span><strong>' + pokemon.stats[key] + '</strong></div>').join("");
  } catch {
    return '<p class="damage-stat-error">Stats unavailable for this generation or level.</p>';
  }
}

function movePreview(side, moveName, gen) {
  try {
    const sourceSide = side;
    const targetSide = side === "attacker" ? "defender" : "attacker";
    const sourcePreset = getPreset(sourceSide === "attacker" ? state.attackerPreset : state.defenderPreset);
    const targetKey = targetSide === "attacker" ? state.attackerPreset : state.defenderPreset;
    const targetPreset = getPreset(targetKey);
    if (!sourcePreset) return "";
    const attacker = presetPokemon(gen, sourcePreset, sourceSide);
    const defender = targetPreset ? presetPokemon(gen, targetPreset, targetSide) : customDefender(gen);
    const moveMode = $("#damage-move-mode").value;
    const move = new Move(gen, titleCase(moveName), {
      isCrit: $("#damage-critical").checked,
      isStellarFirstUse: $("#damage-stellar-first-use").checked,
      hits: readInteger("#damage-hits", "Move hits", 1, 10),
      timesUsed: readInteger("#damage-times-used", "Move times used", 0, 100) || undefined,
      timesUsedWithMetronome: readInteger("#damage-metronome-count", "Metronome count", 0, 10) || undefined,
      useZ: moveMode === "z",
      useMax: moveMode === "max",
      ability: attacker.ability,
      item: attacker.item,
      species: attacker.name,
    });
    const result = calculate(gen, attacker, defender, move, fieldForDamage(sourceSide));
    const [min, max] = result.range();
    const hp = defender.maxHP();
    return `${(min / hp * 100).toFixed(1).replace(/\.0$/, "")}–${(max / hp * 100).toFixed(1).replace(/\.0$/, "")}%`;
  } catch {
    return "—";
  }
}

function syncPresetPanel(side, resetMove = false) {
  const key = side === "attacker" ? state.attackerPreset : state.defenderPreset;
  const preset = getPreset(key);
  const summary = $(`#damage-${side}-summary`);
  const statTable = $(`#damage-${side}-stat-table`);
  const custom = $("#damage-custom-defender");
  if (side === "defender") {
    if (custom) custom.hidden = Boolean(preset);
    if (summary) {
      summary.hidden = !preset;
      summary.innerHTML = preset ? describePreset(preset, side) : "";
    }
  } else if (summary) {
    if (preset) summary.innerHTML = describePreset(preset, side);
    else summary.textContent = "Add a Pokémon to a saved team to use a set here.";
  }
  if (statTable) {
    statTable.hidden = !preset;
    statTable.innerHTML = preset ? renderPresetStats(preset, side) : "";
  }
  if (side === "attacker" && !state.generationManuallyChanged) {
    const generationSelect = $("#damage-generation");
    if (generationSelect && preset?.team.version && generationSelect.value !== preset.team.version) {
      generationSelect.value = preset.team.version;
      populateGenerationData();
    }
  }
  const moveChoices = $(`#damage-${side}-move-choices`);
  const moveHeading = $("#damage-" + side + "-moves-title");
  const moves = (preset?.member.moves || []).filter(Boolean);
  if (moveHeading) moveHeading.textContent = preset ? `${titleCase(getPresetName(preset))}'s Moves (select one to show detailed results)` : `Pokémon ${side === "attacker" ? "1" : "2"}'s Moves`;
  const selected = !resetMove && side === state.activeMoveSide && moves.includes(state.attackerMove) ? state.attackerMove : "";
  if (side === state.activeMoveSide && !selected) state.attackerMove = "";
  const gen = Generations.get(currentGeneration());
  if (moveChoices) moveChoices.innerHTML = moves.length
    ? moves.map((move) => {
      const detail = gen.moves.get(toID(move));
      const type = detail?.type;
      const moveInfo = `${detail?.category || "Move"}${detail?.basePower ? ` · ${detail.basePower} power` : ""}`;
      const preview = movePreview(side, move, gen);
      return `<button class="damage-move-choice ${selected === move ? "selected" : ""}" type="button" title="${escapeHTML(moveInfo)}" data-damage-move="${escapeHTML(move)}" data-damage-move-side="${side}" aria-pressed="${selected === move}">${type ? `<span class="type-pill" style="--type-color:${TYPE_COLORS[type.toLowerCase()] || "#8793a7"}">${escapeHTML(titleCase(type))}</span>` : ""}<strong>${escapeHTML(titleCase(move))}</strong><span class="damage-move-meta">${escapeHTML(moveInfo)}</span><span class="damage-move-preview">${escapeHTML(preview)}</span></button>`;
    }).join("")
    : '<p class="muted damage-no-moves">Choose a saved set with moves to make it Pokémon 1 for this calculation.</p>';
}

function populateGenerationData() {
  const gen = Generations.get(currentGeneration());
  const species = [...gen.species].map(({ name }) => name).sort((a, b) => a.localeCompare(b));
  const speciesList = $("#damage-species-options");
  if (speciesList) speciesList.innerHTML = species.map((name) => `<option value="${escapeHTML(name)}"></option>`).join("");
  const natureSelect = $("#damage-defender-nature");
  if (natureSelect) {
    const natures = [...gen.natures].map(({ name }) => titleCase(name)).sort((a, b) => a.localeCompare(b));
    const previousNature = natureSelect.value || "Hardy";
    natureSelect.innerHTML = natures.map((name) => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("");
    natureSelect.value = natures.includes(previousNature) ? previousNature : "Hardy";
  }
  const abilities = [...gen.abilities].map(({ name }) => name).sort((a, b) => a.localeCompare(b));
  const items = [...gen.items].map(({ name }) => name).sort((a, b) => a.localeCompare(b));
  const abilityList = $("#damage-ability-options");
  const itemList = $("#damage-item-options");
  if (abilityList) abilityList.innerHTML = abilities.map((name) => `<option value="${escapeHTML(name)}"></option>`).join("");
  if (itemList) itemList.innerHTML = items.map((name) => `<option value="${escapeHTML(name)}"></option>`).join("");
  for (const side of ["attacker", "defender"]) {
    const tera = $(`#damage-${side}-tera`);
    const dynamax = $(`#damage-${side}-dynamax`);
    if (tera) {
      tera.disabled = gen.num < 9;
      if (gen.num < 9) tera.value = "";
    }
    if (dynamax) {
      dynamax.disabled = gen.num < 8;
      if (gen.num < 8) dynamax.checked = false;
    }
    const gmax = document.querySelector("#damage-" + side + "-gmax");
    if (gmax) {
      gmax.disabled = gen.num < 8;
      if (gen.num < 8) gmax.checked = false;
    }
  }
  const moveMode = $("#damage-move-mode");
  const zMove = $("#damage-move-mode option[value='z']");
  const maxMove = $("#damage-move-mode option[value='max']");
  if (zMove) zMove.disabled = gen.num < 7;
  if (maxMove) maxMove.disabled = gen.num < 8;
  if (moveMode?.value === "z" && gen.num < 7 || moveMode?.value === "max" && gen.num < 8) moveMode.value = "normal";
}

function configureStaticControls() {
  const generation = $("#damage-generation");
  generation.innerHTML = Array.from({ length: 9 }, (_, index) => [index + 1, `Generation ${index + 1} · ${GENERATION_LABELS[index]}`])
    .map(([value, label]) => `<option value="${value}">${escapeHTML(label)}</option>`).join("");
  generation.value = VERSION_GENERATIONS[state.context.version] || 9;
  const typeOptions = [["", "Species type"], ...TYPE_OPTIONS.filter(Boolean).map((value) => [value, value])];
  for (const side of ["attacker", "defender"]) {
    document.querySelector("#damage-" + side + "-type1").innerHTML = selectMarkup(typeOptions);
    document.querySelector("#damage-" + side + "-type2").innerHTML = selectMarkup(typeOptions);
  }
  for (const side of ["attacker", "defender"]) {
    const sideName = side === "attacker" ? "Pokémon 1" : "Pokémon 2";
    $(`#damage-${side}-status`).innerHTML = selectMarkup(STATUS_OPTIONS);
    $(`#damage-${side}-tera`).innerHTML = selectMarkup(TYPE_OPTIONS.map((value) => [value, value || "No Tera type"]));
    $(`[data-damage-boosts="${side}"]`).innerHTML = STAGE_STATS.map((key) => `<label class="damage-boost-field"><span>${STAT_LABELS[key]}</span><input type="number" min="-6" max="6" step="1" value="0" data-damage-boost-side="${side}" data-damage-boost-stat="${key}" aria-label="${sideName} ${STAT_LABELS[key]} stage"></label>`).join("");
    $(`#damage-${side}-boosted-stat`).innerHTML = selectMarkup([["", "No ability boost"], ["auto", "Auto"], ...STAGE_STATS.map((key) => [key, STAT_LABELS[key]])]);
    $(`#damage-${side}-gender`).innerHTML = selectMarkup([["", "Species default"], ["M", "Male"], ["F", "Female"], ["N", "Genderless"]]);
  }
  $("#damage-weather").innerHTML = selectMarkup(WEATHER_OPTIONS.map((value) => [value, value || "No weather"]));
  $("#damage-terrain").innerHTML = selectMarkup(TERRAIN_OPTIONS.map((value) => [value, value || "No terrain"]));
  const fieldOptions = $("#damage-side-field-options");
  if (fieldOptions) {
    fieldOptions.innerHTML = ["attacker", "defender"].map((side) => {
      const pokemonLabel = side === "attacker" ? "Pokémon 1 side" : "Pokémon 2 side";
      const controls = SIDE_FIELD_CONTROLS.map(([key, label, type]) => {
        const name = 'data-field-side="' + side + '" data-field-key="' + key + '"';
        if (type === "number") return '<label class="damage-field"><span>' + escapeHTML(label) + '</span><input type="number" min="0" max="3" value="0" ' + name + '></label>';
        if (type === "switch") return '<label class="damage-field"><span>' + escapeHTML(label) + '</span><select ' + name + '><option value="">Not switching</option><option value="out">Switching out</option><option value="in">Switching in</option></select></label>';
        return '<label class="damage-check"><input type="checkbox" ' + name + '>' + escapeHTML(label) + '</label>';
      }).join("");
      return '<fieldset class="damage-side-field-group"><legend>' + escapeHTML(pokemonLabel) + '</legend><div>' + controls + '</div></fieldset>';
    }).join("");
  }
  const defenderEvs = $("#damage-defender-evs");
  const defenderIvs = $("#damage-defender-ivs");
  defenderEvs.innerHTML = STAT_KEYS.map((key) => `<label>${STAT_ABBREVIATIONS[key]}<input type="number" min="0" max="252" step="1" value="0" data-defender-ev="${key}" aria-label="Target ${STAT_LABELS[key]} EVs"></label>`).join("");
  defenderIvs.innerHTML = STAT_KEYS.map((key) => `<label>${STAT_ABBREVIATIONS[key]}<input type="number" min="0" max="31" step="1" value="31" data-defender-iv="${key}" aria-label="Target ${STAT_LABELS[key]} IVs"></label>`).join("");
}

function typeOverrides(gen, pokemonName, side) {
  const first = document.querySelector("#damage-" + side + "-type1").value;
  const second = document.querySelector("#damage-" + side + "-type2").value;
  if (!first && !second) return undefined;
  const originalTypes = gen.species.get(toID(pokemonName))?.types || [];
  return { types: [first || originalTypes[0], second || originalTypes[1]].filter(Boolean) };
}

function presetPokemon(gen, preset, side) {
  const member = preset.member;
  const prefix = `damage-${side}`;
  const teraType = $(`#${prefix}-tera`)?.value;
  const isDynamaxed = $(`#${prefix}-dynamax`).checked;
  const sideName = side === "attacker" ? "Pokémon 1" : "Pokémon 2";
  const dynamaxLevel = isDynamaxed ? readInteger(`#${prefix}-dynamax-level`, `${sideName} Dynamax level`, 0, 10) : undefined;
  const alliesFainted = readInteger(`#${prefix}-allies-fainted`, `${sideName} allies fainted`, 0, 6);
  const toxicCounter = readInteger(`#${prefix}-toxic-counter`, `${sideName} toxic counter`, 0, 15);
  const options = {
    level: levelForSide(preset, side),
    ability: member.ability ? titleCase(member.ability) : undefined,
    abilityOn: document.querySelector("#damage-" + side + "-ability-on").checked,
    item: member.item ? titleCase(member.item) : undefined,
    nature: titleCase(member.nature || "hardy"),
    evs: evsToCalc(member.evs),
    ivs: spreadToCalc(member.ivs),
    moves: (member.moves || []).filter(Boolean).map(titleCase),
    status: $(`#${prefix}-status`).value || undefined,
    teraType: teraType || undefined,
    boosts: getBoosts(side),
    isDynamaxed: isDynamaxed ? (document.querySelector("#damage-" + side + "-gmax").checked ? "gmax" : true) : undefined,
    dynamaxLevel,
    alliesFainted: alliesFainted || undefined,
    boostedStat: $(`#${prefix}-boosted-stat`).value || undefined,
    gender: $(`#${prefix}-gender`).value || undefined,
    toxicCounter: toxicCounter || undefined,
    overrides: typeOverrides(gen, getPresetName(preset), side),
  };
  return createPokemonWithCurrentHP(gen, titleCase(getPresetName(preset)), options, side);
}

function customDefender(gen) {
  const name = $("#damage-defender-name").value.trim();
  if (!name) throw new Error("Choose a target Pokémon.");
  const level = Number($("#damage-defender-level").value);
  if (!Number.isInteger(level) || level < 1 || level > 100) throw new Error("Target level must be between 1 and 100.");
  const species = gen.species.get(toID(name));
  if (!species) throw new Error(`Pokémon not found in Generation ${gen.num}: ${name}`);
  const evs = Object.fromEntries(STAT_KEYS.map((key) => [key, Number($(`[data-defender-ev="${key}"]`).value)]));
  const ivs = Object.fromEntries(STAT_KEYS.map((key) => [key, Number($(`[data-defender-iv="${key}"]`).value)]));
  for (const key of STAT_KEYS) {
    if (!Number.isInteger(evs[key]) || evs[key] < 0 || evs[key] > 252) throw new Error(`Target ${STAT_LABELS[key]} EVs must be between 0 and 252.`);
    if (!Number.isInteger(ivs[key]) || ivs[key] < 0 || ivs[key] > 31) throw new Error(`Target ${STAT_LABELS[key]} IVs must be between 0 and 31.`);
  }
  if (Object.values(evs).reduce((sum, value) => sum + value, 0) > 510) throw new Error("Target EVs cannot exceed 510 total.");
  const abilityText = $("#damage-defender-ability").value.trim();
  const itemText = $("#damage-defender-item").value.trim();
  if (abilityText && !gen.abilities.get(toID(abilityText))) throw new Error(`Ability not found in Generation ${gen.num}: ${abilityText}`);
  if (itemText && !gen.items.get(toID(itemText))) throw new Error(`Item not found in Generation ${gen.num}: ${itemText}`);
  const isDynamaxed = $("#damage-defender-dynamax").checked;
  const options = {
    level,
    nature: $("#damage-defender-nature").value || "Hardy",
    ability: abilityText || undefined,
    item: itemText || undefined,
    evs,
    ivs,
    status: $("#damage-defender-status").value || undefined,
    teraType: $("#damage-defender-tera").value || undefined,
    boosts: getBoosts("defender"),
    isDynamaxed: isDynamaxed ? ($("#damage-defender-gmax").checked ? "gmax" : true) : undefined,
    dynamaxLevel: isDynamaxed ? readInteger("#damage-defender-dynamax-level", "Target Pokémon Dynamax level", 0, 10) : undefined,
    abilityOn: $("#damage-defender-ability-on").checked,
    alliesFainted: readInteger("#damage-defender-allies-fainted", "Target Pokémon allies fainted", 0, 6) || undefined,
    boostedStat: $("#damage-defender-boosted-stat").value || undefined,
    gender: $("#damage-defender-gender").value || undefined,
    toxicCounter: readInteger("#damage-defender-toxic-counter", "Target Pokémon toxic counter", 0, 15) || undefined,
    overrides: typeOverrides(gen, species.name, "defender"),
  };
  return createPokemonWithCurrentHP(gen, species.name, options, "defender");
}

function fieldForDamage(attackerSide = "attacker") {
  const sideState = (side) => Object.fromEntries(SIDE_FIELD_CONTROLS.map(([key, , type]) => {
    const control = document.querySelector('[data-field-side="' + side + '"][data-field-key="' + key + '"]');
    if (type === "number") return [key, Math.max(0, Math.min(3, Number(control.value) || 0))];
    if (type === "switch") return [key, control.value || undefined];
    return [key, control.checked];
  }));
  return new Field({
    gameType: $("#damage-game-type").value,
    weather: $("#damage-weather").value || undefined,
    terrain: $("#damage-terrain").value || undefined,
    isGravity: $("#damage-gravity").checked,
    isMagicRoom: $("#damage-magic-room").checked,
    isWonderRoom: $("#damage-wonder-room").checked,
    isFairyAura: $("#damage-fairy-aura").checked,
    isDarkAura: $("#damage-dark-aura").checked,
    isAuraBreak: $("#damage-aura-break").checked,
    isBeadsOfRuin: $("#damage-beads-of-ruin").checked,
    isSwordOfRuin: $("#damage-sword-of-ruin").checked,
    isTabletsOfRuin: $("#damage-tablets-of-ruin").checked,
    isVesselOfRuin: $("#damage-vessel-of-ruin").checked,
    attackerSide: sideState(attackerSide),
    defenderSide: sideState(attackerSide === "attacker" ? "defender" : "attacker"),
  });
}

function calculateDamage() {
  const target = $("#damage-result");
  const attackerSide = state.activeMoveSide;
  const defenderSide = attackerSide === "attacker" ? "defender" : "attacker";
  const attackerKey = attackerSide === "attacker" ? state.attackerPreset : state.defenderPreset;
  const defenderKey = defenderSide === "attacker" ? state.attackerPreset : state.defenderPreset;
  const attackerPreset = getPreset(attackerKey);
  const defenderPreset = defenderKey === "custom" ? null : getPreset(defenderKey);
  const moveName = state.attackerMove;
  if (!attackerPreset || !moveName) {
    target.innerHTML = '<h2>Damage result</h2><p class="muted">Choose a move from Pokémon 1 or Pokémon 2 to calculate damage.</p>';
    return;
  }
  try {
    const gen = Generations.get(currentGeneration());
    if (!gen.moves.get(toID(moveName))) throw new Error(`Move not found in Generation ${gen.num}: ${titleCase(moveName)}`);
    const attacker = presetPokemon(gen, attackerPreset, attackerSide);
    const defender = defenderPreset
      ? presetPokemon(gen, defenderPreset, defenderSide)
      : defenderSide === "defender" ? customDefender(gen) : null;
    if (!defender) throw new Error("Pokémon 2 needs a saved set to attack Pokémon 1.");
    const moveMode = $("#damage-move-mode").value;
    const hits = Number($("#damage-hits").value);
    if (!Number.isInteger(hits) || hits < 1 || hits > 10) throw new Error("Move hits must be between 1 and 10.");
    const timesUsed = readInteger("#damage-times-used", "Move times used", 0, 100);
    const metronomeCount = readInteger("#damage-metronome-count", "Metronome count", 0, 10);
    const move = new Move(gen, titleCase(moveName), {
      isCrit: $("#damage-critical").checked,
      isStellarFirstUse: $("#damage-stellar-first-use").checked,
      hits,
      timesUsed: timesUsed || undefined,
      timesUsedWithMetronome: metronomeCount || undefined,
      useZ: moveMode === "z",
      useMax: moveMode === "max",
      ability: attacker.ability,
      item: attacker.item,
      species: attacker.name,
    });
    const result = calculate(gen, attacker, defender, move, fieldForDamage(attackerSide));
    const [min, max] = result.range();
    const maxHp = defender.maxHP();
    const minPercent = (min / maxHp * 100).toFixed(1).replace(/\.0$/, "");
    const maxPercent = (max / maxHp * 100).toFixed(1).replace(/\.0$/, "");
    const ko = result.kochance();
    const description = result.fullDesc();
    target.innerHTML = `<div class="damage-result-line"><span class="damage-result-cell damage-result-move"><span class="damage-result-label">Move</span><strong>${escapeHTML(titleCase(move.name))} · ${escapeHTML(titleCase(move.type))}</strong></span><span class="damage-result-cell"><span class="damage-result-label">Damage</span><strong class="damage-result-range">${min}–${max}</strong></span><span class="damage-result-cell"><span class="damage-result-label">Target HP</span><strong class="damage-result-percent">${minPercent}–${maxPercent}%</strong></span><span class="damage-result-cell"><span class="damage-result-label">Min roll</span><strong>${min}</strong></span><span class="damage-result-cell"><span class="damage-result-label">Max roll</span><strong>${max}</strong></span><span class="damage-result-cell damage-result-ko"><span class="damage-result-label">KO chance</span><strong class="damage-ko">${escapeHTML(ko.text || "Unavailable")}</strong></span></div><details class="damage-calculation-details"><summary>${escapeHTML(GENERATION_LABELS[gen.num - 1])} calculation details</summary><p>${escapeHTML(description)}</p></details>`;
  } catch (error) {
    target.innerHTML = `<h2>Damage result</h2><p class="error-text">${escapeHTML(error.message)}</p>`;
  }
}

function queueCalculation() {
  clearTimeout(state.renderTimer);
  state.renderTimer = setTimeout(calculateDamage, 70);
}

export function updateDamageCalculatorContext(context) {
  state.context = context;
  if (!state.initialized) return;
  const generation = $("#damage-generation");
  if (generation && !state.generationManuallyChanged) {
    const next = String(VERSION_GENERATIONS[context.version] || 9);
    if (generation.value !== next) {
      generation.value = next;
      populateGenerationData();
    }
  }
  renderPresets("attacker");
  renderPresets("defender");
  queueCalculation();
}

export function initializeDamageCalculator() {
  if (state.initialized) return;
  state.initialized = true;
  configureStaticControls();
  renderPresets("attacker");
  renderPresets("defender");
  populateGenerationData();
  const container = $("#damage-view");
  container.addEventListener("change", (event) => {
    const { id } = event.target;
    if (id === "damage-attacker-preset") {
      state.attackerPreset = event.target.value;
      syncPresetPanel("attacker", true);
    } else if (id === "damage-defender-preset") {
      state.defenderPreset = event.target.value;
      syncPresetPanel("defender", true);
    } else if (id === "damage-generation") {
      state.generationManuallyChanged = true;
      populateGenerationData();
      syncPresetPanel("attacker");
      syncPresetPanel("defender");
    }
    queueCalculation();
  });
  container.addEventListener("click", (event) => {
    const button = event.target.closest("[data-damage-move]");
    if (!button) return;
    state.activeMoveSide = button.dataset.damageMoveSide;
    state.attackerMove = button.dataset.damageMove;
    syncPresetPanel("attacker");
    syncPresetPanel("defender");
    calculateDamage();
  });
  container.addEventListener("input", (event) => {
    if (event.target.id === "damage-attacker-level-override") syncPresetPanel("attacker");
    if (event.target.id === "damage-defender-level-override") syncPresetPanel("defender");
    queueCalculation();
  });
  queueCalculation();
}
