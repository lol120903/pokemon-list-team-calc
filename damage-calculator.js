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
const STATUS_OPTIONS = [["", "Healthy"], ["psn", "Poisoned"], ["par", "Paralyzed"], ["slp", "Asleep"], ["frz", "Frozen"]];
const TERRAIN_OPTIONS = ["", "Electric", "Grassy", "Psychic", "Misty"];
const WEATHER_OPTIONS = ["", "Sun", "Rain", "Sand", "Hail", "Snow", "Harsh Sunshine", "Heavy Rain", "Strong Winds"];
const TYPE_OPTIONS = ["", "Normal", "Fire", "Water", "Electric", "Grass", "Ice", "Fighting", "Poison", "Ground", "Flying", "Psychic", "Bug", "Rock", "Ghost", "Dragon", "Dark", "Steel", "Fairy", "Stellar"];
let speciesRecords;
let speciesRecordsById;
let speciesAbilityOptions;
const SIDE_FIELD_CONTROLS = [
  ["isSR", "Stealth Rock", "check"], ["spikes", "Spikes", "number"],
  ["isReflect", "Reflect", "check"], ["isLightScreen", "Light Screen", "check"],
  ["isProtected", "Protect", "check"],
  ["isSeeded", "Leech Seed", "check"], ["isNightmared", "Nightmare", "check"],
  ["isSaltCured", "Salt Cure", "check"], ["isForesight", "Foresight", "check"],
  ["isCharge", "Charge", "check"], ["isHelpingHand", "Helping Hand", "check"],
  ["isTailwind", "Tailwind", "check"], ["isFlowerGift", "Flower Gift", "check"],
  ["isPowerTrick", "Power Trick", "check"], ["isSteelySpirit", "Steely Spirit", "check"],
  ["isFriendGuard", "Friend Guard", "check"], ["isAuroraVeil", "Aurora Veil", "check"],
  ["isBattery", "Battery", "check"], ["isPowerSpot", "Power Spot", "check"],
  ["isSwitching", "Switching Out", "switch"],
];
const EXTRA_SIDE_FIELD_CONTROLS = [
  ["steelsurge", "G-Max Steelsurge", "check"], ["vinelash", "Vine Lash", "check"],
  ["wildfire", "Wildfire", "check"], ["cannonade", "Cannonade", "check"],
  ["volcalith", "Volcalith", "check"],
];
const STAT_ABBREVIATIONS = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };
const state = {
  context: { teams: [], activeTeamId: "", version: "scarlet-violet" },
  attackerPreset: "",
  defenderPreset: "",
  activeMoveSide: "attacker",
  attackerMove: "",
  pokemonPicker: null,
  renderTimer: 0,
  initialized: false,
  editorPresets: { attacker: null, defender: null },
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
  return 9;
}

function getSpeciesRecords() {
  if (!speciesRecords) {
    const records = new Map();
    for (let generation = 1; generation <= 9; generation += 1) {
      for (const species of Generations.get(generation).species) {
        records.set(species.id, { id: species.id, name: species.name, generation });
      }
    }
    speciesRecordsById = records;
    speciesRecords = [...records.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  return speciesRecords;
}

function getSpeciesRecord(name) {
  const speciesId = toID(name);
  getSpeciesRecords();
  return speciesRecordsById.get(speciesId) || null;
}

function getSpeciesData(name) {
  const record = getSpeciesRecord(name);
  if (!record) return null;
  return {
    record,
    species: Generations.get(record.generation).species.get(record.id),
  };
}

function spreadToCalc(spread = {}) {
  return Object.fromEntries(STAT_KEYS.map((key) => [key, Number(spread[key] ?? spread[({ atk: "attack", def: "defense", spa: "special-attack", spd: "special-defense", spe: "speed" })[key]] ?? (key === "hp" ? 31 : 31))]));
}

function evsToCalc(spread = {}) {
  return Object.fromEntries(STAT_KEYS.map((key) => [key, Number(spread[key] ?? spread[({ atk: "attack", def: "defense", spa: "special-attack", spd: "special-defense", spe: "speed" })[key]] ?? 0)]));
}

function getBoosts(side) {
  return Object.fromEntries(STAGE_STATS.map((key) => [key, Number($(`[data-damage-stage-side="${side}"][data-damage-stage-stat="${key}"]`)?.value || 0)]));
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
  const previous = side === "attacker" ? state.attackerPreset : state.defenderPreset;
  const allSets = sets();
  let next = previous;
  if (next !== "custom" && !allSets.some(({ team, index }) => presetKey(team, index) === next)) {
    const activePreset = allSets.find(({ team }) => team.id === state.context.activeTeamId);
    if (side === "attacker") next = activePreset ? presetKey(activePreset.team, activePreset.index) : allSets[0] ? presetKey(allSets[0].team, allSets[0].index) : "custom";
    else {
      const attacker = getPreset(state.attackerPreset);
      const otherPreset = allSets.find((entry) => !attacker || presetKey(entry.team, entry.index) !== state.attackerPreset);
      next = otherPreset ? presetKey(otherPreset.team, otherPreset.index) : "custom";
    }
  }
  if (side === "defender" && selectNewPreset && previous === "custom") next = previous;
  if (side === "attacker") state.attackerPreset = next;
  else state.defenderPreset = next;
  syncPresetPanel(side, selectNewPreset);
}

function updatePokemonPickerButton(side) {
  const button = $(`#damage-${side}-pokemon-picker`);
  const presetInput = $(`#damage-${side}-preset`);
  if (!button || !presetInput) return;
  const key = side === "attacker" ? state.attackerPreset : state.defenderPreset;
  const preset = getPreset(key);
  const name = $(`#damage-${side}-name`)?.value || (side === "attacker" ? "Pikachu" : "Charizard");
  const source = preset ? `${preset.team.name || "Untitled team"} · Saved set` : "Custom Pokémon";
  presetInput.value = preset ? key : "custom";
  button.innerHTML = `<span><strong>${escapeHTML(titleCase(name))}</strong><small>${escapeHTML(source)}</small></span><span class="damage-picker-action">Choose</span>`;
}

function updateItemPickerButton(side) {
  const button = $(`[data-open-damage-item="${side}"]`);
  const item = $(`#damage-${side}-item`)?.value.trim();
  if (button) button.textContent = item ? titleCase(item) : "Choose held item";
}

function getSpeciesAbilities(name) {
  const contextAbilities = state.context.speciesAbilities?.[String(name).toLowerCase()];
  if (Array.isArray(contextAbilities) && contextAbilities.length) return contextAbilities;
  const species = getSpeciesData(name)?.species;
  return Object.values(species?.abilities || {}).filter(Boolean);
}

function getPokemonPickerAbilities() {
  if (!speciesAbilityOptions) {
    speciesAbilityOptions = [...new Set(getSpeciesRecords().flatMap(({ name }) => getSpeciesAbilities(name)))]
      .sort((a, b) => a.localeCompare(b));
  }
  return speciesAbilityOptions;
}

function pokemonPickerMatches(name, teamName, abilities, types, picker) {
  if (picker.type !== "all" && !types.some((type) => type.toLowerCase() === picker.type)) return false;
  if (picker.ability !== "all" && !abilities.some((ability) => toID(ability) === picker.ability)) return false;
  const query = picker.query.trim().toLowerCase();
  if (!query) return true;
  return [name, teamName, ...abilities, ...types].some((value) => String(value || "").toLowerCase().includes(query));
}

function renderDamagePokemonOption({ name, teamName = "", abilities = [], types = [], presetKeyValue = "", selected = false, custom = false }) {
  const typePills = types.map((type) => {
    const color = TYPE_COLORS[type.toLowerCase()] || "#8793a7";
    return `<span class="type-pill" style="--type-color:${color}">${escapeHTML(type)}</span>`;
  }).join("");
  const abilityText = abilities.length ? `Ability: ${abilities.map((ability) => titleCase(ability)).join(", ")}` : "Ability not set";
  const buttonData = custom
    ? `data-select-damage-species="${escapeHTML(name)}"`
    : `data-select-damage-preset="${escapeHTML(presetKeyValue)}"`;
  return `<button class="selector-option damage-pokemon-option" type="button" ${buttonData}><span class="selector-move-heading"><strong>${escapeHTML(titleCase(name))}</strong>${typePills}${selected ? `<span class="selector-selected">Selected</span>` : ""}</span><span class="damage-pokemon-option-meta">${escapeHTML(teamName ? `${teamName} · ` : "")}${escapeHTML(abilityText)}</span></button>`;
}

function renderDamagePokemonPicker() {
  const picker = state.pokemonPicker;
  const drawer = $("#damage-pokemon-drawer");
  if (!picker || !drawer) return;
  document.body.classList.add("damage-picker-open");
  const sideName = picker.side === "attacker" ? "Pokémon 1" : "Pokémon 2";
  const pickerLabel = picker.kind === "move"
    ? `Choose a move for ${sideName}`
    : picker.kind === "item"
      ? `Choose a held item for ${sideName}`
      : `Choose a Pokémon or saved set for ${sideName}`;
  drawer.setAttribute("aria-label", pickerLabel);
  if (picker.kind === "move") return renderDamageMovePicker(picker, drawer);
  if (picker.kind === "item") return renderDamageItemPicker(picker, drawer);
  const records = getSpeciesRecords();
  const filteredSpecies = records.filter(({ name }) => {
    const { species } = getSpeciesData(name);
    const abilities = getSpeciesAbilities(name);
    const types = species?.types || [];
    return pokemonPickerMatches(name, "", abilities, types, picker);
  });
  const visibleSpecies = filteredSpecies.slice(0, 120);
  const currentName = $(`#damage-${picker.side}-name`)?.value || "";
  const customList = visibleSpecies.map(({ name }) => {
    const { species } = getSpeciesData(name);
    const abilities = getSpeciesAbilities(name);
    return renderDamagePokemonOption({
      name,
      abilities,
      types: species?.types || [],
      custom: true,
      selected: (picker.side === "attacker" ? state.attackerPreset : state.defenderPreset) === "custom" && toID(currentName) === toID(name),
    });
  }).join("");
  const teamGroups = state.context.teams.map((team) => {
    const members = (team.team || []).map((member, index) => {
      const name = member.name || `Pokémon ${member.id}`;
      const species = getSpeciesData(name)?.species;
      const abilities = [...getSpeciesAbilities(name)];
      if (member.ability && !abilities.some((ability) => toID(ability) === toID(member.ability))) abilities.push(member.ability);
      const types = species?.types || [];
      if (!pokemonPickerMatches(name, team.name, abilities, types, picker)) return "";
      const key = presetKey(team, index);
      return renderDamagePokemonOption({
        name,
        teamName: team.name || "Untitled team",
        abilities,
        types,
        presetKeyValue: key,
        selected: (picker.side === "attacker" ? state.attackerPreset : state.defenderPreset) === key,
      });
    }).filter(Boolean);
    if (!members.length) return "";
    const expanded = picker.expandedTeams.has(team.id) ? "open" : "";
    return `<details class="damage-picker-group" data-damage-picker-team="${escapeHTML(team.id)}" ${expanded}><summary>${escapeHTML(team.name || "Untitled team")}<span>${members.length}</span></summary><div class="damage-picker-options">${members.join("")}</div></details>`;
  }).join("");
  const customExpanded = picker.expandedCustom ? "open" : "";
  const typeOptions = TYPE_OPTIONS.filter(Boolean).map((type) => `<option value="${escapeHTML(type.toLowerCase())}" ${picker.type === type.toLowerCase() ? "selected" : ""}>${escapeHTML(type)}</option>`).join("");
  const abilityOptions = getPokemonPickerAbilities().map((ability) => `<option value="${escapeHTML(toID(ability))}" ${picker.ability === toID(ability) ? "selected" : ""}>${escapeHTML(titleCase(ability))}</option>`).join("");
  drawer.innerHTML = `<header class="selector-heading"><div><p class="eyebrow">Pokémon selection · ${escapeHTML(sideName)}</p><h2>Choose Pokémon or set</h2></div><button class="icon-button" type="button" data-close-damage-pokemon aria-label="Close Pokémon selector">×</button></header>
    <label class="selector-search-label" for="damage-pokemon-search">Search Pokémon or team</label>
    <input id="damage-pokemon-search" class="text-input selector-search" type="search" value="${escapeHTML(picker.query)}" placeholder="Search by Pokémon, team, ability, or type" autocomplete="off">
    <div class="selector-filters"><label>Type<select data-damage-picker-type><option value="all">All types</option>${typeOptions}</select></label><label>Ability<select data-damage-picker-ability><option value="all">All abilities</option>${abilityOptions}</select></label></div>
    <div class="damage-picker-groups"><details class="damage-picker-group" data-damage-picker-custom ${customExpanded}><summary>Custom Pokémon<span>${filteredSpecies.length.toLocaleString()}</span></summary><div class="damage-picker-options">${customList || `<p class="selector-empty">No custom Pokémon match these filters.</p>`}</div>${filteredSpecies.length > visibleSpecies.length ? `<p class="selector-footnote">Showing 120 of ${filteredSpecies.length.toLocaleString()} matches. Refine your search to see more.</p>` : ""}</details>
    ${teamGroups || `<p class="selector-empty">No saved team sets match these filters.</p>`}</div>`;
  drawer.hidden = false;
  drawer.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => drawer.classList.add("open"));
}

function renderDamageMovePicker(picker, drawer) {
  const gen = Generations.get(currentGeneration());
  const query = picker.query.trim().toLowerCase();
  const moves = [...gen.moves].filter((move) => {
    const category = String(move.category || "").toLowerCase();
    const type = String(move.type || "").toLowerCase();
    if (picker.category !== "all" && category !== picker.category) return false;
    if (picker.type !== "all" && type !== picker.type) return false;
    return !query || [move.name, move.type, move.category].some((value) => String(value || "").toLowerCase().includes(query));
  }).sort((a, b) => a.name.localeCompare(b.name));
  const currentMove = $(`[data-side-move="${picker.side}"][data-side-move-index="${picker.index}"]`)?.value || "";
  const moveOptions = moves.slice(0, 160).map((move) => {
    const type = String(move.type || "");
    const category = String(move.category || "Move");
    const power = category === "Status" ? "Status" : move.basePower ? `${move.basePower} power` : "Variable power";
    const color = TYPE_COLORS[type.toLowerCase()] || "#8793a7";
    return `<button class="selector-option damage-move-option" type="button" data-select-damage-move="${escapeHTML(move.name)}"><span class="selector-move-heading"><span class="type-pill" style="--type-color:${color}">${escapeHTML(type)}</span><strong>${escapeHTML(titleCase(move.name))}</strong><span class="selector-move-category">${escapeHTML(category)} · ${escapeHTML(power)}</span>${toID(currentMove) === toID(move.name) ? `<span class="selector-selected">Selected</span>` : ""}</span></button>`;
  }).join("");
  const typeOptions = TYPE_OPTIONS.filter(Boolean).map((type) => `<option value="${escapeHTML(type.toLowerCase())}" ${picker.type === type.toLowerCase() ? "selected" : ""}>${escapeHTML(type)}</option>`).join("");
  const categories = [["all", "All categories"], ["status", "Status"], ["special", "Special"], ["physical", "Physical"]];
  const categoryOptions = categories.map(([value, label]) => `<option value="${value}" ${picker.category === value ? "selected" : ""}>${label}</option>`).join("");
  drawer.innerHTML = `<header class="selector-heading"><div><p class="eyebrow">${picker.side === "attacker" ? "Pokémon 1" : "Pokémon 2"} · Move ${picker.index + 1}</p><h2>Choose a move</h2></div><button class="icon-button" type="button" data-close-damage-pokemon aria-label="Close move selector">×</button></header>
    <label class="selector-search-label" for="damage-pokemon-search">Search moves</label><input id="damage-pokemon-search" class="text-input selector-search" type="search" value="${escapeHTML(picker.query)}" placeholder="Search by move, type, or category" autocomplete="off">
    <div class="selector-filters"><label>Category<select data-damage-picker-category>${categoryOptions}</select></label><label>Type<select data-damage-picker-type><option value="all">All types</option>${typeOptions}</select></label></div>
    <div class="selector-options damage-drawer-options">${moveOptions || `<p class="selector-empty">No moves match these filters.</p>`}</div>
    ${moves.length > 160 ? `<p class="selector-footnote">Showing 160 of ${moves.length.toLocaleString()} matches. Refine your search to see more.</p>` : ""}`;
  drawer.hidden = false;
  drawer.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => drawer.classList.add("open"));
}

function renderDamageItemPicker(picker, drawer) {
  const query = picker.query.trim().toLowerCase();
  const items = [...Generations.get(currentGeneration()).items]
    .map(({ name }) => name)
    .sort((a, b) => a.localeCompare(b));
  const matches = items.filter((name) => name.toLowerCase().includes(query));
  const currentItem = $(`#damage-${picker.side}-item`)?.value || "";
  const itemOptions = matches.slice(0, 160).map((name) => `<button class="selector-option" type="button" data-select-damage-item="${escapeHTML(name)}"><span>${escapeHTML(titleCase(name))}${toID(currentItem) === toID(name) ? ` <span class="selector-selected">Selected</span>` : ""}</span></button>`).join("");
  drawer.innerHTML = `<header class="selector-heading"><div><p class="eyebrow">${picker.side === "attacker" ? "Pokémon 1" : "Pokémon 2"} · Held item</p><h2>Choose an item</h2></div><button class="icon-button" type="button" data-close-damage-pokemon aria-label="Close item selector">×</button></header>
    <label class="selector-search-label" for="damage-pokemon-search">Search items</label><input id="damage-pokemon-search" class="text-input selector-search" type="search" value="${escapeHTML(picker.query)}" placeholder="Search held items" autocomplete="off">
    <div class="selector-options damage-drawer-options"><button class="selector-option" type="button" data-select-damage-item=""><span>Remove held item</span></button>${itemOptions || `<p class="selector-empty">No items match this search.</p>`}</div>
    ${matches.length > 160 ? `<p class="selector-footnote">Showing 160 of ${matches.length.toLocaleString()} matches. Refine your search to see more.</p>` : ""}`;
  drawer.hidden = false;
  drawer.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => drawer.classList.add("open"));
}

function openDamagePokemonPicker(side) {
  state.pokemonPicker = { kind: "pokemon", side, query: "", type: "all", ability: "all", expandedCustom: true, expandedTeams: new Set() };
  renderDamagePokemonPicker();
  $("#damage-pokemon-search")?.focus({ preventScroll: true });
}

function openDamageMovePicker(side, index) {
  state.pokemonPicker = { kind: "move", side, index, query: "", type: "all", category: "all" };
  renderDamagePokemonPicker();
  $("#damage-pokemon-search")?.focus({ preventScroll: true });
}

function openDamageItemPicker(side) {
  state.pokemonPicker = { kind: "item", side, query: "" };
  renderDamagePokemonPicker();
  $("#damage-pokemon-search")?.focus({ preventScroll: true });
}

function closeDamagePokemonPicker() {
  state.pokemonPicker = null;
  document.body.classList.remove("damage-picker-open");
  const drawer = $("#damage-pokemon-drawer");
  if (!drawer) return;
  drawer.hidden = true;
  drawer.setAttribute("aria-hidden", "true");
  drawer.classList.remove("open");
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

function statTableMarkup(side, preset) {
  const evs = evsToCalc(preset?.member.evs);
  const ivs = spreadToCalc(preset?.member.ivs);
  const stages = Array.from({ length: 13 }, (_, index) => index - 6)
    .map((value) => `<option value="${value}" ${value === 0 ? "selected" : ""}>${value > 0 ? `+${value}` : value === 0 ? "0 (neutral)" : value}</option>`).join("");
  return `<div class="damage-stat-grid" role="table" aria-label="Pokemon stats">
    <div class="damage-stat-grid-row damage-stat-grid-head" role="row"><span>Stat</span><span>Base</span><span>IV</span><span>EV</span><span>Stage</span><span>Final</span></div>
    ${STAT_KEYS.map((key) => `<div class="damage-stat-grid-row" role="row"><strong>${STAT_LABELS[key]}</strong><span data-stat-base="${key}">-</span><input class="text-input" type="number" min="0" max="31" step="1" value="${ivs[key]}" data-damage-iv-side="${side}" data-damage-iv-stat="${key}" aria-label="${STAT_LABELS[key]} IV"><input class="text-input" type="number" min="0" max="252" step="4" value="${evs[key]}" data-damage-ev-side="${side}" data-damage-ev-stat="${key}" aria-label="${STAT_LABELS[key]} EV"><select data-damage-stage-side="${side}" data-damage-stage-stat="${key}" aria-label="${STAT_LABELS[key]} stat stage" ${key === "hp" ? "disabled" : ""}>${stages}</select><strong data-stat-final="${key}">?</strong></div>`).join("")}
    <div class="damage-stat-grid-row damage-stat-grid-total" role="row"><strong>Total</strong><strong data-stat-base-total>?</strong><span>-</span><strong data-stat-ev-total>0</strong><span>-</span><span>-</span></div>
  </div>`;
}

function hydrateSideEditor(side, preset, customName = "") {
  const editor = $(`#damage-${side}-editor`);
  if (!editor) return;
  const gen = Generations.get(currentGeneration());
  const member = preset?.member;
  const name = titleCase(preset ? getPresetName(preset) : customName || (side === "attacker" ? "Pikachu" : "Charizard"));
  const level = preset ? currentLevel(preset) : 50;
  const nature = titleCase(member?.nature || "Hardy");
  const presetMoves = preset?.member.moves || [];
  editor.innerHTML = `<input id="damage-${side}-name" type="hidden" value="${escapeHTML(name)}"><div class="damage-species-row"><div class="damage-field"><span>Pokémon</span><strong class="damage-current-species" id="damage-${side}-species-name">${escapeHTML(name)}</strong></div><div class="damage-type-readout"><span>Type</span><strong id="damage-${side}-types">?</strong></div></div>
    <div class="damage-editor-fields">
      <label class="damage-field"><span>Level</span><input id="damage-${side}-level" class="text-input" type="number" min="1" max="100" value="${level}"></label>
      <label class="damage-field"><span>Tera type</span><select id="damage-${side}-tera">${selectMarkup(TYPE_OPTIONS.map((value) => [value, value || "None"]))}</select></label>
      <label class="damage-check damage-tera-active"><input id="damage-${side}-tera-active" type="checkbox">Tera active</label>
      <label class="damage-field"><span>Gender</span><select id="damage-${side}-gender"></select></label>
      <label class="damage-field"><span>Nature</span><select id="damage-${side}-nature">${natureOptions(nature)}</select></label>
      <label class="damage-field"><span>Ability</span><select id="damage-${side}-ability"></select></label>
      <div class="damage-field"><span>Item</span><input id="damage-${side}-item" type="hidden" value="${escapeHTML(member?.item ? titleCase(member.item) : "")}"><button class="damage-item-picker-button" type="button" data-open-damage-item="${side}"></button></div>
      <label class="damage-field"><span>Status</span><select id="damage-${side}-status">${selectMarkup(STATUS_OPTIONS)}</select></label>
      <label class="damage-field"><span>Current HP (%)</span><input id="damage-${side}-hp" class="text-input" type="number" min="1" max="100" value="100"></label>
      <button class="damage-field-button damage-dynamax-toggle" type="button" data-dynamax-toggle="${side}" aria-pressed="false">Dynamax</button>
      <input id="damage-${side}-dynamax" type="checkbox" hidden>
    </div>
    <div id="damage-${side}-stat-table" class="damage-set-stat-table">${statTableMarkup(side, preset)}</div>
    <p id="damage-${side}-current-hp" class="damage-current-hp" aria-live="polite"></p>
    <div class="damage-side-moves" aria-label="${side === "attacker" ? "Pokémon 1" : "Pokémon 2"} moves">
      ${Array.from({ length: 4 }, (_, index) => `
        <div class="damage-side-move-row">
          <div class="damage-side-move-name">
            <span>Move ${index + 1}</span>
            <input type="hidden" data-side-move="${side}" data-side-move-index="${index}" value="${escapeHTML(presetMoves[index] ? titleCase(presetMoves[index]) : "")}">
            <button class="damage-move-picker-button" type="button" data-open-damage-move="${side}" data-side-move-index="${index}" aria-label="Choose ${side === "attacker" ? "Pokémon 1" : "Pokémon 2"} move ${index + 1}"></button>
          </div>
          <label class="damage-side-move-check"><input type="checkbox" data-side-move-critical="${side}" data-side-move-index="${index}">Crit</label>
          <label class="damage-side-move-mode"><span>Mode</span><select data-side-move-mode="${side}" data-side-move-index="${index}"><option value="normal">Normal</option><option value="z">Z-Move</option><option value="max">Max Move</option></select></label>
          <label class="damage-side-move-hits"><span>Hits</span><input class="text-input" type="number" min="1" max="10" value="1" data-side-move-hits="${side}" data-side-move-index="${index}"></label>
        </div>`).join("")}
    </div>`;
  populateSideOptions(side, gen);
  state.editorPresets[side] = preset ? presetKey(preset.team, preset.index) : "custom";
  updatePokemonReadout(side, true);
  const ability = $(`#damage-${side}-ability`);
  const savedAbility = [...ability.options].find((option) => toID(option.value) === toID(member?.ability));
  if (savedAbility) {
    ability.value = savedAbility.value;
    updatePokemonReadout(side);
  }
  updatePokemonPickerButton(side);
  updateItemPickerButton(side);
}

function natureOptions(selected = "Hardy") {
  return [...Generations.get(currentGeneration()).natures].map(({ name }) => titleCase(name)).sort((a, b) => a.localeCompare(b))
    .map((name) => `<option value="${escapeHTML(name)}" ${name.toLowerCase() === selected.toLowerCase() ? "selected" : ""}>${escapeHTML(name)}</option>`).join("");
}

function updatePokemonReadout(side, speciesChanged = false) {
  const gen = Generations.get(currentGeneration());
  const nameInput = $(`#damage-${side}-name`);
  const name = nameInput?.value.trim() || "";
  const speciesData = getSpeciesData(name);
  const species = speciesData?.species;
  const editor = $(`#damage-${side}-editor`);
  if (!editor || !species) {
    if (editor) {
      $(`#damage-${side}-types`).textContent = "Unknown";
      $(`#damage-${side}-current-hp`).textContent = "Choose a Pokémon from the list.";
    }
    return;
  }
  $(`#damage-${side}-species-name`).textContent = species.name;
  $(`#damage-${side}-types`).textContent = (species.types || []).join(" / ") || "?";
  const gender = $(`#damage-${side}-gender`);
  if (speciesChanged || !gender.options.length) {
    const choices = species.gender === "M" ? [["M", "Male"]] : species.gender === "F" ? [["F", "Female"]] : species.gender === "N" ? [["N", "Genderless"]] : [["M", "Male"], ["F", "Female"]];
    const previous = gender.value;
    gender.innerHTML = choices.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
    gender.value = choices.some(([value]) => value === previous) ? previous : choices[0][0];
  }
  if (speciesChanged) {
    const ability = $(`#damage-${side}-ability`);
    const abilities = getSpeciesAbilities(name);
    const previous = ability.value;
    ability.innerHTML = abilities.map((value) => `<option value="${escapeHTML(value)}">${escapeHTML(titleCase(value))}</option>`).join("");
    ability.value = abilities.includes(previous) ? previous : abilities[0] || "";
  }
  try {
    const pokemon = pokemonForSide(gen, side);
    let baseTotal = 0;
    let evTotal = 0;
    for (const key of STAT_KEYS) {
      const base = species.baseStats?.[key] ?? 0;
      const ev = Number($(`[data-damage-ev-side="${side}"][data-damage-ev-stat="${key}"]`).value);
      const stage = Number($(`[data-damage-stage-side="${side}"][data-damage-stage-stat="${key}"]`).value);
      const final = Math.floor(pokemon.stats[key] * (key === "hp" ? 1 : stage >= 0 ? (2 + stage) / 2 : 2 / (2 - stage)));
      baseTotal += base;
      evTotal += ev;
      $(`[data-stat-base="${key}"]`, editor).textContent = String(base);
      $(`[data-stat-final="${key}"]`, editor).textContent = String(final);
    }
    $(`[data-stat-base-total]`, editor).textContent = String(baseTotal);
    $(`[data-stat-ev-total]`, editor).textContent = String(evTotal);
    const percent = Number($(`#damage-${side}-hp`).value);
    const maxHp = pokemon.maxHP();
    $(`#damage-${side}-current-hp`).textContent = `Current HP: ${Math.max(1, Math.floor(maxHp * percent / 100))} / ${maxHp} (${percent}%)`;
  } catch (error) {
    $(`#damage-${side}-current-hp`).textContent = error.message;
  }
  const dynamax = $(`#damage-${side}-dynamax`).checked;
  const button = editor.querySelector(`[data-dynamax-toggle="${side}"]`);
  button?.classList.toggle("is-active", dynamax);
  button?.setAttribute("aria-pressed", String(dynamax));
}

function getSideMoveRow(side, moveName) {
  const normalized = toID(moveName);
  return [...document.querySelectorAll(`[data-side-move="${side}"]`)]
    .find((input) => input.value && toID(input.value) === normalized)
    ?.closest(".damage-side-move-row") || null;
}

function syncSideMoveRows(side) {
  const gen = Generations.get(currentGeneration());
  document.querySelectorAll(`[data-side-move="${side}"]`).forEach((input) => {
    const index = input.dataset.sideMoveIndex;
    const detail = gen.moves.get(toID(input.value));
    const button = document.querySelector(`[data-open-damage-move="${side}"][data-side-move-index="${index}"]`);
    if (!button) return;
    if (!input.value) {
      button.innerHTML = `<strong>Choose a move</strong><span class="damage-picker-action">Browse</span>`;
      button.setAttribute("aria-label", `Choose ${side === "attacker" ? "Pokémon 1" : "Pokémon 2"} move ${Number(index) + 1}`);
      return;
    }
    if (!detail) {
      button.innerHTML = `<strong>${escapeHTML(titleCase(input.value))}</strong><span class="damage-move-button-meta">Move details unavailable</span>`;
      button.setAttribute("aria-label", `${side === "attacker" ? "Pokémon 1" : "Pokémon 2"} move ${Number(index) + 1}: ${titleCase(input.value)}`);
      return;
    }
    const type = String(detail.type || "");
    const color = TYPE_COLORS[type.toLowerCase()] || "#8793a7";
    const category = titleCase(detail.category || "Unknown");
    const power = category === "Status" ? "" : ` · ${detail.basePower || "Variable"} power`;
    button.innerHTML = `<strong>${escapeHTML(titleCase(input.value))}</strong><span class="damage-move-button-meta">${type ? `<span class="type-pill" style="--type-color:${color}">${escapeHTML(titleCase(type))}</span>` : ""}<span>${type ? " · " : ""}${escapeHTML(category)}${power}</span></span>`;
    button.setAttribute("aria-label", `${side === "attacker" ? "Pokémon 1" : "Pokémon 2"} move ${Number(index) + 1}: ${titleCase(input.value)}, ${type ? `${titleCase(type)} type, ` : ""}${category}${power ? `, ${power.slice(3)}` : ""}`);
  });
}

function populateSideOptions(side, gen) {
  const nature = $(`#damage-${side}-nature`);
  if (nature) {
    const previous = nature.value || "Hardy";
    nature.innerHTML = natureOptions(previous);
    if (![...nature.options].some((option) => option.value === previous)) nature.value = "Hardy";
  }
}

function movePreview(side, moveName, gen) {
  try {
    const targetSide = side === "attacker" ? "defender" : "attacker";
    const attacker = pokemonForSide(gen, side);
    const defender = pokemonForSide(gen, targetSide);
    const moveRow = getSideMoveRow(side, moveName);
    const moveMode = moveRow?.querySelector(`[data-side-move-mode="${side}"]`)?.value || "normal";
    const hits = Number(moveRow?.querySelector(`[data-side-move-hits="${side}"]`)?.value || 1);
    const move = new Move(gen, titleCase(moveName), {
      isCrit: Boolean(moveRow?.querySelector(`[data-side-move-critical="${side}"]`)?.checked),
      isStellarFirstUse: $("#damage-stellar-first-use").checked,
      hits,
      timesUsed: readInteger("#damage-times-used", "Move times used", 0, 100) || undefined,
      timesUsedWithMetronome: readInteger("#damage-metronome-count", "Metronome count", 0, 10) || undefined,
      useZ: moveMode === "z",
      useMax: moveMode === "max",
      ability: attacker.ability,
      item: attacker.item,
      species: attacker.name,
    });
    const result = calculate(gen, attacker, defender, move, fieldForDamage(side));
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
  const editor = $(`#damage-${side}-editor`);
  const presetKeyValue = preset ? presetKey(preset.team, preset.index) : "custom";
  if (editor && (!state.editorPresets[side] || resetMove || state.editorPresets[side] !== presetKeyValue)) {
    hydrateSideEditor(side, preset);
  }
  updatePokemonReadout(side);
  syncSideMoveRows(side);
  const moveChoices = $(`#damage-${side}-move-choices`);
  const moveHeading = $(`#damage-${side}-moves-title`);
  const editorMoves = [...(editor?.querySelectorAll(`[data-side-move="${side}"]`) || [])].map((input) => input.value.trim()).filter(Boolean);
  const moves = editorMoves.length ? editorMoves : (preset?.member.moves || []).filter(Boolean);
  const name = $(`#damage-${side}-name`)?.value || (side === "attacker" ? "Pokémon 1" : "Pokémon 2");
  if (moveHeading) moveHeading.textContent = `${titleCase(name)}'s Moves (select one to show damage)`;
  const selected = !resetMove && side === state.activeMoveSide && moves.includes(state.attackerMove) ? state.attackerMove : "";
  if (side === state.activeMoveSide && !selected) state.attackerMove = "";
  const gen = Generations.get(currentGeneration());
  if (moveChoices) moveChoices.innerHTML = moves.length
    ? moves.map((move) => {
      const detail = gen.moves.get(toID(move));
      const type = detail?.type;
      const moveInfo = !detail || detail.category === "Status" ? "No power" : `${detail.basePower || "Variable"} power / ${detail.category}`;
      const preview = movePreview(side, move, gen);
      return `<button class="damage-move-choice ${selected === move ? "selected" : ""}" type="button" title="${escapeHTML(moveInfo)}" data-damage-move="${escapeHTML(move)}" data-damage-move-side="${side}" aria-pressed="${selected === move}">${type ? `<span class="type-pill" style="--type-color:${TYPE_COLORS[type.toLowerCase()] || "#8793a7"}">${escapeHTML(titleCase(type))}</span>` : ""}<strong>${escapeHTML(titleCase(move))}</strong><span class="damage-move-meta">${escapeHTML(moveInfo)}</span><span class="damage-move-preview">${escapeHTML(preview)}</span></button>`;
    }).join("")
    : '<p class="muted damage-no-moves">Choose moves in this Pokémon panel or select a saved set.</p>';
  updatePokemonPickerButton(side);
  updateItemPickerButton(side);
}

function populateGenerationData() {
  const gen = Generations.get(currentGeneration());
  for (const side of ["attacker", "defender"]) {
    populateSideOptions(side, gen);
    const tera = $(`#damage-${side}-tera`);
    const teraActive = $(`#damage-${side}-tera-active`);
    const dynamax = $(`#damage-${side}-dynamax`);
    const gmax = $(`#damage-${side}-gmax`);
    const dynamaxButton = document.querySelector(`[data-dynamax-toggle="${side}"]`);
    if (tera) tera.disabled = gen.num < 9;
    if (teraActive) teraActive.disabled = gen.num < 9;
    if (dynamax) dynamax.disabled = gen.num < 8;
    if (dynamaxButton) dynamaxButton.disabled = gen.num < 8;
    if (gmax) gmax.disabled = gen.num < 8;
    const boostedStat = $(`#damage-${side}-boosted-stat`);
    if (boostedStat) boostedStat.innerHTML = selectMarkup([["", "No ability boost"], ["auto", "Auto"], ...STAGE_STATS.map((key) => [key, STAT_LABELS[key]])]);
    updatePokemonReadout(side, true);
  }
}

function configureStaticControls() {
  $("#damage-weather").innerHTML = selectMarkup(WEATHER_OPTIONS.map((value) => [value, value || "No weather"]));
  $("#damage-terrain").innerHTML = selectMarkup(TERRAIN_OPTIONS.map((value) => [value, value || "No terrain"]));
  renderSideFieldButtons();
  const extraFieldOptions = $("#damage-extra-side-field-options");
  if (extraFieldOptions) extraFieldOptions.innerHTML = ["attacker", "defender"].map((side) => {
    const label = side === "attacker" ? "Pokémon 1" : "Pokémon 2";
    const controls = EXTRA_SIDE_FIELD_CONTROLS.map(([key, name]) => `<label class="damage-check"><input type="checkbox" data-field-control data-field-side="${side}" data-field-key="${key}">${escapeHTML(name)}</label>`).join("");
    return `<fieldset class="damage-side-field-group"><legend>${label}</legend><div>${controls}</div></fieldset>`;
  }).join("");
  syncFieldButtons();
}

function renderSideFieldButtons() {
  const container = $("#damage-side-field-options");
  if (!container) return;
  container.innerHTML = ["attacker", "defender"].map((side) => {
    const title = side === "attacker" ? "Pokémon 1" : "Pokémon 2";
    const buttons = SIDE_FIELD_CONTROLS.map(([key, label, type]) => {
      const attributes = `data-field-side="${side}" data-field-key="${key}"`;
      if (type === "number") {
        return `<div class="damage-side-field-control damage-spikes-control"><span>${escapeHTML(label)}</span><div role="group" aria-label="${escapeHTML(title)} Spikes layers">${[0, 1, 2, 3].map((value) => `<button class="damage-field-button" type="button" data-field-button data-field-value="${value}" ${attributes} aria-pressed="${value === 0}">${value}</button>`).join("")}</div><input type="number" min="0" max="3" value="0" hidden data-field-control ${attributes}></div>`;
      }
      if (type === "switch") return `<button class="damage-field-button" type="button" data-field-button data-field-value="out" ${attributes} aria-pressed="false">${escapeHTML(label)}</button><select hidden data-field-control ${attributes}><option value="">Not switching</option><option value="out">Switching out</option></select>`;
      return `<button class="damage-field-button" type="button" data-field-button ${attributes} aria-pressed="false">${escapeHTML(label)}</button><input type="checkbox" hidden data-field-control ${attributes}>`;
    }).join("");
    return `<fieldset class="damage-side-field-group"><legend>${escapeHTML(title)}</legend><div>${buttons}</div></fieldset>`;
  }).join("");
  syncSideFieldButtons();
}

function syncSideFieldButtons() {
  document.querySelectorAll("[data-field-button]").forEach((button) => {
    const control = document.querySelector(`[data-field-control][data-field-side="${button.dataset.fieldSide}"][data-field-key="${button.dataset.fieldKey}"]`);
    const type = SIDE_FIELD_CONTROLS.find(([key]) => key === button.dataset.fieldKey)?.[2];
    const active = type === "number" ? control?.value === button.dataset.fieldValue
      : type === "switch" ? control?.value === button.dataset.fieldValue
        : Boolean(control?.checked);
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function syncFieldButtons() {
  document.querySelectorAll("[data-field-select]").forEach((button) => {
    const select = $(`#${button.dataset.fieldSelect}`);
    const active = select?.value === button.dataset.fieldValue;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll("[data-field-toggle]").forEach((button) => {
    const input = $(`#${button.dataset.fieldToggle}`);
    const active = Boolean(input?.checked);
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  syncSideFieldButtons();
}

function pokemonForSide(gen, side) {
  const name = $(`#damage-${side}-name`).value.trim();
  const sideName = side === "attacker" ? "Pokémon 1" : "Pokémon 2";
  if (!name) throw new Error(`Choose ${sideName}.`);
  const speciesData = getSpeciesData(name);
  if (!speciesData) throw new Error(`Pokémon not found: ${name}`);
  const { record, species } = speciesData;
  const speciesGeneration = Generations.get(record.generation);
  const level = readInteger(`#damage-${side}-level`, `${sideName} level`, 1, 100);
  const evs = Object.fromEntries(STAT_KEYS.map((key) => [key, Number($(`[data-damage-ev-side="${side}"][data-damage-ev-stat="${key}"]`).value)]));
  const ivs = Object.fromEntries(STAT_KEYS.map((key) => [key, Number($(`[data-damage-iv-side="${side}"][data-damage-iv-stat="${key}"]`).value)]));
  for (const key of STAT_KEYS) {
    if (!Number.isInteger(evs[key]) || evs[key] < 0 || evs[key] > 252) throw new Error(`${sideName} ${STAT_LABELS[key]} EVs must be between 0 and 252.`);
    if (!Number.isInteger(ivs[key]) || ivs[key] < 0 || ivs[key] > 31) throw new Error(`${sideName} ${STAT_LABELS[key]} IVs must be between 0 and 31.`);
  }
  if (Object.values(evs).reduce((sum, value) => sum + value, 0) > 510) throw new Error(`${sideName} EVs cannot exceed 510 total.`);
  const ability = $(`#damage-${side}-ability`).value;
  const item = $(`#damage-${side}-item`).value.trim();
  if (ability && !gen.abilities.get(toID(ability))) throw new Error(`Ability not found in Generation ${gen.num}: ${ability}`);
  if (item && !gen.items.get(toID(item))) throw new Error(`Item not found in Generation ${gen.num}: ${item}`);
  const isDynamaxed = $(`#damage-${side}-dynamax`).checked;
  const options = {
    level,
    nature: $(`#damage-${side}-nature`).value || "Hardy",
    ability: ability || undefined,
    abilityOn: $(`#damage-${side}-ability-on`).checked,
    item: item || undefined,
    evs,
    ivs,
    status: $(`#damage-${side}-status`).value || undefined,
    teraType: $(`#damage-${side}-tera-active`).checked ? ($(`#damage-${side}-tera`).value || undefined) : undefined,
    boosts: getBoosts(side),
    isDynamaxed: isDynamaxed ? ($(`#damage-${side}-gmax`).checked ? "gmax" : true) : undefined,
    dynamaxLevel: isDynamaxed ? readInteger(`#damage-${side}-dynamax-level`, `${sideName} Dynamax level`, 0, 10) : undefined,
    alliesFainted: readInteger(`#damage-${side}-allies-fainted`, `${sideName} allies fainted`, 0, 6) || undefined,
    boostedStat: $(`#damage-${side}-boosted-stat`).value || undefined,
    gender: $(`#damage-${side}-gender`).value || undefined,
    toxicCounter: readInteger(`#damage-${side}-toxic-counter`, `${sideName} toxic counter`, 0, 15) || undefined,
    moves: [...document.querySelectorAll(`[data-side-move="${side}"]`)].map((input) => input.value.trim()).filter(Boolean).map(titleCase),
  };
  const pokemon = createPokemonWithCurrentHP(speciesGeneration, titleCase(species.name), options, side);
  return pokemon;
}

function fieldForDamage(attackerSide = "attacker") {
  const sideState = (side) => Object.fromEntries([...SIDE_FIELD_CONTROLS, ...EXTRA_SIDE_FIELD_CONTROLS].map(([key, , type]) => {
    const control = document.querySelector('[data-field-control][data-field-side="' + side + '"][data-field-key="' + key + '"]');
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
  const moveName = state.attackerMove;
  if (!moveName) {
    target.innerHTML = '<h2>Damage result</h2><p class="muted">Choose a move from Pokémon 1 or Pokémon 2 to calculate damage.</p>';
    return;
  }
  try {
    const gen = Generations.get(currentGeneration());
    if (!gen.moves.get(toID(moveName))) throw new Error(`Move not found in Generation ${gen.num}: ${titleCase(moveName)}`);
    const attacker = pokemonForSide(gen, attackerSide);
    const defender = pokemonForSide(gen, defenderSide);
    const moveRow = getSideMoveRow(attackerSide, moveName);
    const resolvedMoveMode = moveRow?.querySelector(`[data-side-move-mode="${attackerSide}"]`)?.value || "normal";
    const resolvedHits = Number(moveRow?.querySelector(`[data-side-move-hits="${attackerSide}"]`)?.value || 1);
    if (!Number.isInteger(resolvedHits) || resolvedHits < 1 || resolvedHits > 10) throw new Error("Move hits must be between 1 and 10.");
    const timesUsed = readInteger("#damage-times-used", "Move times used", 0, 100);
    const metronomeCount = readInteger("#damage-metronome-count", "Metronome count", 0, 10);
    const move = new Move(gen, titleCase(moveName), {
      isCrit: Boolean(moveRow?.querySelector(`[data-side-move-critical="${attackerSide}"]`)?.checked),
      isStellarFirstUse: $("#damage-stellar-first-use").checked,
      hits: resolvedHits,
      timesUsed: timesUsed || undefined,
      timesUsedWithMetronome: metronomeCount || undefined,
      useZ: resolvedMoveMode === "z",
      useMax: resolvedMoveMode === "max",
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
    target.innerHTML = `<div class="damage-result-line"><span class="damage-result-cell damage-result-move"><span class="damage-result-label">Move</span><strong>${escapeHTML(titleCase(move.name))} · ${escapeHTML(titleCase(move.type))}</strong></span><span class="damage-result-cell"><span class="damage-result-label">Damage</span><strong class="damage-result-range">${min}–${max}</strong></span><span class="damage-result-cell"><span class="damage-result-label">Target HP</span><strong class="damage-result-percent">${minPercent}–${maxPercent}%</strong></span><span class="damage-result-cell damage-result-ko"><span class="damage-result-label">KO chance</span><strong class="damage-ko">${escapeHTML(ko.text || "Unavailable")}</strong></span></div>`;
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
  speciesAbilityOptions = null;
  if (!state.initialized) return;
  renderPresets("attacker");
  renderPresets("defender");
  for (const side of ["attacker", "defender"]) updatePokemonReadout(side, true);
  if (state.pokemonPicker) renderDamagePokemonPicker();
  queueCalculation();
}

export function initializeDamageCalculator() {
  if (state.initialized) return;
  state.initialized = true;
  configureStaticControls();
  renderPresets("attacker");
  renderPresets("defender");
  populateGenerationData();
  // Rebuild previews after panel options and custom Pokémon are initialized.
  syncPresetPanel("attacker");
  syncPresetPanel("defender");
  const container = $("#damage-view");
  container.addEventListener("change", (event) => {
    syncFieldButtons();
    if (event.target.matches("[data-damage-picker-category]")) {
      if (!state.pokemonPicker) return;
      state.pokemonPicker.category = event.target.value;
      renderDamagePokemonPicker();
      $("[data-damage-picker-category]")?.focus({ preventScroll: true });
    } else if (event.target.matches("[data-damage-picker-type]")) {
      if (!state.pokemonPicker) return;
      state.pokemonPicker.type = event.target.value;
      renderDamagePokemonPicker();
      $("[data-damage-picker-type]")?.focus({ preventScroll: true });
    } else if (event.target.matches("[data-damage-picker-ability]")) {
      if (!state.pokemonPicker) return;
      state.pokemonPicker.ability = event.target.value;
      renderDamagePokemonPicker();
      $("[data-damage-picker-ability]")?.focus({ preventScroll: true });
    } else if (event.target.matches("[data-side-move]")) {
      const side = event.target.dataset.sideMove;
      syncSideMoveRows(side);
      syncPresetPanel(side);
      queueCalculation();
    } else if (event.target.matches("[data-side-move-critical], [data-side-move-mode], [data-side-move-hits]")) {
      queueCalculation();
    } else if (isFieldInput(event.target)) refreshFieldDamage();
    else queueCalculation();
  });
  container.addEventListener("click", (event) => {
    const pickerButton = event.target.closest("[data-open-damage-pokemon]");
    if (pickerButton) {
      openDamagePokemonPicker(pickerButton.dataset.openDamagePokemon);
      return;
    }
    const movePickerButton = event.target.closest("[data-open-damage-move]");
    if (movePickerButton) {
      openDamageMovePicker(movePickerButton.dataset.openDamageMove, Number(movePickerButton.dataset.sideMoveIndex));
      return;
    }
    const itemPickerButton = event.target.closest("[data-open-damage-item]");
    if (itemPickerButton) {
      openDamageItemPicker(itemPickerButton.dataset.openDamageItem);
      return;
    }
    if (event.target.closest("[data-close-damage-pokemon]")) {
      closeDamagePokemonPicker();
      return;
    }
    const customSpecies = event.target.closest("[data-select-damage-species]");
    const teamSet = event.target.closest("[data-select-damage-preset]");
    const selectedMove = event.target.closest("[data-select-damage-move]");
    const selectedItem = event.target.closest("[data-select-damage-item]");
    if (customSpecies || teamSet || selectedMove || selectedItem) {
      const { side } = state.pokemonPicker;
      if (selectedMove) {
        const index = state.pokemonPicker.index;
        const input = document.querySelector(`[data-side-move="${side}"][data-side-move-index="${index}"]`);
        if (input) input.value = selectedMove.dataset.selectDamageMove;
        syncSideMoveRows(side);
        syncPresetPanel(side);
      } else if (selectedItem) {
        $(`#damage-${side}-item`).value = selectedItem.dataset.selectDamageItem;
        updateItemPickerButton(side);
      } else if (customSpecies) {
        const selectedSpecies = customSpecies.dataset.selectDamageSpecies;
        if (side === "attacker") state.attackerPreset = "custom";
        else state.defenderPreset = "custom";
        hydrateSideEditor(side, null, selectedSpecies);
        syncPresetPanel(side);
      } else {
        if (side === "attacker") state.attackerPreset = teamSet.dataset.selectDamagePreset;
        else state.defenderPreset = teamSet.dataset.selectDamagePreset;
        syncPresetPanel(side, true);
      }
      closeDamagePokemonPicker();
      refreshFieldDamage();
      return;
    }
    const dynamaxButton = event.target.closest("[data-dynamax-toggle]");
    if (dynamaxButton) {
      const side = dynamaxButton.dataset.dynamaxToggle;
      $(`#damage-${side}-dynamax`).checked = !$(`#damage-${side}-dynamax`).checked;
      updatePokemonReadout(side);
      refreshFieldDamage();
      return;
    }
    const fieldButton = event.target.closest("[data-field-select], [data-field-toggle], [data-field-button]");
    if (fieldButton) {
      if (fieldButton.hasAttribute("data-field-select")) {
        const select = $(`#${fieldButton.dataset.fieldSelect}`);
        if (select) select.value = fieldButton.dataset.fieldValue;
      } else if (fieldButton.hasAttribute("data-field-toggle")) {
        const input = $(`#${fieldButton.dataset.fieldToggle}`);
        if (input) input.checked = !input.checked;
      } else {
        const control = document.querySelector(`[data-field-control][data-field-side="${fieldButton.dataset.fieldSide}"][data-field-key="${fieldButton.dataset.fieldKey}"]`);
        const type = SIDE_FIELD_CONTROLS.find(([key]) => key === fieldButton.dataset.fieldKey)?.[2];
        if (type === "number") control.value = fieldButton.dataset.fieldValue;
        else if (type === "switch") control.value = control.value === fieldButton.dataset.fieldValue ? "" : fieldButton.dataset.fieldValue;
        else control.checked = !control.checked;
      }
      syncFieldButtons();
      refreshFieldDamage();
      return;
    }
    const button = event.target.closest("[data-damage-move]");
    if (!button) return;
    state.activeMoveSide = button.dataset.damageMoveSide;
    state.attackerMove = button.dataset.damageMove;
    syncPresetPanel("attacker");
    syncPresetPanel("defender");
    calculateDamage();
  });
  container.addEventListener("input", (event) => {
    if (event.target.matches("#damage-pokemon-search") && state.pokemonPicker) {
      state.pokemonPicker.query = event.target.value;
      const caret = event.target.selectionStart;
      renderDamagePokemonPicker();
      const search = $("#damage-pokemon-search");
      search?.focus({ preventScroll: true });
      if (caret !== null) search?.setSelectionRange(caret, caret);
    } else if (event.target.matches("[data-side-move]")) {
      const side = event.target.dataset.sideMove;
      syncSideMoveRows(side);
      syncPresetPanel(side);
      queueCalculation();
    } else if (isFieldInput(event.target)) refreshFieldDamage();
    else queueCalculation();
  });
  const drawer = $("#damage-pokemon-drawer");
  drawer.addEventListener("toggle", (event) => {
    if (!state.pokemonPicker || !(event.target instanceof HTMLDetailsElement)) return;
    if (event.target.hasAttribute("data-damage-picker-custom")) state.pokemonPicker.expandedCustom = event.target.open;
    else {
      const teamId = event.target.dataset.damagePickerTeam;
      if (event.target.open) state.pokemonPicker.expandedTeams.add(teamId);
      else state.pokemonPicker.expandedTeams.delete(teamId);
    }
  }, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.pokemonPicker) closeDamagePokemonPicker();
  });
  queueCalculation();
}

function refreshFieldDamage() {
  syncPresetPanel("attacker");
  syncPresetPanel("defender");
  calculateDamage();
}

function isFieldInput(element) {
  return Boolean(element.closest(".damage-side, .damage-pokemon-editor")) || element.matches("[data-field-control], #damage-game-type, #damage-weather, #damage-terrain, #damage-gravity, #damage-magic-room, #damage-wonder-room, #damage-fairy-aura, #damage-dark-aura, #damage-aura-break, #damage-beads-of-ruin, #damage-sword-of-ruin, #damage-tablets-of-ruin, #damage-vessel-of-ruin, #damage-times-used, #damage-metronome-count, #damage-stellar-first-use");
}
