import {
  GEN_RANGES,
  NATURES,
  STAT_KEYS,
  STAT_LABELS,
  TYPE_COLORS,
  TYPE_NAMES,
  calculateStats as calculatePokemonStats,
  generationForId,
  getMovesForVersion,
  isSpecialPokemon,
  matchesDexFilter,
  matchesPokemonFormRule,
  normalizeEvs,
  speciesIdFromUrl,
  typeEffectiveness,
} from "./domain.mjs";

const API = "https://pokeapi.co/api/v2";
const CATALOG_PAGE_SIZE = 200;
const DETAIL_BATCH_SIZE = 12;
const DETAIL_RENDER_INTERVAL = 48;
const DEX_SEARCH_DEBOUNCE_MS = 140;
const API_CACHE_NAME = "pokebench-api-cache-v1";
const API_CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
const VERSION_OPTIONS = [
  ["red-blue", "Gen 1 · Red / Blue"], ["gold-silver", "Gen 2 · Gold / Silver"],
  ["ruby-sapphire", "Gen 3 · Ruby / Sapphire"], ["diamond-pearl", "Gen 4 · Diamond / Pearl"],
  ["black-white", "Gen 5 · Black / White"], ["x-y", "Gen 6 · X / Y"],
  ["sun-moon", "Gen 7 · Sun / Moon"], ["sword-shield", "Gen 8 · Sword / Shield"],
  ["scarlet-violet", "Gen 9 · Scarlet / Violet"], ["national-dex", "National Dex"],
];
const SUPPORTED_VERSIONS = new Set(VERSION_OPTIONS.map(([version]) => version));
const SHOWDOWN_SPECIES_TO_POKEAPI = new Map([["indeedee-f", "indeedee-female"]]);
const POKEAPI_SPECIES_TO_SHOWDOWN = new Map([...SHOWDOWN_SPECIES_TO_POKEAPI].map(([showdownName, pokeApiName]) => [pokeApiName, showdownName]));
let teamCalculatorFitObserver;

const state = {
  dex: [],
  detailCache: new Map(),
  pendingRequests: new Map(),
  listDetails: new Map(),
  dexMetadata: new Map(),
  dexMetadataRequests: new Map(),
  dexExpandedMoveSet: null,
  dexExpandedMoveRequest: null,
  dexExpandedMoveSearch: "",
  dexLoadRunId: 0,
  dexCatalogLoading: true,
  dexCatalogProgress: 0,
  dexDetailsLoading: false,
  dexDetailProgress: 0,
  dexDetailFailures: new Map(),
  dexSearchTimer: 0,
  generation: "all",
  sort: { key: "id", direction: 1 },
  dexFilters: {},
  hiddenDexColumns: new Set(),
  hideSpecialPokemon: true,
  dexRuleMode: "blacklist",
  dexSpeciesRules: [],
  expandedId: null,
  teamSize: 6,
  teamLevel: 50,
  sharedLevel: true,
  team: [],
  savedTeams: [],
  activeTeamId: null,
  itemOptions: null,
  itemRequest: null,
  moveDetailCache: new Map(),
  selector: null,
  selectorRunId: 0,
  expandedTeamMembers: new Set(),
  teamLoading: new Set(),
  teamLoadErrors: new Map(),
  teamRenderId: 0,
  coverageRunId: 0,
  viewScrollPositions: new Map(),
  activeView: "builder",
  dexTeamPickerPokemonId: null,
  version: "scarlet-violet",
  toastTimer: 0,
};

let apiCacheDatabase;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);
const titleCase = (value) => String(value || "").replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const dexIdFromUrl = (url) => Number(url.match(/\/pokemon\/(\d+)\/?$/)?.[1] || 0);
const spriteUrl = (id) => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`;
const artworkUrl = (id) => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`;

function pokemonImage(src, fallbackSrc, alt, className = "") {
  const fallback = fallbackSrc && fallbackSrc !== src
    ? ` data-fallback-src="${escapeHTML(fallbackSrc)}"`
    : "";
  const imageClass = className ? ` class="${escapeHTML(className)}"` : "";
  return `<img${imageClass} src="${escapeHTML(src || fallbackSrc || "")}"${fallback} alt="${escapeHTML(alt)}" loading="lazy" decoding="async">`;
}

function handlePokemonImageError(event) {
  const image = event.target;
  if (!(image instanceof HTMLImageElement)) return;
  const fallback = image.dataset.fallbackSrc;
  if (!fallback) return;
  delete image.dataset.fallbackSrc;
  image.src = fallback;
}

async function getJSON(url) {
  if (state.detailCache.has(url)) return state.detailCache.get(url);
  if (state.pendingRequests.has(url)) return state.pendingRequests.get(url);
  const request = (async () => {
    const cached = await readCachedJSON(url);
    if (cached && Date.now() - cached.cachedAt < API_CACHE_TTL) {
      state.detailCache.set(url, cached.data);
      return cached.data;
    }
    const response = await fetch(url);
    if (!response.ok) throw new Error(`PokéAPI request failed (${response.status}): ${url}`);
    const data = await response.json();
    state.detailCache.set(url, data);
    void writeCachedJSON(url, data);
    return data;
  })();
  state.pendingRequests.set(url, request);
  try {
    return await request;
  } finally {
    state.pendingRequests.delete(url);
  }
}

function openApiCache() {
  if (!("indexedDB" in globalThis)) return Promise.resolve(null);
  if (apiCacheDatabase) return apiCacheDatabase;
  apiCacheDatabase = new Promise((resolve) => {
    const request = indexedDB.open(API_CACHE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("responses")) {
        request.result.createObjectStore("responses", { keyPath: "url" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return apiCacheDatabase;
}

async function readCachedJSON(url) {
  try {
    const database = await openApiCache();
    if (!database) return null;
    return await new Promise((resolve) => {
      const request = database.transaction("responses", "readonly").objectStore("responses").get(url);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeCachedJSON(url, data) {
  try {
    const database = await openApiCache();
    if (!database) return;
    await new Promise((resolve) => {
      const transaction = database.transaction("responses", "readwrite");
      transaction.objectStore("responses").put({ url, data, cachedAt: Date.now() });
      transaction.oncomplete = resolve;
      transaction.onerror = resolve;
      transaction.onabort = resolve;
    });
  } catch {
    // Persistent caching is optional; API loading still works without it.
  }
}

function getTypes(detail) {
  return [...(detail.types || [])].sort((a, b) => a.slot - b.slot).map(({ type }) => type.name);
}

function getAbilities(detail) {
  return (detail.abilities || []).map(({ ability, is_hidden }) => ({ name: ability.name, url: ability.url, hidden: is_hidden }));
}

function getStats(detail) {
  return Object.fromEntries((detail.stats || []).map(({ stat, base_stat }) => [stat.name, base_stat]));
}

async function loadPokemon(id, version = state.version) {
  const cached = state.listDetails.get(id);
  if (cached?.version === version) return cached;
  const detail = await getJSON(`${API}/pokemon/${id}`);
  const result = {
    id: detail.id,
    name: detail.name,
    speciesId: speciesIdFromUrl(detail.species.url),
    speciesUrl: detail.species.url,
    url: `${API}/pokemon/${detail.id}`,
    sprite: detail.sprites?.front_default || spriteUrl(detail.id),
    artwork: detail.sprites?.other?.["official-artwork"]?.front_default || detail.sprites?.front_default || spriteUrl(detail.id),
    types: getTypes(detail),
    abilities: getAbilities(detail),
    stats: getStats(detail),
    moves: getMovesForVersion(detail.moves, version),
    version,
    height: detail.height,
    weight: detail.weight,
    forms: detail.forms.map((form) => ({ name: form.name, url: form.url })),
  };
  if (version === state.version) state.listDetails.set(id, result);
  return result;
}

async function loadDexMetadata(id) {
  const version = state.version;
  const cached = state.dexMetadata.get(id);
  if (cached?.version === version) return cached;
  const pending = state.dexMetadataRequests.get(id);
  if (pending?.version === version) return pending.promise;
  const request = (async () => {
    const data = await loadPokemon(id, version);
    const species = await getJSON(data.speciesUrl);
    const chain = species.evolution_chain?.url ? await getJSON(species.evolution_chain.url) : null;
    const regionMatch = data.name.match(/-(alola|galar|hisui|paldea)(?:-|$)/);
    const formName = data.name === species.name ? "Default" : data.name.startsWith(`${species.name}-`) ? titleCase(data.name.slice(species.name.length + 1)) : titleCase(data.name);
    let stage = 1;
    let evolutions = [];
    if (chain) {
      const targetId = species.id;
      function findStage(node, depth) {
        const nodeId = Number(node.species.url.match(/\/pokemon-species\/(\d+)\/?$/)?.[1] || 0);
        if (nodeId === targetId) {
          stage = depth;
          evolutions = node.evolves_to.map((child) => child.species.name);
          return true;
        }
        return node.evolves_to.some((child) => findStage(child, depth + 1));
      }
      findStage(chain.chain, 1);
    }
    const metadata = {
      ...data,
      category: species.is_legendary ? "Legendary" : species.is_mythical ? "Mythical" : species.is_baby ? "Baby" : "Standard",
      isMega: /-mega(?:-|$)/.test(data.name),
      region: regionMatch ? titleCase(regionMatch[1]) : "",
      formName,
      generation: generationForId(data.speciesId),
      eggGroups: species.egg_groups.map((group) => group.name),
      evolutionStage: stage,
      previousEvolution: species.evolves_from_species?.name || "",
      evolvesInto: evolutions,
      version,
    };
    if (version === state.version) state.dexMetadata.set(id, metadata);
    return metadata;
  })();
  state.dexMetadataRequests.set(id, { version, promise: request });
  let result;
  try {
    result = await request;
  } finally {
    if (state.dexMetadataRequests.get(id)?.promise === request) state.dexMetadataRequests.delete(id);
  }
  if (version !== state.version) return loadDexMetadata(id);
  return result;
}

async function mapWithLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = { status: "fulfilled", value: await worker(items[index]) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  }));
  return results;
}

async function loadCatalog() {
  const status = $("#dex-status");
  try {
    const results = [];
    let offset = 0;
    let response;
    do {
      state.dexCatalogProgress = results.length;
      status.textContent = `Loading Pokédex catalog… ${results.length.toLocaleString()} loaded`;
      response = await getJSON(`${API}/pokemon?limit=${CATALOG_PAGE_SIZE}&offset=${offset}`);
      results.push(...response.results);
      offset += response.results.length;
    } while (response.next && response.results.length);
    state.dexCatalogProgress = results.length;
    state.dex = results
      .map((item) => ({ id: dexIdFromUrl(item.url), name: item.name, url: item.url }))
      .filter((item) => item.id > 0)
      .sort((a, b) => a.id - b.id);
    state.dex = [...new Map(state.dex.map((item) => [item.id, item])).values()];
    renderDexRuleOptions();
    state.dexCatalogLoading = false;
    renderTeamOverview();
    status.textContent = `${state.dex.length.toLocaleString()} Pokémon and forms found · Loading details…`;
    renderTeam();
    await loadAllDexMetadata();
  } catch (error) {
    state.dexCatalogLoading = false;
    status.innerHTML = `<span class="error-text">${escapeHTML(error.message)}. Check your connection and reload.</span>`;
    $("#dex-rows").innerHTML = `<tr><td colspan="${visibleDexColumnCount()}" class="empty-cell">Pokédex could not be loaded.</td></tr>`;
    applyDexColumnVisibility();
    showToast("Couldn't connect to PokéAPI");
  }
}

async function loadAllDexMetadata() {
  const runId = ++state.dexLoadRunId;
  const entries = state.dex;
  state.dexDetailsLoading = true;
  state.dexDetailProgress = 0;
  state.dexDetailFailures.clear();
  state.dexMetadata.clear();
  $("#dex-status").textContent = `Loading Pokémon details: 0 / ${entries.length.toLocaleString()}`;
  renderDexPage();
  let version = state.version;
  let offset = 0;
  while (offset < entries.length) {
    const batch = entries.slice(offset, offset + DETAIL_BATCH_SIZE);
    const results = await mapWithLimit(batch, 6, (entry) => loadDexMetadata(entry.id));
    if (runId !== state.dexLoadRunId) return;
    if (version !== state.version) {
      version = state.version;
      state.dexMetadata.clear();
      state.dexDetailFailures.clear();
      state.dexDetailProgress = 0;
      offset = 0;
      renderDexPage();
      continue;
    }
    results.forEach((result, index) => {
      if (result.status === "rejected") state.dexDetailFailures.set(batch[index].id, result.reason);
    });
    offset += batch.length;
    state.dexDetailProgress = offset;
    if (offset % DETAIL_RENDER_INTERVAL === 0 || offset >= entries.length) {
      renderDexPage();
      renderTeamOverview();
    }
    else $("#dex-status").textContent = `Loading Pokémon details: ${offset.toLocaleString()} / ${entries.length.toLocaleString()}`;
  }
  if (runId !== state.dexLoadRunId) return;
  state.dexDetailsLoading = false;
  await renderDexPage();
  renderTeamOverview();
  renderTeam();
}

function refreshCachedMovesForVersion(version) {
  if (!state.dex.length || state.dexMetadata.size !== state.dex.length) return false;
  const updates = [];
  for (const [id, metadata] of state.dexMetadata) {
    const detail = state.detailCache.get(`${API}/pokemon/${id}`);
    if (!detail) return false;
    updates.push([id, { ...metadata, moves: getMovesForVersion(detail.moves, version), version }]);
  }
  for (const [id, metadata] of updates) {
    state.dexMetadata.set(id, metadata);
    if (state.listDetails.has(id)) state.listDetails.set(id, metadata);
  }
  state.dexExpandedMoveSet = null;
  state.dexExpandedMoveRequest = null;
  return true;
}

function isSpecialEntry(entry) {
  const data = state.dexMetadata.get(entry.id) || detailFor(entry);
  return isSpecialPokemon(data || entry);
}

function getFilteredCatalog() {
  const search = $("#dex-search").value.trim().toLowerCase();
  const exactId = /^#?\d+$/.test(search) ? Number(search.replace(/^#/, "")) : null;
  const gen = $("#generation-select").value;
  return state.dex.filter((entry) => {
    if (exactId !== null ? entry.id !== exactId : search && !entry.name.includes(search)) return false;
    if (gen !== "all") {
      const [min, max] = GEN_RANGES[gen];
      if (entry.id < min || entry.id > max) return false;
    }
    if (state.hideSpecialPokemon && isSpecialEntry(entry)) return false;
    const listedByRule = state.dexSpeciesRules.some((rule) => matchesPokemonFormRule(entry.name, rule));
    if (state.dexRuleMode === "whitelist" ? !listedByRule : listedByRule) return false;
    return true;
  });
}

function detailFor(entry) {
  return state.listDetails.get(entry.id);
}

function sortValue(row, key) {
  const data = state.dexMetadata.get(row.id) || detailFor(row);
  if (!data) return key === "id" ? row.id : "";
  if (key === "id") return data.speciesId;
  if (key === "name") return data.name;
  if (key === "types" || key === "abilities") return data[key].map((item) => typeof item === "string" ? item : item.name).join(" ");
  if (key === "bst") return Object.values(data.stats).reduce((sum, value) => sum + value, 0);
  if (STAT_KEYS.includes(key)) return data.stats[key] ?? 0;
  if (key === "weight" || key === "height") return data[key] / 10;
  if (key === "region") return data.region || data.formName;
  if (key === "eggGroups" || key === "evolvesInto") return data[key].join(" ");
  if (key === "moves") return data.moves.map((move) => move.name).join(" ");
  return data[key] ?? "";
}

function typePills(types) {
  return `<span class="type-list">${types.map((type) => `<span class="type-pill" style="--type-color:${TYPE_COLORS[type] || "#8793a7"}">${escapeHTML(type)}</span>`).join("")}</span>`;
}

const NUMERIC_DEX_COLUMNS = new Set([
  "id", ...STAT_KEYS, "bst", "weight", "height", "generation", "evolutionStage",
]);
const CHECKLIST_DEX_COLUMNS = new Set(["types", "abilities", "category", "region", "eggGroups"]);
const DEFAULT_HIDDEN_DEX_COLUMNS = [
  "isMega", "weight", "height", "eggGroups", "generation", "evolutionStage",
  "previousEvolution", "evolvesInto",
];
const DEX_COLUMN_LABELS = {
  id: "National Dex number", sprite: "Sprite", name: "Pokémon", types: "Type", abilities: "Abilities",
  hp: "HP", attack: "Attack", defense: "Defense", "special-attack": "Special Attack",
  "special-defense": "Special Defense", speed: "Speed", bst: "BST", isMega: "Mega",
  category: "Category", region: "Region / Form", weight: "Weight", height: "Height",
  eggGroups: "Egg group", generation: "Generation", evolutionStage: "Evolution stage",
  previousEvolution: "Previous evolution", evolvesInto: "Evolves into", moves: "Moves",
};
const TEXT_FILTER_OPERATORS = [
  ["contains", "Contains"], ["notContains", "Does not contain"], ["equals", "Is equal to"],
  ["notEquals", "Is not equal to"], ["isBlank", "Is blank"], ["isNotBlank", "Is not blank"],
];
const NUMERIC_FILTER_OPERATORS = [
  ["equals", "Is equal to"], ["greaterThan", "Is greater than"], ["greaterOrEqual", "Is greater than or equal to"],
  ["lessThan", "Is less than"], ["lessOrEqual", "Is less than or equal to"], ["between", "Is between"],
  ["isBlank", "Is blank"], ["isNotBlank", "Is not blank"],
];

function restoreHiddenDexColumns() {
  try {
    const savedColumns = localStorage.getItem("pokebench-hidden-dex-columns-v1");
    if (savedColumns === null) {
      state.hiddenDexColumns = new Set(DEFAULT_HIDDEN_DEX_COLUMNS);
      return;
    }
    const saved = JSON.parse(savedColumns);
    if (Array.isArray(saved)) {
      state.hiddenDexColumns = new Set(saved.filter((key) => key !== "name"
        && Object.prototype.hasOwnProperty.call(DEX_COLUMN_LABELS, key)));
    }
  } catch (error) {
    console.warn("Saved Pokédex column preferences could not be read.", error);
    showToast("Saved Pokédex columns could not be loaded.");
  }
}

function persistHiddenDexColumns() {
  try {
    localStorage.setItem("pokebench-hidden-dex-columns-v1", JSON.stringify([...state.hiddenDexColumns]));
  } catch (error) {
    console.error("Pokédex column preferences could not be saved.", error);
    showToast(`Pokédex columns could not be saved: ${error.message}`);
  }
}

function normalizeDexRuleName(value) {
  const name = String(value || "").trim().toLowerCase().replace(/[’']/g, "").replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  const megaPrefix = name.match(/^mega-(.+?)(?:-([xyz]))?$/);
  return megaPrefix ? `${megaPrefix[1]}-mega${megaPrefix[2] ? `-${megaPrefix[2]}` : ""}` : name;
}

function resolveDexRuleName(value) {
  const name = normalizeDexRuleName(value);
  const exact = state.dex.find((entry) => normalizeDexRuleName(entry.name) === name);
  if (exact) return exact.name;
  const mega = name.match(/^(.+)-mega(?:-([xyz]))?$/);
  if (mega && state.dex.some((entry) => normalizeDexRuleName(entry.name) === mega[1])) return name;
  return "";
}

function parseDexRuleText(value) {
  const lines = String(value || "")
    .split(/[\r\n,;]+/)
    .map((line) => line.trim().replace(/^(?:[-*•]|\d+[.)])\s*/, ""))
    .filter((line) => line && !/^\d+\s+points?$/i.test(line));
  const resolved = lines.map((line) => ({ line, rule: resolveDexRuleName(line) }));
  return {
    rules: [...new Set(resolved.map(({ rule }) => rule).filter(Boolean))],
    skipped: [...new Set(resolved.filter(({ rule }) => !rule).map(({ line }) => line))],
  };
}

function renderDexSpeciesRules() {
  const summary = $("#dex-species-rules > summary");
  const list = $("#dex-rule-list");
  if (!summary || !list) return;
  const modeLabel = state.dexRuleMode === "whitelist" ? "Whitelist" : "Blacklist";
  const clearButton = $("#dex-rule-clear");
  if (clearButton) {
    clearButton.textContent = `Clear ${modeLabel.toLowerCase()}`;
    clearButton.disabled = state.dexSpeciesRules.length === 0;
  }
  summary.textContent = `Species list · ${modeLabel} (${state.dexSpeciesRules.length})`;
  list.innerHTML = state.dexSpeciesRules.length
    ? state.dexSpeciesRules.map((rule) => `<span class="dex-rule-chip"><span>${escapeHTML(titleCase(rule))}</span><button type="button" data-remove-dex-rule="${escapeHTML(rule)}" aria-label="Remove ${escapeHTML(titleCase(rule))} rule">×</button></span>`).join("")
    : `<p class="dex-rule-empty">${state.dexRuleMode === "whitelist" ? "Whitelist is empty; no Pokémon will show." : "No Pokémon are blacklisted."}</p>`;
}

function persistDexSpeciesRules() {
  try {
    localStorage.setItem("pokebench-dex-species-rules-v1", JSON.stringify({
      mode: state.dexRuleMode,
      rules: state.dexSpeciesRules,
    }));
  } catch (error) {
    showToast(`Species rules could not be saved: ${error.message}`);
  }
}

function initializeDexSpeciesRules() {
  try {
    const saved = JSON.parse(localStorage.getItem("pokebench-dex-species-rules-v1") || "null");
    if (saved && typeof saved === "object") {
      state.dexRuleMode = saved.mode === "whitelist" ? "whitelist" : "blacklist";
      state.dexSpeciesRules = Array.isArray(saved.rules)
        ? [...new Set(saved.rules.map(normalizeDexRuleName).filter(Boolean))]
        : [];
    }
  } catch (error) {
    console.warn("Saved Pokédex species rules could not be read.", error);
  }
  const mode = $("#dex-rule-mode");
  mode.value = state.dexRuleMode;
  renderDexSpeciesRules();
  mode.addEventListener("change", () => {
    state.dexRuleMode = mode.value === "whitelist" ? "whitelist" : "blacklist";
    persistDexSpeciesRules();
    renderDexSpeciesRules();
    renderDexPage();
  });
  $("#dex-rule-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = $("#dex-rule-input");
    const name = resolveDexRuleName(input.value);
    if (!name) {
      showToast("Choose an exact Pokémon or form from the suggestions.");
      input.focus();
      return;
    }
    if (!state.dexSpeciesRules.includes(name)) state.dexSpeciesRules.push(name);
    input.value = "";
    persistDexSpeciesRules();
    renderDexSpeciesRules();
    renderDexPage();
    input.focus();
  });
  const bulkInput = $("#dex-rule-bulk");
  $("#dex-rule-import").addEventListener("click", () => {
    const { rules: parsed, skipped } = parseDexRuleText(bulkInput.value);
    const status = $(".dex-rule-import-status");
    if (!parsed.length) {
      status.textContent = "No Pokémon names matched the loaded Pokédex.";
      return;
    }
    const existing = new Set(state.dexSpeciesRules);
    const added = parsed.filter((name) => !existing.has(name));
    state.dexSpeciesRules = [...existing, ...added];
    persistDexSpeciesRules();
    renderDexSpeciesRules();
    renderDexPage();
    status.textContent = `Added ${added.length} new rule${added.length === 1 ? "" : "s"}; ${parsed.length} unique names matched${skipped.length ? `, ${skipped.length} unrecognized line${skipped.length === 1 ? "" : "s"} skipped` : ""}. Duplicates were combined.`;
  });
  $("#dex-rule-file").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      bulkInput.value = await file.text();
      $(".dex-rule-import-status").textContent = `${file.name} loaded. Review the names, then choose Add names.`;
    } catch (error) {
      $(".dex-rule-import-status").textContent = `Could not read file: ${error.message}`;
    } finally {
      event.target.value = "";
    }
  });
  $("#dex-rule-clear").addEventListener("click", () => {
    if (!state.dexSpeciesRules.length) return;
    state.dexSpeciesRules = [];
    persistDexSpeciesRules();
    renderDexSpeciesRules();
    renderDexPage();
    $(".dex-rule-import-status").textContent = `${state.dexRuleMode === "whitelist" ? "Whitelist" : "Blacklist"} cleared.`;
  });
  $("#dex-rule-list").addEventListener("click", (event) => {
    const remove = event.target.closest("[data-remove-dex-rule]");
    if (!remove) return;
    state.dexSpeciesRules = state.dexSpeciesRules.filter((rule) => rule !== remove.dataset.removeDexRule);
    persistDexSpeciesRules();
    renderDexSpeciesRules();
    renderDexPage();
  });
}

function renderDexRuleOptions() {
  $("#dex-rule-options").innerHTML = state.dex.map((entry) => `<option value="${escapeHTML(entry.name)}" label="${escapeHTML(titleCase(entry.name))}"></option>`).join("");
}

function visibleDexColumnCount() {
  return Math.max(1, Object.keys(DEX_COLUMN_LABELS).length - state.hiddenDexColumns.size + 1);
}

function applyDexColumnVisibility() {
  let style = $("#dex-column-visibility-style");
  if (!style) {
    style = document.createElement("style");
    style.id = "dex-column-visibility-style";
    document.head.append(style);
  }
  const hiddenColumns = [...state.hiddenDexColumns].sort();
  const signature = hiddenColumns.join(" ");
  if (style.dataset.columns !== signature) {
    style.textContent = hiddenColumns.length
      ? `${hiddenColumns.map((key) => `#pokedex-table [data-column="${key}"]`).join(",")} { display: none !important; }`
      : "";
    style.dataset.columns = signature;
  }
  $$(".dex-table td[colspan]").forEach((cell) => {
    cell.colSpan = visibleDexColumnCount();
  });
}

function updateColumnVisibilityLabel() {
  const count = state.hiddenDexColumns.size;
  $("#column-visibility summary").textContent = count ? `Columns (${count} hidden)` : "Columns";
}

function initializeColumnVisibility() {
  restoreHiddenDexColumns();
  const options = $("#column-visibility-options");
  options.innerHTML = Object.entries(DEX_COLUMN_LABELS).map(([key, label]) => {
    const required = key === "name";
    return `<label class="column-visibility-option"><input type="checkbox" data-column-visibility="${key}" ${!state.hiddenDexColumns.has(key) ? "checked" : ""} ${required ? "disabled" : ""}><span>${escapeHTML(label)}${required ? " (required)" : ""}</span></label>`;
  }).join("");
  options.addEventListener("change", (event) => {
    const input = event.target.closest("[data-column-visibility]");
    if (!input) return;
    const key = input.dataset.columnVisibility;
    if (input.checked) state.hiddenDexColumns.delete(key);
    else if (key !== "name") state.hiddenDexColumns.add(key);
    else input.checked = true;
    persistHiddenDexColumns();
    applyDexColumnVisibility();
    updateColumnVisibilityLabel();
  });
  applyDexColumnVisibility();
  updateColumnVisibilityLabel();
}

function getColumnOptions(key) {
  if (key === "types") return TYPE_NAMES;
  const options = new Set();
  for (const data of state.dexMetadata.values()) {
    if (key === "abilities") data.abilities.forEach(({ name }) => options.add(name));
    else if (key === "category") options.add(data.category);
    else if (key === "region") {
      if (data.region) options.add(data.region);
      if (data.formName && data.formName !== "Default") options.add(data.formName);
    } else if (key === "eggGroups") data.eggGroups.forEach((group) => options.add(group));
  }
  if (key === "category") ["Baby", "Legendary", "Mythical", "Standard"].forEach((value) => options.add(value));
  return [...options].sort((a, b) => a.localeCompare(b));
}

function renderColumnMenu(key, anchor) {
  const menu = $("#column-menu");
  const filter = state.dexFilters[key] || {};
  const label = DEX_COLUMN_LABELS[key] || key;
  const numeric = NUMERIC_DEX_COLUMNS.has(key);
  const checklist = CHECKLIST_DEX_COLUMNS.has(key);
  const options = checklist ? getColumnOptions(key) : [];
  const selected = new Set(filter.selectedValues || []);
  const sortAscending = numeric ? "Smallest to largest" : "A to Z";
  const sortDescending = numeric ? "Largest to smallest" : "Z to A";
  const filterControls = checklist
    ? `<label class="column-menu-field">Search options<input class="text-input" data-option-search type="search" value="${escapeHTML(filter.value || "")}" placeholder="Type to find options…"></label><div class="column-options">${options.map((option) => `<label class="column-option"><input type="checkbox" value="${escapeHTML(option)}" ${selected.has(option) ? "checked" : ""}><span>${escapeHTML(titleCase(option))}</span></label>`).join("")}<p class="column-options-empty" ${options.length ? "hidden" : ""}>Options appear as Pokédex entries load.</p></div><p class="column-menu-hint">Choose any values, or apply a typed search. Options are collected from loaded entries.</p>`
    : `<label class="column-menu-field">Filter condition<select data-filter-operator>${(numeric ? NUMERIC_FILTER_OPERATORS : TEXT_FILTER_OPERATORS).map(([value, name]) => `<option value="${value}" ${filter.operator === value ? "selected" : ""}>${name}</option>`).join("")}</select></label><div class="column-filter-values"><input class="text-input" data-filter-value type="${numeric ? "number" : "text"}" ${numeric ? 'step="any"' : ""} value="${escapeHTML(filter.value || "")}" placeholder="${numeric ? "Value" : "Enter text"}" aria-label="${escapeHTML(label)} filter value"><input class="text-input" data-filter-value-to type="number" step="any" value="${escapeHTML(filter.valueTo || "")}" placeholder="And value" aria-label="${escapeHTML(label)} upper range value" ${filter.operator === "between" ? "" : "hidden"}></div>`;
  menu.dataset.key = key;
  menu.innerHTML = `<div class="column-menu-heading"><strong>${escapeHTML(label)}</strong><button type="button" class="icon-button" data-menu-close aria-label="Close column menu">×</button></div><div class="column-sort-actions"><button type="button" data-menu-sort="1">${sortAscending}</button><button type="button" data-menu-sort="-1">${sortDescending}</button></div><form data-column-filter><div class="column-menu-filter-heading">Filter</div>${filterControls}<div class="column-menu-actions"><button class="button button-quiet" type="button" data-menu-clear>Clear</button><button class="button button-primary" type="submit">Apply</button></div></form>`;
  menu.hidden = false;
  updateColumnFilterInputs();
  const bounds = anchor.getBoundingClientRect();
  const menuBounds = menu.getBoundingClientRect();
  const left = Math.max(12, Math.min(bounds.left, window.innerWidth - menuBounds.width - 12));
  const top = Math.max(12, Math.min(bounds.bottom + 6, window.innerHeight - menuBounds.height - 12));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  if (checklist) {
    filterColumnOptions(filter.value || "");
    $('[data-option-search]', menu).focus();
  }
  else $('[data-filter-value]', menu)?.focus();
}

function closeColumnMenu() {
  $("#column-menu").hidden = true;
}

function updateDexHeaderIndicators() {
  $$(".sort-button").forEach((button) => {
    const key = button.dataset.sort;
    $(".sort-indicator", button).textContent = key === state.sort.key ? (state.sort.direction === 1 ? "↑" : "↓") : "";
    $(".filter-indicator", button).hidden = !state.dexFilters[key];
  });
}

function setDexSort(key, direction) {
  state.sort = { key, direction };
  updateDexHeaderIndicators();
  closeColumnMenu();
  renderDexPage();
}

function updateColumnFilterInputs() {
  const menu = $("#column-menu");
  const operator = $("[data-filter-operator]", menu)?.value;
  const isEmptyCondition = operator === "isBlank" || operator === "isNotBlank";
  const firstValue = $("[data-filter-value]", menu);
  const secondValue = $("[data-filter-value-to]", menu);
  if (firstValue) firstValue.hidden = isEmptyCondition;
  if (secondValue) secondValue.hidden = operator !== "between";
}

function filterColumnOptions(query) {
  const normalized = query.trim().toLowerCase();
  let visibleCount = 0;
  const options = $$(".column-option", $("#column-menu"));
  options.forEach((option) => {
    const visible = option.textContent.toLowerCase().includes(normalized);
    option.hidden = !visible;
    if (visible) visibleCount += 1;
  });
  const empty = $(".column-options-empty", $("#column-menu"));
  if (empty) {
    empty.hidden = visibleCount > 0;
    if (!visibleCount) empty.textContent = options.length ? "No matching options." : "Options appear as Pokédex entries load.";
  }
}

function applyColumnFilter(event) {
  event.preventDefault();
  const menu = $("#column-menu");
  const key = menu.dataset.key;
  if (CHECKLIST_DEX_COLUMNS.has(key)) {
    const selectedValues = $$('input[type="checkbox"]:checked', menu).map((input) => input.value);
    const value = $("[data-option-search]", menu).value.trim();
    if (selectedValues.length) state.dexFilters[key] = { selectedValues, value };
    else if (value) state.dexFilters[key] = { operator: "contains", value };
    else delete state.dexFilters[key];
  } else {
    const operator = $("[data-filter-operator]", menu).value;
    const value = $("[data-filter-value]", menu)?.value.trim() || "";
    const valueTo = $("[data-filter-value-to]", menu)?.value.trim() || "";
    if (operator === "isBlank" || operator === "isNotBlank") state.dexFilters[key] = { operator };
    else if (operator === "between" && (!value || !valueTo)) {
      showToast("Enter both values for a between filter.");
      return;
    }
    else if (value) state.dexFilters[key] = { operator, value, valueTo };
    else delete state.dexFilters[key];
  }
  updateDexHeaderIndicators();
  closeColumnMenu();
  renderDexPage();
}

function clearColumnFilter() {
  delete state.dexFilters[$("#column-menu").dataset.key];
  updateDexHeaderIndicators();
  closeColumnMenu();
  renderDexPage();
}

function renderDexPage() {
  const filtered = getFilteredCatalog();
  const visibleColumnCount = visibleDexColumnCount();
  const tbody = $("#dex-rows");
  if (state.dexCatalogLoading) {
    tbody.innerHTML = `<tr><td colspan="${visibleColumnCount}" class="empty-cell">Loading Pokédex catalog… ${state.dexCatalogProgress.toLocaleString()} entries received</td></tr>`;
    $("#dex-status").textContent = `Loading Pokédex catalog… ${state.dexCatalogProgress.toLocaleString()} entries received`;
    applyDexColumnVisibility();
    return;
  }
  const rows = filtered
    .filter((entry) => {
      const data = state.dexMetadata.get(entry.id);
      return data && Object.entries(state.dexFilters).every(([key, filter]) => matchesDexFilter(data, key, filter));
    })
    .map((entry) => ({ entry, value: sortValue(entry, state.sort.key) }))
    .sort((a, b) => {
      const cmp = typeof a.value === "number" && typeof b.value === "number"
        ? a.value - b.value
        : String(a.value).localeCompare(String(b.value));
      return cmp * state.sort.direction;
    })
    .map(({ entry }) => entry);
  const failureCount = state.dexDetailFailures.size;
  const firstFailure = failureCount ? state.dexDetailFailures.values().next().value : null;
  const errorRow = failureCount
    ? `<tr><td colspan="${visibleColumnCount}" class="empty-cell error-text">Couldn't load details for ${failureCount} catalog entry(ies). ${escapeHTML(firstFailure.message)} Results may be incomplete.</td></tr>`
    : "";
  const pokemonRows = rows.map((entry) => {
    const data = state.dexMetadata.get(entry.id);
    const stats = data.stats;
    const bst = Object.values(stats).reduce((sum, value) => sum + value, 0);
    const expanded = state.expandedId === entry.id;
    if (expanded) void loadDexExpandedMoves(entry.id, data.moves, state.version);
    return `<tr class="dex-pokemon-row" data-dex-row-id="${entry.id}" title="Click to add ${escapeHTML(titleCase(data.name))} to a team">
      <td data-column="id">${String(data.speciesId).padStart(3, "0")}</td>
      <td data-column="sprite" class="dex-sprite-cell">${pokemonImage(data.sprite, data.artwork, `${data.name} sprite`)}</td>
      <td data-column="name" class="dex-name-cell">${escapeHTML(data.name)}</td>
      <td data-column="types">${typePills(data.types)}</td>
      <td data-column="abilities" class="mini-abilities">${escapeHTML(data.abilities.map((ability) => ability.name).join(", "))}</td>
      <td data-column="hp">${stats.hp ?? "—"}</td><td data-column="attack">${stats.attack ?? "—"}</td><td data-column="defense">${stats.defense ?? "—"}</td>
      <td data-column="special-attack">${stats["special-attack"] ?? "—"}</td><td data-column="special-defense">${stats["special-defense"] ?? "—"}</td><td data-column="speed">${stats.speed ?? "—"}</td>
      <td data-column="bst"><strong>${bst}</strong></td>
      <td data-column="isMega">${data.isMega ? "Yes" : "No"}</td>
      <td data-column="category">${escapeHTML(data.category)}</td>
      <td data-column="region">${escapeHTML(data.region || (data.formName === "Default" ? "—" : data.formName))}</td>
      <td data-column="weight">${(data.weight / 10).toFixed(1)} kg</td>
      <td data-column="height">${(data.height / 10).toFixed(1)} m</td>
      <td data-column="eggGroups">${escapeHTML(data.eggGroups.map(titleCase).join(", ") || "—")}</td>
      <td data-column="generation">${data.generation}</td>
      <td data-column="evolutionStage">${data.evolutionStage}</td>
      <td data-column="previousEvolution">${escapeHTML(titleCase(data.previousEvolution) || "—")}</td>
      <td data-column="evolvesInto">${escapeHTML(data.evolvesInto.map(titleCase).join(", ") || "—")}</td>
      <td data-column="moves"><button class="text-button move-expand" data-expand-id="${entry.id}" aria-expanded="${expanded}">${expanded ? "Hide" : "Show"} moves</button></td>
      <td class="dex-add-team-cell"><button class="dex-add-team-trigger" type="button" data-add-team-toggle="${entry.id}" aria-label="Add ${escapeHTML(titleCase(data.name))} to a team" title="Add to team">+</button></td></tr>
      ${expanded ? `<tr class="expanded-moves"><td colspan="${visibleColumnCount}"><strong>Learnable in ${escapeHTML(titleCase(state.version))}</strong><input class="dex-move-search" data-dex-move-search type="search" value="${escapeHTML(state.dexExpandedMoveSearch)}" placeholder="Search this Pokémon's moves…" aria-label="Search this Pokémon's moves"><div class="dex-move-set" data-dex-moves="${entry.id}"><p class="muted">Loading move details…</p></div></td></tr>` : ""}`;
  }).join("");
  const noMatches = rows.length ? "" : `<tr><td colspan="${visibleColumnCount}" class="empty-cell">${state.dexDetailsLoading ? "Loading matching Pokémon details…" : "No matching Pokémon."}</td></tr>`;
  tbody.innerHTML = `${errorRow}${pokemonRows}${noMatches}`;
  applyDexColumnVisibility();
  const activeFilters = Object.keys(state.dexFilters).length + ($("#dex-search").value.trim() ? 1 : 0) + ($("#generation-select").value !== "all" ? 1 : 0) + (state.hideSpecialPokemon ? 1 : 0) + (state.dexSpeciesRules.length || state.dexRuleMode === "whitelist" ? 1 : 0);
  const loadingStatus = state.dexDetailsLoading
    ? ` · Loading details ${state.dexDetailProgress.toLocaleString()} / ${state.dex.length.toLocaleString()} (results are partial)`
    : "";
  $("#dex-status").textContent = `${rows.length.toLocaleString()} match(es)${loadingStatus} · ${filtered.length.toLocaleString()} entries in search scope · ${state.dex.length.toLocaleString()} total · ${activeFilters} filter(s) applied${state.hideSpecialPokemon ? " · special Pokémon hidden" : ""}${failureCount ? ` · ${failureCount} detail request(s) failed` : ""}`;
}

function moveEffectText(detail) {
  const entry = detail.effect_entries?.find((item) => item.language.name === "en");
  return (entry?.short_effect || entry?.effect || "No English effect description available.")
    .replace(/\$effect_chance/g, detail.effect_chance ?? "");
}

function renderDexMoveSet(id, version, items, loaded, total) {
  const target = $(`[data-dex-moves="${id}"]`);
  if (!target || state.expandedId !== id || state.version !== version) return;
  const query = state.dexExpandedMoveSearch.trim().toLowerCase();
  const visibleItems = query ? items.filter(({ move, detail }) => {
    const searchable = [move.name, detail?.name, detail?.type?.name, detail ? moveEffectText(detail) : ""];
    return searchable.some((value) => String(value || "").toLowerCase().includes(query));
  }) : items;
  const groups = [
    ["status", "Status moves"],
    ["special", "Special moves"],
    ["physical", "Physical moves"],
  ];
  const groupMarkup = groups.map(([category, label]) => {
    const moves = visibleItems.filter((item) => item.detail?.damage_class?.name === category);
    const emptyLabel = loaded < total ? "Loading moves…" : query ? "No matching moves." : `No ${category} moves.`;
    return `<section class="dex-move-group"><h4>${label} <span>${moves.length}</span></h4><div class="dex-move-cards">${moves.length ? moves.map(({ detail }) => `<article class="dex-move-card"><div class="dex-move-title"><span class="dex-move-name"><strong>${escapeHTML(titleCase(detail.name))}</strong><span class="type-pill" style="--type-color:${TYPE_COLORS[detail.type.name] || "#8793a7"}">${escapeHTML(titleCase(detail.type.name))}</span></span><span>${detail.power ?? "—"} power</span></div><p>${escapeHTML(moveEffectText(detail))}</p></article>`).join("") : `<p class="muted">${emptyLabel}</p>`}</div></section>`;
  }).join("");
  target.innerHTML = `<div class="dex-move-groups">${groupMarkup}</div>${visibleItems.some((item) => item.error) ? `<p class="error-text">${visibleItems.filter((item) => item.error).length} move detail(s) could not be loaded.</p>` : ""}${loaded < total ? `<p class="muted dex-move-progress">Loading move details ${loaded} / ${total}…</p>` : ""}`;
}

async function loadDexExpandedMoves(id, moves, version) {
  const key = `${id}:${version}`;
  if (state.dexExpandedMoveSet?.key === key && state.dexExpandedMoveSet.loaded === state.dexExpandedMoveSet.total) {
    const { items, loaded, total } = state.dexExpandedMoveSet;
    queueMicrotask(() => renderDexMoveSet(id, version, items, loaded, total));
    return;
  }
  if (state.dexExpandedMoveRequest?.key === key) return state.dexExpandedMoveRequest.promise;
  const request = (async () => {
    const items = state.dexExpandedMoveSet?.key === key ? [...state.dexExpandedMoveSet.items] : [];
    if (!moves.length) {
      state.dexExpandedMoveSet = { key, items, loaded: 0, total: 0 };
      queueMicrotask(() => renderDexMoveSet(id, version, items, 0, 0));
      return;
    }
    for (let offset = items.length; offset < moves.length; offset += 12) {
      if (state.expandedId !== id || state.version !== version) return;
      const batch = moves.slice(offset, offset + 12);
      const results = await mapWithLimit(batch, 6, async (move) => ({ move, detail: await getJSON(move.url) }));
      results.forEach((result, index) => {
        items.push(result.status === "fulfilled" ? result.value : { move: batch[index], error: result.reason });
      });
      state.dexExpandedMoveSet = { key, items: [...items], loaded: items.length, total: moves.length };
      renderDexMoveSet(id, version, items, items.length, moves.length);
    }
  })();
  state.dexExpandedMoveRequest = { key, promise: request };
  try {
    await request;
  } finally {
    if (state.dexExpandedMoveRequest?.promise === request) state.dexExpandedMoveRequest = null;
  }
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove("show"), 2300);
}

function persistTeam() {
  const payload = {
    size: state.teamSize,
    teamLevel: state.teamLevel,
    sharedLevel: state.sharedLevel,
    version: state.version,
    team: state.team,
  };
  try {
    let active = state.savedTeams.find((team) => team.id === state.activeTeamId);
    if (!active) {
      active = { id: makeTeamId(), name: "My Team" };
      state.activeTeamId = active.id;
      state.savedTeams.push(active);
    }
    Object.assign(active, payload);
    localStorage.setItem("pokebench-teams-v2", JSON.stringify({ activeTeamId: state.activeTeamId, teams: state.savedTeams }));
    localStorage.setItem("pokebench-team-v1", JSON.stringify(payload));
    renderSavedTeams(false);
  } catch (error) {
    console.error("Team could not be saved to browser storage.", error);
    showToast(`Team could not be saved: ${error.message}`);
  }
}

function makeTeamId() {
  return globalThis.crypto?.randomUUID?.() || `team-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizedTeamData(saved) {
  return {
    size: Math.min(12, Math.max(1, Number(saved?.size) || 6)),
    teamLevel: Math.min(100, Math.max(1, Number(saved?.teamLevel) || 50)),
    sharedLevel: saved?.sharedLevel !== false,
    version: SUPPORTED_VERSIONS.has(saved?.version) ? saved.version : state.version,
    team: Array.isArray(saved?.team) ? saved.team.slice(0, 12).map((member) => ({
      id: Number(member.id),
      level: Math.min(100, Math.max(1, Number(member.level) || 50)),
      ability: typeof member.ability === "string" ? member.ability : "",
      item: typeof member.item === "string" ? member.item : "",
      nature: typeof member.nature === "string" ? member.nature.toLowerCase() : "hardy",
      evs: normalizeEvs(member.evs),
      ivs: cleanStatValues(member.ivs, 31, 31),
      moves: Array.from({ length: 4 }, (_, index) => Array.isArray(member.moves) && typeof member.moves[index] === "string" ? member.moves[index] : ""),
    })).filter((member) => member.id > 0) : [],
  };
}

function applyTeamSnapshot(team, shouldRender = true) {
  const previousVersion = state.version;
  const normalized = normalizedTeamData(team);
  state.teamSize = Math.max(normalized.size, normalized.team.length);
  state.teamLevel = normalized.teamLevel;
  state.sharedLevel = normalized.sharedLevel;
  state.version = normalized.version;
  state.team = normalized.team;
  state.expandedTeamMembers.clear();
  state.listDetails.clear();
  state.teamLoadErrors.clear();
  state.teamLoading.clear();
  if (previousVersion !== state.version) {
    state.dexExpandedMoveSet = null;
    state.dexExpandedMoveRequest = null;
    state.dexExpandedMoveSearch = "";
  }
  $("#team-size").value = state.teamSize;
  $("#shared-level").value = state.teamLevel;
  $("#shared-level-enabled").checked = state.sharedLevel;
  $$('[data-version-select]').forEach((select) => { select.value = state.version; });
  renderSavedTeams();
  if (shouldRender) {
    if (previousVersion !== state.version && !state.dexCatalogLoading && !state.dexDetailsLoading) {
      if (!refreshCachedMovesForVersion(state.version)) void loadAllDexMetadata();
    }
    renderTeam();
  }
}

function renderSavedTeams(syncName = true) {
  const select = $("#saved-team-select");
  const nameInput = $("#saved-team-name");
  if (!select || !nameInput) return;
  select.innerHTML = state.savedTeams.map((team) => `<option value="${escapeHTML(team.id)}">${escapeHTML(team.name || "Untitled team")}</option>`).join("");
  select.value = state.activeTeamId || "";
  const active = state.savedTeams.find((team) => team.id === state.activeTeamId);
  if (syncName) nameInput.value = active?.name || "";
  const heading = $("#active-team-heading");
  if (heading) heading.textContent = active?.name || "Team editor";
  $("#delete-team").disabled = state.savedTeams.length < 2;
}

function renderTeamOverview() {
  const list = $("#team-overview-list");
  if (!list) return;
  list.innerHTML = state.savedTeams.map((team, index) => {
    const teamSize = Math.min(12, Math.max(1, Number(team.size) || 6));
    const members = Array.isArray(team.team) ? team.team : [];
    const memberCards = Array.from({ length: teamSize }, (_, index) => {
      const member = members[index];
      if (!member) return `<div class="overview-member-card overview-member-empty"><span class="overview-empty-sprite">+</span><strong>Empty slot</strong></div>`;
      const id = Number(member.id);
      const data = state.dexMetadata.get(id) || state.listDetails.get(id);
      const catalogEntry = state.dex.find((entry) => entry.id === id);
      const name = data?.name || catalogEntry?.name || `Pokemon ${id}`;
      const level = team.sharedLevel === false ? member.level : team.teamLevel;
      const stats = data?.stats;
      const bst = stats ? Object.values(stats).reduce((sum, value) => sum + value, 0) : null;
      const statMarkup = stats
        ? `${STAT_KEYS.map((key) => `<span>${STAT_LABELS[key]} <b>${stats[key] ?? "-"}</b></span>`).join("")}<span>BST <b>${bst}</b></span>`
        : `<span class="overview-loading">Stats loading...</span>`;
      const evs = STAT_KEYS.filter((key) => member.evs?.[key] > 0).map((key) => `${member.evs[key]} ${STAT_LABELS[key]}`).join(" / ") || "No EV investment";
      const selectedMoves = (member.moves || []).filter(Boolean);
      const moveMarkup = selectedMoves.length
        ? selectedMoves.map((move) => `<span>${escapeHTML(titleCase(move))}</span>`).join("")
        : `<span class="overview-loading">No moves selected</span>`;
      const types = data?.types?.length ? typePills(data.types) : "";
      return `<article class="overview-member-card"><div class="overview-member-top">${pokemonImage(spriteUrl(id), artworkUrl(id), `${titleCase(name)} sprite`)}<div class="overview-member-name"><strong>${escapeHTML(titleCase(name))}</strong><span>#${String(data?.speciesId || id).padStart(3, "0")} - Lv ${level}</span>${types}</div></div><div class="overview-member-meta"><p><span>Ability</span><b>${escapeHTML(titleCase(member.ability || "-"))}</b></p><p><span>Item</span><b>${escapeHTML(member.item ? titleCase(member.item) : "None")}</b></p><p><span>Nature</span><b>${escapeHTML(titleCase(member.nature || "hardy"))}</b></p></div><p class="overview-member-evs"><span>EVs</span><b>${escapeHTML(evs)}</b></p><div class="overview-member-stats">${statMarkup}</div><div class="overview-member-moves">${moveMarkup}</div></article>`;
    }).join("");
    return `<article class="overview-team-card ${team.id === state.activeTeamId ? "selected" : ""}"><header class="overview-team-heading"><div><h2>${escapeHTML(team.name || "Untitled team")}</h2><span>${members.length} / ${teamSize} Pokemon</span></div><div class="overview-team-actions"><button class="button button-quiet team-order-button" type="button" data-move-team="${escapeHTML(team.id)}" data-team-direction="-1" aria-label="Move ${escapeHTML(team.name || "Untitled team")} up" title="Move up" ${index === 0 ? "disabled" : ""}>↑</button><button class="button button-quiet team-order-button" type="button" data-move-team="${escapeHTML(team.id)}" data-team-direction="1" aria-label="Move ${escapeHTML(team.name || "Untitled team")} down" title="Move down" ${index === state.savedTeams.length - 1 ? "disabled" : ""}>↓</button><button class="button button-quiet" type="button" data-open-team="${escapeHTML(team.id)}" aria-label="Open ${escapeHTML(team.name || "Untitled team")}">Open team</button></div></header><div class="overview-member-grid">${memberCards}</div></article>`;
  }).join("") || `<p class="empty-team-list muted">No saved teams yet. Create one to get started.</p>`;
}

function renderDexTeamPicker() {
  const list = $("#dex-team-picker-list");
  const query = $("#dex-team-picker-search").value.trim().toLowerCase();
  const teams = state.savedTeams.filter((team) => String(team.name || "Untitled team").toLowerCase().includes(query));
  list.innerHTML = teams.map((team) => {
    const members = Array.isArray(team.team) ? team.team : [];
    const sprites = members.length
      ? members.map((member) => {
        const id = Number(member.id);
        const name = state.dex.find((entry) => entry.id === id)?.name || `Pokémon ${id}`;
        return `<span class="dex-team-picker-sprite" title="${escapeHTML(titleCase(name))}">${pokemonImage(spriteUrl(id), artworkUrl(id), `${titleCase(name)} sprite`)}</span>`;
      }).join("")
      : `<span class="dex-team-picker-empty">No Pokémon yet</span>`;
    const capacity = Math.max(Number(team.size) || 6, members.length);
    return `<button class="dex-team-choice" type="button" data-choose-dex-team="${escapeHTML(team.id)}"><span class="dex-team-choice-info"><strong>${escapeHTML(team.name || "Untitled team")}</strong><small>${members.length} / ${capacity} Pokémon</small></span><span class="dex-team-picker-sprites">${sprites}</span><span class="dex-team-choice-arrow" aria-hidden="true">›</span></button>`;
  }).join("") || `<p class="dex-team-picker-empty-state">No teams match “${escapeHTML(query)}”.</p>`;
}

function openDexTeamPicker(pokemonId) {
  const pokemon = state.dexMetadata.get(pokemonId) || state.dex.find((entry) => entry.id === pokemonId);
  if (!pokemon) return;
  state.dexTeamPickerPokemonId = pokemonId;
  $("#dex-team-picker-title").textContent = `Add ${titleCase(pokemon.name)} to a team`;
  $("#dex-team-picker-search").value = "";
  renderDexTeamPicker();
  $("#dex-team-picker").showModal();
  $("#dex-team-picker-search").focus();
}

function moveSavedTeam(teamId, direction) {
  const index = state.savedTeams.findIndex((team) => team.id === teamId);
  const targetIndex = index + direction;
  if (index < 0 || targetIndex < 0 || targetIndex >= state.savedTeams.length) return;
  [state.savedTeams[index], state.savedTeams[targetIndex]] = [state.savedTeams[targetIndex], state.savedTeams[index]];
  persistTeam();
  renderTeamOverview();
}

function setTeamEditorOpen(isOpen) {
  $("#team-overview").hidden = isOpen;
  $("#team-editor").hidden = !isOpen;
  if (isOpen) {
    $("#team-calculator-workspace").hidden = true;
    $("#team-editor .builder-layout").hidden = false;
    const toggle = $("#toggle-team-calculator");
    toggle.textContent = "Open Showdown calculator";
    toggle.setAttribute("aria-expanded", "false");
  }
}

function showTeamOverview() {
  persistTeam();
  renderTeamOverview();
  setTeamEditorOpen(false);
}

function openSavedTeam(teamId) {
  const team = state.savedTeams.find((entry) => entry.id === teamId);
  if (!team) return;
  if (state.activeTeamId !== team.id) {
    persistTeam();
    state.activeTeamId = team.id;
    applyTeamSnapshot(team);
    persistTeam();
  } else renderTeam();
  setTeamEditorOpen(true);
}

async function ensureItemOptions() {
  if (state.itemOptions) return state.itemOptions;
  if (state.itemRequest) return state.itemRequest;
  state.itemRequest = (async () => {
    const items = [];
    let offset = 0;
    let page;
    do {
      page = await getJSON(`${API}/item?limit=2000&offset=${offset}`);
      items.push(...page.results.map((item) => item.name));
      offset += page.results.length;
    } while (page.next && page.results.length);
    state.itemOptions = items.sort((a, b) => a.localeCompare(b));
    return state.itemOptions;
  })();
  try {
    return await state.itemRequest;
  } catch (error) {
    showToast(`Could not load items: ${error.message}`);
    return [];
  } finally {
    state.itemRequest = null;
  }
}

function closeTeamSelector() {
  state.selector = null;
  state.selectorRunId += 1;
  const drawer = $("#team-selector-drawer");
  drawer.hidden = true;
  drawer.setAttribute("aria-hidden", "true");
  drawer.classList.remove("open");
}

function syncTeamSelectorPosition() {
  if (!state.selector) return;
  const coverage = $(".coverage-panel");
  const drawer = $("#team-selector-drawer");
  if (!coverage || !drawer) return;
  const bounds = coverage.getBoundingClientRect();
  drawer.style.width = `${Math.max(0, window.innerWidth - bounds.left)}px`;
  drawer.style.right = "0px";
}

function renderTeamSelector() {
  const drawer = $("#team-selector-drawer");
  const selector = state.selector;
  if (!selector) return;
  const member = state.team[selector.index];
  if (!member) return closeTeamSelector();
  const pokemonName = titleCase(state.listDetails.get(member.id)?.name || state.dex.find((entry) => entry.id === member.id)?.name || "Pokémon");
  const query = selector.query.trim().toLowerCase();
  const normalizedQuery = query.replace(/\s+/g, "-");
  let content;
  if (selector.kind === "item") {
    const allItems = state.itemOptions || [];
    const matches = allItems.filter((name) => name.includes(normalizedQuery) || titleCase(name).toLowerCase().includes(query));
    const visible = matches.slice(0, 120);
    content = selector.loading
      ? `<p class="selector-empty">Loading held items…</p>`
      : `<div class="selector-options"><button class="selector-option" type="button" data-select-item=""><span>Remove held item</span></button>${visible.map((name) => `<button class="selector-option" type="button" data-select-item="${escapeHTML(name)}"><span>${escapeHTML(titleCase(name))}</span>${member.item === name ? `<span class="selector-selected">Selected</span>` : ""}</button>`).join("") || `<p class="selector-empty">No matching items.</p>`}</div>${matches.length > visible.length ? `<p class="selector-footnote">Showing 120 of ${matches.length.toLocaleString()} matches. Refine your search to see more.</p>` : ""}`;
  } else {
    const moves = selector.moves || [];
    const filtered = moves.filter(({ name, detail }) => {
      if (query && ![name, name.replace(/-/g, " "), detail?.type?.name, detail ? moveEffectText(detail) : ""].some((value) => String(value || "").toLowerCase().includes(query) || String(value || "").toLowerCase().includes(normalizedQuery))) return false;
      if (selector.category !== "all" && detail?.damage_class?.name !== selector.category) return false;
      if (selector.type !== "all" && detail?.type?.name !== selector.type) return false;
      return true;
    });
    content = `<div class="selector-filters"><label>Move class<select data-selector-category><option value="all">All classes</option><option value="status" ${selector.category === "status" ? "selected" : ""}>Status</option><option value="special" ${selector.category === "special" ? "selected" : ""}>Special</option><option value="physical" ${selector.category === "physical" ? "selected" : ""}>Physical</option></select></label><label>Type<select data-selector-type><option value="all">All types</option>${TYPE_NAMES.map((type) => `<option value="${type}" ${selector.type === type ? "selected" : ""}>${escapeHTML(titleCase(type))}</option>`).join("")}</select></label></div><div class="selector-options move-selector-options"><button class="selector-option" type="button" data-select-move=""><span>Clear move slot</span></button>${filtered.map(({ name, detail }) => {
      const type = detail?.type?.name;
      const category = detail?.damage_class?.name;
      const power = detail?.power == null ? (category === "status" ? "Status" : "—") : `${detail.power} power`;
      return `<button class="selector-option move-selector-option" type="button" data-select-move="${escapeHTML(name)}"><span class="selector-move-heading">${type ? `<span class="type-pill" style="--type-color:${TYPE_COLORS[type] || "#8793a7"}">${escapeHTML(titleCase(type))}</span>` : ""}<strong>${escapeHTML(titleCase(name))}</strong><span class="selector-move-category">${escapeHTML(titleCase(category || "Move"))} · ${escapeHTML(power)}</span></span><span class="selector-move-effect">${escapeHTML(detail ? moveEffectText(detail) : selector.loading ? "Loading move details…" : "Move details unavailable.")}</span></button>`;
    }).join("") || `<p class="selector-empty">No moves match these filters.</p>`}</div>${selector.loading ? `<p class="selector-footnote" data-selector-progress>Loading move details ${selector.loaded || 0} / ${moves.length}…</p>` : ""}`;
  }
  drawer.innerHTML = `<header class="selector-heading"><div><p class="eyebrow">${selector.kind === "move" ? `Learnable moves · ${escapeHTML(pokemonName)}` : `Held item · ${escapeHTML(pokemonName)}`}</p><h2>${selector.kind === "move" ? `Move ${selector.moveIndex + 1}` : "Choose an item"}</h2></div><button class="icon-button" type="button" data-selector-close aria-label="Close selector">×</button></header><label class="selector-search-label" for="team-selector-search">Search ${selector.kind === "move" ? "moves" : "items"}</label><input id="team-selector-search" class="text-input selector-search" type="search" value="${escapeHTML(selector.query)}" placeholder="Search by name${selector.kind === "move" ? ", type, or effect" : ""}" autocomplete="off">${content}`;
  drawer.hidden = false;
  drawer.setAttribute("aria-hidden", "false");
  syncTeamSelectorPosition();
  requestAnimationFrame(() => drawer.classList.add("open"));
}

function focusTeamSelectorSearch() {
  $("#team-selector-search")?.focus({ preventScroll: true });
}

async function openTeamSelector(kind, index, moveIndex = 0) {
  const member = state.team[index];
  if (!member) return;
  const runId = ++state.selectorRunId;
  state.selector = { kind, index, moveIndex, query: "", category: "all", type: "all", loading: kind === "item", loaded: 0, moves: [] };
  renderTeamSelector();
  focusTeamSelectorSearch();
  if (kind === "item") {
    try {
      await ensureItemOptions();
      if (state.selectorRunId !== runId || !state.selector) return;
      state.selector.loading = false;
      renderTeamSelector();
      focusTeamSelectorSearch();
    } catch (error) {
      if (state.selectorRunId === runId) showToast(`Could not load items: ${error.message}`);
    }
    return;
  }
  try {
    const data = await loadPokemon(member.id);
    if (state.selectorRunId !== runId || !state.selector) return;
    const moves = data.moves.map((move) => ({ ...move, detail: null }));
    state.selector.moves = moves;
    state.selector.loading = true;
    renderTeamSelector();
    focusTeamSelectorSearch();
    await mapWithLimit(moves, 8, async (move) => {
      try {
        move.detail = await getJSON(move.url);
        state.moveDetailCache.set(move.url, move.detail);
      } catch (error) { move.error = error; }
      if (state.selectorRunId !== runId || !state.selector) return;
      state.selector.loaded += 1;
      const progress = $("[data-selector-progress]", $("#team-selector-drawer"));
      if (progress) progress.textContent = `Loading move details ${state.selector.loaded} / ${moves.length}…`;
    });
    if (state.selectorRunId !== runId || !state.selector) return;
    state.selector.loading = false;
    renderTeamSelector();
    focusTeamSelectorSearch();
  } catch (error) {
    if (state.selectorRunId === runId) showToast(`Could not load learnable moves: ${error.message}`);
  }
}

function createSavedTeam(name = "New Team", snapshot = null) {
  const team = {
    id: makeTeamId(),
    name: name.trim().slice(0, 48) || "Untitled team",
    ...(snapshot ? normalizedTeamData(snapshot) : normalizedTeamData({ team: [] })),
  };
  state.savedTeams.push(team);
  state.activeTeamId = team.id;
  applyTeamSnapshot(team);
  persistTeam();
  renderTeamOverview();
  return team;
}

function saveActiveTeam() {
  const active = state.savedTeams.find((team) => team.id === state.activeTeamId);
  if (!active) return;
  active.name = $("#saved-team-name").value.trim().slice(0, 48) || "Untitled team";
  persistTeam();
  showToast(`${active.name} saved`);
}

function formatShowdownSpeciesName(name) {
  const normalizedName = String(name || "").toLowerCase().replace(/\s+/g, "-");
  const showdownName = POKEAPI_SPECIES_TO_SHOWDOWN.get(normalizedName);
  return showdownName ? showdownName.split("-").map(titleCase).join("-") : titleCase(name);
}

function formatShowdownSet(member) {
  const data = state.listDetails.get(member.id) || state.dex.find((entry) => entry.id === member.id);
  const name = data?.name ? formatShowdownSpeciesName(data.name) : `Pokémon ${member.id}`;
  const item = member.item ? ` @ ${titleCase(member.item)}` : "";
  const lines = [`${name}${item}`];
  if (member.ability) lines.push(`Ability: ${titleCase(member.ability)}`);
  const level = state.sharedLevel ? state.teamLevel : member.level;
  if (level !== 50) lines.push(`Level: ${level}`);
  const evs = STAT_KEYS.filter((key) => member.evs[key] > 0).map((key) => `${member.evs[key]} ${STAT_LABELS[key]}`);
  if (evs.length) lines.push(`EVs: ${evs.join(" / ")}`);
  const nature = NATURES.find(([natureName]) => natureName.toLowerCase() === member.nature)?.[0] || "Hardy";
  lines.push(`${nature} Nature`);
  const ivs = STAT_KEYS.filter((key) => member.ivs[key] !== 31).map((key) => `${member.ivs[key]} ${STAT_LABELS[key]}`);
  if (ivs.length) lines.push(`IVs: ${ivs.join(" / ")}`);
  member.moves.filter(Boolean).forEach((move) => lines.push(`- ${titleCase(move)}`));
  return lines.join("\n");
}

function exportActiveTeam() {
  $("#team-transfer-text").value = state.team.map(formatShowdownSet).join("\n\n");
}

function parseShowdownTeam(text) {
  const statKeys = { hp: "hp", atk: "attack", attack: "attack", def: "defense", defense: "defense", spa: "special-attack", "sp. atk": "special-attack", spd: "special-defense", "sp. def": "special-defense", spe: "speed", speed: "speed" };
  const blocks = text.trim().split(/\n\s*\n/).filter(Boolean);
  if (!blocks.length) throw new Error("Paste at least one Pokémon set to import.");
  if (blocks.length > 12) throw new Error("A team can contain at most 12 Pokémon.");
  return blocks.map((block) => {
    const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const header = lines.shift() || "";
    const itemMatch = header.match(/\s+@\s+(.+)$/);
    const rawPokemonText = (itemMatch ? header.slice(0, itemMatch.index) : header).trim();
    const names = [rawPokemonText.replace(/\s+\([^)]*\)\s*$/, "").trim(), ...[...rawPokemonText.matchAll(/\(([^)]+)\)/g)].map((match) => match[1]).reverse()];
    const entry = names.map((name) => {
      const normalizedName = name.toLowerCase().replace(/\s+/g, "-");
      const pokeApiName = SHOWDOWN_SPECIES_TO_POKEAPI.get(normalizedName) || normalizedName;
      return state.dex.find((pokemon) => pokemon.name.toLowerCase() === pokeApiName)
        || state.dex.find((pokemon) => pokemon.name.toLowerCase() === normalizedName)
        || state.dex.find((pokemon) => pokemon.name.toLowerCase() === name.toLowerCase());
    }).find(Boolean);
    const pokemonText = names[0];
    if (!entry) throw new Error(`Pokémon not found: ${pokemonText}`);
    const member = makeMember(entry.id, state.listDetails.get(entry.id) || { abilities: [] });
    member.item = itemMatch ? itemMatch[1].trim().toLowerCase().replace(/\s+/g, "-") : "";
    const evs = {};
    const ivs = {};
    const moves = [];
    for (const line of lines) {
      const nature = line.match(/^([a-z-]+) nature$/i);
      if (nature) member.nature = nature[1].toLowerCase();
      else if (/^Ability:\s*/i.test(line)) member.ability = line.replace(/^Ability:\s*/i, "").toLowerCase().replace(/\s+/g, "-");
      else if (/^Level:\s*/i.test(line)) member.level = Math.min(100, Math.max(1, Number(line.replace(/^Level:\s*/i, "")) || 50));
      else if (/^EVs:\s*/i.test(line) || /^IVs:\s*/i.test(line)) {
        const isIvs = /^IVs:/i.test(line);
        const target = isIvs ? ivs : evs;
        const body = line.slice(line.indexOf(":") + 1);
        for (const match of body.matchAll(/(\d+)\s+([a-z. ]+?)(?=\s*\/|$)/gi)) {
          const key = statKeys[match[2].trim().toLowerCase()];
          if (key) target[key] = Number(match[1]);
        }
      } else if (line.startsWith("-")) moves.push(line.slice(1).trim().toLowerCase().replace(/\s+/g, "-"));
    }
    member.evs = normalizeEvs(evs);
    member.ivs = cleanStatValues(ivs, 31, 31);
    member.moves = Array.from({ length: 4 }, (_, index) => moves[index] || "");
    return member;
  });
}

function importActiveTeam() {
  try {
    const members = parseShowdownTeam($("#team-transfer-text").value);
    state.team = members;
    state.teamSize = Math.max(state.teamSize, members.length);
    state.sharedLevel = false;
    state.expandedTeamMembers.clear();
    $("#team-size").value = state.teamSize;
    $("#shared-level-enabled").checked = false;
    persistTeam();
    renderTeam();
    showToast(`Imported ${members.length} Pokémon`);
  } catch (error) {
    showToast(`Could not import team: ${error.message}`);
  }
}

function restoreTeam() {
  try {
    const library = JSON.parse(localStorage.getItem("pokebench-teams-v2") || "null");
    if (Array.isArray(library?.teams) && library.teams.length) {
      state.savedTeams = library.teams.filter((team) => team && typeof team === "object").map((team) => ({
        id: String(team.id || makeTeamId()),
        name: String(team.name || "Untitled team").slice(0, 48),
        ...normalizedTeamData(team),
      }));
      if (!state.savedTeams.length) throw new Error("Saved team library was empty");
      state.activeTeamId = state.savedTeams.some((team) => team.id === library.activeTeamId) ? library.activeTeamId : state.savedTeams[0].id;
    } else {
      const legacy = JSON.parse(localStorage.getItem("pokebench-team-v1") || "null");
      const first = { id: makeTeamId(), name: "My Team", ...normalizedTeamData(legacy || {}) };
      state.savedTeams = [first];
      state.activeTeamId = first.id;
    }
    const active = state.savedTeams.find((team) => team.id === state.activeTeamId) || state.savedTeams[0];
    state.activeTeamId = active.id;
    applyTeamSnapshot(active, false);
  } catch (error) {
    console.warn("Saved team data could not be read.", error);
    showToast("Saved team was invalid and has been ignored");
    const first = { id: makeTeamId(), name: "My Team", ...normalizedTeamData({}) };
    state.savedTeams = [first];
    state.activeTeamId = first.id;
    applyTeamSnapshot(first, false);
  }
}

function initializeVersionSelects() {
  $$('[data-version-select]').forEach((select) => {
    select.innerHTML = VERSION_OPTIONS.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
    select.value = state.version;
  });
}

function cleanStatValues(values, fallback, max) {
  return Object.fromEntries(STAT_KEYS.map((key) => {
    const raw = values?.[key] === undefined ? fallback : Number(values[key]);
    const value = Number.isFinite(raw) ? Math.floor(raw) : fallback;
    return [key, Math.min(max, Math.max(0, value))];
  }));
}

const MEGA_STONE_STEMS = {
  abomasnow: "abomasite",
  alakazam: "alakazite",
  altaria: "altarianite",
  audino: "audinite",
  banette: "banettite",
  blastoise: "blastoisinite",
  diancie: "diancite",
  glalie: "glalitite",
  garchomp: "garchompite",
  gallade: "galladite",
  heracross: "heracronite",
  lopunny: "lopunnite",
  lucario: "lucarionite",
  manectric: "manectite",
  mewtwo: "mewtwonite",
  raichu: "raichunite",
  salamence: "salamencite",
  sableye: "sablenite",
  sceptile: "sceptilite",
  sharpedo: "sharpedonite",
  slowbro: "slowbronite",
  houndoom: "houndoominite",
};

function megaStoneForPokemon(name) {
  const match = String(name || "").toLowerCase().match(/^(.+?)(?:-(?:alola|galar|hisui|paldea))?-mega(?:-([xyz]))?$/);
  if (!match || match[1] === "rayquaza") return "";
  const baseName = match[1];
  const stem = MEGA_STONE_STEMS[baseName] || `${baseName.replace(/e$/, "")}ite`;
  return match[2] ? `${stem}-${match[2]}` : stem;
}

function makeMember(id, data) {
  return {
    id,
    level: state.teamLevel,
    ability: data.abilities[0]?.name || "",
    item: megaStoneForPokemon(data.name),
    nature: "hardy",
    evs: cleanStatValues({}, 0, 252),
    ivs: cleanStatValues({}, 31, 31),
    moves: Array(4).fill(""),
  };
}

async function addToTeam(id, teamId = state.activeTeamId) {
  const targetTeam = state.savedTeams.find((team) => team.id === teamId);
  if (!targetTeam) {
    showToast("Choose a saved team first.");
    return false;
  }
  if (state.activeTeamId !== targetTeam.id) persistTeam();
  const targetMembers = Array.isArray(targetTeam.team) ? targetTeam.team : [];
  if (targetMembers.some((member) => member.id === id)) {
    showToast("That Pokémon is already on your team.");
    return false;
  }
  const targetSize = Math.max(Number(targetTeam.size) || 6, targetMembers.length);
  if (targetMembers.length >= targetSize) {
    showToast(`“${targetTeam.name}” is full (${targetSize} members). Increase its size to add more.`);
    return false;
  }
  if (state.activeTeamId !== targetTeam.id) {
    state.activeTeamId = targetTeam.id;
    applyTeamSnapshot(targetTeam);
    renderTeamOverview();
  }
  try {
    const data = await loadPokemon(id);
    state.team.push(makeMember(id, data));
    persistTeam();
    renderTeam();
    renderTeamOverview();
    showToast(`${titleCase(data.name)} added to “${targetTeam.name}”`);
    return true;
  } catch (error) {
    showToast(`Couldn't load Pokémon: ${error.message}`);
    return false;
  }
}

function calculateStats(data, member) {
  const level = state.sharedLevel ? state.teamLevel : member.level;
  return calculatePokemonStats(data.stats, member, level);
}

function movesForVersion(data) {
  return data.moves;
}

async function loadTeamMembers() {
  return Promise.all(state.team.map(async (member) => {
    try { return { member, data: await loadPokemon(member.id) }; }
    catch (error) { return { member, error }; }
  }));
}

function renderTeam() {
  const teamRenderId = ++state.teamRenderId;
  renderTeamCalculatorSummary();
  const list = $("#team-list");
  const count = $("#team-count");
  const memberIds = new Set(state.team.map((member) => member.id));
  state.expandedTeamMembers.forEach((id) => {
    if (!memberIds.has(id)) state.expandedTeamMembers.delete(id);
  });
  count.textContent = `${state.team.length} / ${state.teamSize} Pokémon`;
  $("#team-size").value = state.teamSize;
  $("#shared-level").disabled = !state.sharedLevel;
  if (!state.team.length) {
    list.innerHTML = `<div class="empty-team"><div><div class="empty-icon">✳</div><strong>Your team is waiting to be built</strong><p class="muted">Search a Pokémon or browse the Pokédex to add your first member.</p></div></div>`;
    renderCoverage([]);
    return;
  }
  const pendingMembers = state.team.filter((member) => !state.listDetails.has(member.id)
    && !state.teamLoading.has(member.id) && !state.teamLoadErrors.has(member.id));
  if (pendingMembers.length) {
    pendingMembers.forEach((member) => state.teamLoading.add(member.id));
    list.innerHTML = state.team.map((member) => `<article class="team-card"><div class="team-card-head"><span class="${state.teamLoadErrors.has(member.id) ? "error-text" : "loading"}">${escapeHTML(state.teamLoadErrors.get(member.id)?.message || "Loading team member…")}</span></div></article>`).join("");
    Promise.allSettled(pendingMembers.map((member) => loadPokemon(member.id))).then((results) => {
      results.forEach((result, index) => {
        const id = pendingMembers[index].id;
        state.teamLoading.delete(id);
        if (result.status === "rejected") state.teamLoadErrors.set(id, result.reason);
        else state.teamLoadErrors.delete(id);
      });
      renderTeam();
    });
    return;
  }
  if (state.team.some((member) => !state.listDetails.has(member.id) && state.teamLoading.has(member.id))) {
    list.innerHTML = state.team.map((member) => `<article class="team-card"><div class="team-card-head"><span class="loading">Loading team member…</span></div></article>`).join("");
    return;
  }
  let removedMoves = false;
  let resetSavedFields = false;
  for (const member of state.team) {
    const data = state.listDetails.get(member.id);
    if (!data) continue;
    if (!data.abilities.some((ability) => ability.name === member.ability)) {
      member.ability = data.abilities[0]?.name || "";
      resetSavedFields = true;
    }
    if (!NATURES.some(([name]) => name.toLowerCase() === member.nature)) {
      member.nature = "hardy";
      resetSavedFields = true;
    }
    const allowed = new Set(data.moves.map((move) => move.name));
    const validMoves = member.moves.map((move) => move && allowed.has(move) ? move : "");
    if (validMoves.some((move, index) => move !== member.moves[index])) {
      member.moves = validMoves;
      removedMoves = true;
    }
  }
  if (removedMoves) {
    persistTeam();
    showToast("Moves unavailable in this version were removed");
  }
  if (resetSavedFields) {
    persistTeam();
    showToast("Unsupported saved ability or nature was reset");
  }
  list.innerHTML = state.team.map((member, index) => {
    const data = state.listDetails.get(member.id);
    if (!data) return `<article class="team-card"><div class="team-card-head"><span class="error-text">${escapeHTML(state.teamLoadErrors.get(member.id)?.message || "Pokémon data unavailable")}</span></div></article>`;
    const availableMoves = movesForVersion(data);
    const stats = calculateStats(data, member);
    const evTotal = Object.values(member.evs).reduce((sum, value) => sum + value, 0);
    const abilities = data.abilities.map((ability) => `<option value="${escapeHTML(ability.name)}" ${member.ability === ability.name ? "selected" : ""}>${escapeHTML(titleCase(ability.name))}${ability.hidden ? " · Hidden" : ""}</option>`).join("");
    const moves = [0, 1, 2, 3].map((moveIndex) => {
      const selected = member.moves[moveIndex] || "";
      const selectedMove = availableMoves.find((move) => move.name === selected);
      const type = state.moveDetailCache.get(selectedMove?.url)?.type?.name;
      return `<button class="move-select selector-trigger" type="button" data-action="open-selector" data-kind="move" data-index="${index}" data-move-index="${moveIndex}" aria-label="Choose move ${moveIndex + 1} for ${escapeHTML(data.name)}"><span>${escapeHTML(selected ? titleCase(selected) : `Choose move ${moveIndex + 1}`)}</span>${type ? `<span class="type-pill" style="--type-color:${TYPE_COLORS[type] || "#8793a7"}">${escapeHTML(titleCase(type))}</span>` : ""}</button><div class="move-effect" id="move-effect-${index}-${moveIndex}"></div>`;
    }).join("");
    const gen = Math.min(VERSION_OPTIONS.findIndex(([version]) => version === state.version) + 1, 9);
    const expanded = state.expandedTeamMembers.has(member.id);
    const level = state.sharedLevel ? state.teamLevel : member.level;
    return `<article class="team-card" data-member-id="${member.id}">
      <div class="team-card-head">
        <div class="team-pokemon">
          <div class="sprite-wrap">${pokemonImage(data.sprite, data.artwork, `${data.name} sprite`)}</div>
          <div><p class="pokemon-name">${escapeHTML(titleCase(data.name))}<span class="pokemon-number">#${String(data.speciesId).padStart(3, "0")}</span></p>${typePills(data.types)}</div>
        </div>
        <div class="team-quick-info" aria-label="Quick build summary">
          <p class="quick-info-meta"><span>${escapeHTML(titleCase(member.ability))}</span><span>${escapeHTML(titleCase(member.nature))}</span><span>Lv ${level}</span></p>
          <div class="calculated-stats">${STAT_KEYS.map((key) => `<span class="stat-chip">${STAT_LABELS[key]} <strong>${stats[key]}</strong></span>`).join("")}</div>
        </div>
        <div class="card-actions">
          <button class="details-toggle" type="button" data-action="toggle-details" data-index="${index}" aria-expanded="${expanded}" aria-controls="team-details-${member.id}">${expanded ? "Hide details ↑" : "Configure ↓"}</button>
          <button class="icon-button danger" data-action="remove" data-index="${index}" title="Remove from team" aria-label="Remove ${escapeHTML(data.name)}">×</button>
        </div>
      </div>
      <div class="team-card-body" id="team-details-${member.id}" ${expanded ? "" : "hidden"}>
        <div class="set-column">
          <label class="set-label">Ability</label>
          <select class="set-select" data-field="ability" data-index="${index}" aria-label="Ability for ${escapeHTML(data.name)}">${abilities}</select>
          <label class="set-label" for="item-${member.id}">Held item</label>
          <button class="set-select item-select selector-trigger" id="item-${member.id}" type="button" data-action="open-selector" data-kind="item" data-index="${index}" aria-label="Choose held item for ${escapeHTML(data.name)}"><span>${escapeHTML(member.item ? titleCase(member.item) : "Choose item")}</span><span aria-hidden="true">⌄</span></button>
          <div class="ability-effect" id="ability-effect-${index}"></div>
          <label class="set-label">Nature</label>
          <select class="set-select" data-field="nature" data-index="${index}" aria-label="Nature for ${escapeHTML(data.name)}" ${gen < 3 ? "disabled" : ""}>${NATURES.map(([name, up, down]) => `<option value="${name.toLowerCase()}" ${member.nature === name.toLowerCase() ? "selected" : ""}>${name}${up ? ` (+${STAT_LABELS[up]}, −${STAT_LABELS[down]})` : ""}</option>`).join("")}</select>
          ${state.sharedLevel ? "" : `<label class="set-label">Level</label><input class="set-number" type="number" min="1" max="100" value="${member.level}" data-field="level" data-index="${index}" aria-label="Level for ${escapeHTML(data.name)}">`}
          <label class="set-label">EVs <span data-ev-total="${index}">(${evTotal} / 510 total · 252 max/stat)</span></label>
          ${renderStatInputs(index, "evs", member.evs, 252)}
          <label class="set-label">IVs <span>(max 31)</span></label>
          ${renderStatInputs(index, "ivs", member.ivs, 31)}
          <label class="set-label base-stats-label">Base stats <span>· BST ${STAT_KEYS.reduce((sum, key) => sum + (data.stats[key] || 0), 0)}</span></label>
          <div class="calculated-stats base-stat-row" aria-label="${escapeHTML(data.name)} base stats">${STAT_KEYS.map((key) => `<span class="stat-chip">${STAT_LABELS[key]} <strong>${data.stats[key] ?? 0}</strong></span>`).join("")}</div>
        </div>
        <div class="set-column">
          <label class="set-label">Moves · ${escapeHTML(titleCase(state.version))}</label>
          ${moves || '<p class="muted">No learnable moves for this version.</p>'}
        </div>
      </div>
    </article>`;
  }).join("");
  loadTeamMembers().then((items) => {
    if (teamRenderId === state.teamRenderId) renderCoverage(items.filter((item) => item.data).map((item) => ({ member: item.member, data: item.data })));
  });
  const selectedMoves = state.team.flatMap((member, index) => member.moves
    .map((move, moveIndex) => move ? { index, moveIndex, move } : null)
    .filter(Boolean));
  mapWithLimit(selectedMoves, 6, async ({ index, moveIndex, move }) => {
    try { await renderSelectedMoveInfo(index, moveIndex, move); }
    catch (error) { showToast(`Move details unavailable: ${error.message}`); }
  });
  mapWithLimit(state.team.map((member, index) => ({ index, member })), 4, async ({ index }) => {
    try { await renderSelectedAbilityInfo(index); }
    catch (error) { showToast(`Ability details unavailable: ${error.message}`); }
  });
}

function renderTeamCalculatorSummary() {
  const list = $("#team-calculator-summary");
  if (!list) return;
  const activeTeam = state.savedTeams.find((team) => team.id === state.activeTeamId);
  $("#team-calculator-name").textContent = $("#saved-team-name").value.trim() || activeTeam?.name || "Team";
  list.innerHTML = state.team.length ? state.team.map((member, index) => {
    const data = state.listDetails.get(member.id) || state.dex.find((entry) => entry.id === member.id);
    if (!data) return `<article class="team-calculator-member"><strong>Pokémon #${member.id}</strong><span class="muted">Details loading…</span></article>`;
    const level = state.sharedLevel ? state.teamLevel : member.level;
    const moves = member.moves.filter(Boolean);
    const evs = STAT_KEYS.filter((key) => member.evs[key] > 0).map((key) => `${STAT_LABELS[key]} ${member.evs[key]}`).join(" · ");
    return `<article class="team-calculator-member">
      <div class="team-calculator-member-heading">${pokemonImage(data.sprite, data.artwork, `${data.name} sprite`, "team-calculator-sprite")}<div><strong>${escapeHTML(titleCase(data.name))}</strong><span>Lv. ${level} · ${escapeHTML(titleCase(member.nature || "hardy"))}</span></div><button class="button button-quiet" type="button" data-copy-calculator-index="${index}" aria-label="Copy ${escapeHTML(titleCase(data.name))} set">Copy set</button></div>
      <div class="team-calculator-types">${typePills(data.types || [])}</div>
      <p><b>Ability</b> ${escapeHTML(titleCase(member.ability || "None"))}</p>
      <p><b>Item</b> ${escapeHTML(member.item ? titleCase(member.item) : "None")}</p>
      ${evs ? `<p><b>EVs</b> ${escapeHTML(evs)}</p>` : ""}
      <p><b>Moves</b> ${moves.length ? moves.map((move) => escapeHTML(titleCase(move))).join(" · ") : "None selected"}</p>
    </article>`;
  }).join("") : '<p class="team-calculator-empty">Add Pokémon to this team to see their sets here.</p>';
}

function fitTeamCalculatorFrame() {
  const workspace = $("#team-calculator-workspace");
  const wrapper = $(".team-calculator-frame-wrap");
  const frame = $("#team-calculator-frame");
  if (!workspace || workspace.hidden || !wrapper || !frame) return;
  const calculatorPage = { width: 1333, height: 1621 };
  const scale = Math.min(1, wrapper.clientWidth / calculatorPage.width);
  wrapper.style.height = `${calculatorPage.height * scale}px`;
  frame.style.width = `${calculatorPage.width}px`;
  frame.style.height = `${calculatorPage.height}px`;
  frame.style.marginLeft = "0";
  frame.style.transform = `scale(${Math.max(0.1, scale)})`;
  frame.style.transformOrigin = "top left";
}

function renderStatInputs(index, kind, values, max) {
  return `<div class="stat-inputs ${kind === "ivs" ? "iv-inputs" : ""}">${STAT_KEYS.map((key) => {
    const value = values[key] ?? (kind === "ivs" ? 31 : 0);
    const remaining = kind === "evs" ? 510 - Object.entries(state.team[index]?.evs || {}).reduce((sum, [otherKey, amount]) => sum + (key === otherKey ? 0 : amount), 0) : max;
    const statMax = Math.max(0, Math.min(max, remaining));
    const sliderMax = Math.floor(statMax / 4) * 4;
    return `<label class="stat-control"><span>${STAT_LABELS[key]}</span><input class="stat-number" type="number" min="0" max="${statMax}" step="1" value="${value}" data-field="${kind}" data-stat="${key}" data-index="${index}" aria-label="${kind.toUpperCase()} ${STAT_LABELS[key]}">${kind === "evs" ? `<input class="ev-slider" type="range" min="0" max="${sliderMax}" step="4" value="${Math.min(value, sliderMax)}" data-field="evs" data-stat="${key}" data-index="${index}" aria-label="EV slider for ${STAT_LABELS[key]}">` : ""}</label>`;
  }).join("")}</div>`;
}

function updateEvControls(index, member) {
  const card = $(`[data-member-id="${member.id}"]`);
  if (!card) return;
  const evTotal = Object.values(member.evs).reduce((sum, value) => sum + value, 0);
  const totalLabel = $(`[data-ev-total="${index}"]`, card);
  if (totalLabel) totalLabel.textContent = `(${evTotal} / 510 total · 252 max/stat)`;
  for (const key of STAT_KEYS) {
    const otherTotal = Object.entries(member.evs).reduce((sum, [otherKey, value]) => sum + (otherKey === key ? 0 : value), 0);
    const max = Math.max(0, Math.min(252, 510 - otherTotal));
    const number = $(`input[type="number"][data-field="evs"][data-stat="${key}"]`, card);
    const slider = $(`input[type="range"][data-field="evs"][data-stat="${key}"]`, card);
    if (number) {
      number.max = String(max);
      number.value = String(member.evs[key]);
    }
    if (slider) {
      const sliderMax = Math.floor(max / 4) * 4;
      slider.max = String(sliderMax);
      slider.value = String(Math.min(member.evs[key], sliderMax));
    }
  }
  const data = state.listDetails.get(member.id);
  if (data) {
    const stats = calculateStats(data, member);
    const chips = $(".calculated-stats", card);
    if (chips) chips.innerHTML = STAT_KEYS.map((key) => `<span class="stat-chip">${STAT_LABELS[key]} <strong>${stats[key]}</strong></span>`).join("");
  }
}

function handleEvSliderInput(event) {
  const slider = event.target.closest('input[type="range"][data-field="evs"]');
  if (!slider) return;
  const index = Number(slider.dataset.index);
  const member = state.team[index];
  if (!member) return;
  const key = slider.dataset.stat;
  const otherTotal = Object.entries(member.evs).reduce((sum, [otherKey, value]) => sum + (otherKey === key ? 0 : value), 0);
  member.evs[key] = Math.max(0, Math.min(252, 510 - otherTotal, Number(slider.value) || 0));
  updateEvControls(index, member);
}

function renderCoverage(team) {
  const coverageRunId = ++state.coverageRunId;
  const defensive = $("#defensive-coverage");
  const offensive = $("#offensive-coverage");
  if (!team.length) {
    defensive.innerHTML = `<p class="coverage-heading">Defensive matchup</p><p class="offensive-empty">Add Pokémon to see team weaknesses and resistances.</p>`;
    offensive.innerHTML = `<p class="coverage-heading">Offensive move coverage</p><p class="offensive-empty">Choose attacking moves to see what they hit super effectively.</p>`;
    return;
  }
  const defenders = team.map(({ data }) => data.types);
  const matchups = TYPE_NAMES.map((attackType) => {
    const values = defenders.map((types) => typeEffectiveness(attackType, types));
    return {
      type: attackType,
      weak: values.filter((value) => value > 1).length,
      resist: values.filter((value) => value > 0 && value < 1).length,
      immune: values.filter((value) => value === 0).length,
    };
  });
  const matchupGroups = [
    { key: "weak", label: "Weak to", className: "weak" },
    { key: "resist", label: "Resists", className: "resist" },
    { key: "immune", label: "Immune to", className: "immune" },
  ];
  defensive.innerHTML = `<div class="coverage-heading"><span>Defensive matchup</span><span>${team.length} Pokémon</span></div><p class="coverage-note">Pokémon affected by each type. Modern type chart; historical type-chart differences and battle modifiers are not applied.</p><div class="defensive-matchups">${matchupGroups.map(({ key, label, className }) => {
    const entries = matchups.filter((matchup) => matchup[key] > 0);
    return `<section class="matchup-category ${className}"><h3>${label}</h3><div class="matchup-types">${entries.length ? entries.map(({ type, [key]: count }) => `<span class="matchup-type" aria-label="${count} Pokémon ${label.toLowerCase()} ${escapeHTML(type)}"><span class="type-pill" style="--type-color:${TYPE_COLORS[type]}">${escapeHTML(type)}</span><b>${count}</b></span>`).join("") : `<span class="matchup-empty">None</span>`}</div></section>`;
  }).join("")}</div>`;
  const selectedMoveNames = new Set(team.flatMap(({ member }) => member.moves.filter(Boolean)));
  const moveEntries = team.flatMap(({ member, data }) => member.moves.filter(Boolean).map((name) => {
    const move = data.moves.find((candidate) => candidate.name === name);
    return move ? { ...move, pokemon: data.name } : null;
  })).filter(Boolean);
  const moveTypes = new Map();
  const uniqueMoves = [...new Map(moveEntries.map((move) => [move.name, move])).values()];
  mapWithLimit(uniqueMoves, 6, async (move) => {
    try {
      const details = await getJSON(move.url);
      if (coverageRunId !== state.coverageRunId || !selectedMoveNames.has(move.name)) return;
      moveTypes.set(move.name, details.damage_class.name === "status" ? "" : details.type.name);
      renderOffensiveCoverage(moveTypes);
    } catch (error) {
      if (coverageRunId !== state.coverageRunId) return;
      moveTypes.set(move.name, "");
      renderOffensiveCoverage(moveTypes);
      showToast(`Coverage unavailable for ${titleCase(move.name)}: ${error.message}`);
    }
  }).then(() => {
    if (coverageRunId === state.coverageRunId) renderOffensiveCoverage(moveTypes, selectedMoveNames.size);
  });
  renderOffensiveCoverage(moveTypes, selectedMoveNames.size);
}

function renderOffensiveCoverage(moveTypes, selectedCount = null) {
  const teamSelectedCount = new Set(state.team.flatMap((member) => member.moves.filter(Boolean))).size;
  if (selectedCount === null) selectedCount = teamSelectedCount;
  const uniqueTypes = [...new Set([...moveTypes.values()].filter(Boolean))];
  if (!selectedCount) {
    $("#offensive-coverage").innerHTML = `<div class="coverage-heading">Offensive move coverage</div><p class="offensive-empty">Choose attacking moves to see what they hit super effectively.</p>`;
    return;
  }
  const covered = TYPE_NAMES.filter((defending) => uniqueTypes.some((attacking) => typeEffectiveness(attacking, [defending]) > 1));
  const moveDataComplete = moveTypes.size >= selectedCount;
  const detail = uniqueTypes.length
    ? `${covered.length} / 18 defending types hit super effectively`
    : moveDataComplete
      ? "No selected attacking moves provide type coverage; status moves are excluded."
      : "Reading selected move data…";
  const attackTypes = [...moveTypes.values()].filter(Boolean);
  const resistanceCounts = TYPE_NAMES.map((defending) => ({
    type: defending,
    resisted: attackTypes.filter((attacking) => {
      const effectiveness = typeEffectiveness(attacking, [defending]);
      return effectiveness > 0 && effectiveness < 1;
    }).length,
    immune: attackTypes.filter((attacking) => typeEffectiveness(attacking, [defending]) === 0).length,
  }));
  const mostResisted = Math.max(0, ...resistanceCounts.map(({ resisted }) => resisted));
  const mostResistantTypes = resistanceCounts.filter(({ resisted }) => resisted === mostResisted && resisted > 0);
  const immuneTypes = resistanceCounts.filter(({ immune }) => immune > 0);
  const matchupSummary = !moveDataComplete
    ? `<p class="offensive-empty">Calculating move matchups…</p>`
    : !attackTypes.length
      ? `<p class="offensive-empty">No selected damaging moves to compare.</p>`
      : `<div class="resistance-group"><span class="resistance-label">Resists the most</span><div class="resistance-types">${mostResistantTypes.length ? mostResistantTypes.map(({ type, resisted }) => `<span class="resistance-result"><span class="type-pill" style="--type-color:${TYPE_COLORS[type]}">${escapeHTML(type)}</span><b>${resisted} / ${attackTypes.length} moves resisted</b></span>`).join("") : `<span class="offensive-empty">No type resists the selected moves.</span>`}</div></div><div class="resistance-group"><span class="resistance-label">Immune to</span><div class="resistance-types">${immuneTypes.length ? immuneTypes.map(({ type, immune }) => `<span class="resistance-result"><span class="type-pill" style="--type-color:${TYPE_COLORS[type]}">${escapeHTML(type)}</span><b>${immune} ${immune === 1 ? "move" : "moves"}</b></span>`).join("") : `<span class="offensive-empty">No immunities.</span>`}</div></div>`;
  $("#offensive-coverage").innerHTML = `<div class="coverage-heading"><span>Offensive move coverage</span><span>${uniqueTypes.length} move type${uniqueTypes.length === 1 ? "" : "s"}</span></div><div class="offensive-list">${uniqueTypes.length ? uniqueTypes.map((type) => `<span class="type-pill" style="--type-color:${TYPE_COLORS[type]}">${escapeHTML(type)}</span>`).join("") : `<span class="offensive-empty">${escapeHTML(detail)}</span>`}</div><p class="muted">${uniqueTypes.length ? escapeHTML(detail) : ""}</p><div class="offensive-resistance">${matchupSummary}</div>`;
}

async function renderSelectedMoveInfo(index, moveIndex, moveName) {
  const member = state.team[index];
  if (!member) return;
  const data = await loadPokemon(member.id);
  if (state.team[index] !== member) return;
  const move = data.moves.find((item) => item.name === moveName);
  if (!move) return;
  const detail = await getJSON(move.url);
  if (state.team[index] !== member) return;
  const effect = moveEffectText(detail);
  const target = $(`#move-effect-${index}-${moveIndex}`);
  if (!target || member.moves[moveIndex] !== moveName) return;
  const type = detail.type?.name;
  target.innerHTML = `<div class="move-detail"><div class="move-summary">${type ? `<span class="type-pill" style="--type-color:${TYPE_COLORS[type] || "#8793a7"}">${escapeHTML(titleCase(type))}</span>` : ""}<strong>${escapeHTML(titleCase(moveName))} · ${escapeHTML(detail.power ?? "—")} power · ${escapeHTML(detail.accuracy ?? "—")}% acc</strong></div><p>${escapeHTML(effect)}</p></div>`;
}

async function renderSelectedAbilityInfo(index) {
  const member = state.team[index];
  if (!member) return;
  const data = await loadPokemon(member.id);
  if (state.team[index] !== member) return;
  const ability = data.abilities.find((item) => item.name === member.ability);
  if (!ability) return;
  const details = await getJSON(ability.url);
  if (state.team[index] !== member) return;
  const description = details.effect_entries?.find((entry) => entry.language.name === "en")?.short_effect
    || details.flavor_text_entries?.find((entry) => entry.language.name === "en")?.flavor_text
    || "No English description available.";
  const target = $(`#ability-effect-${index}`);
  if (target && member.ability === ability.name) target.innerHTML = `<p class="muted">${escapeHTML(description.replace(/\n|\f/g, " "))}</p>`;
}

function renderSearchResults(query) {
  const results = $("#add-results");
  if (!query.trim() || !state.dex.length) { results.innerHTML = ""; return; }
  const search = query.trim().toLowerCase();
  const matches = state.dex.filter((entry) => entry.name.includes(search) || String(entry.id) === search.replace(/^#/, "")).slice(0, 6);
  results.innerHTML = matches.map((entry) => `<button class="search-result" type="button" role="option" data-select-id="${entry.id}">${pokemonImage(spriteUrl(entry.id), artworkUrl(entry.id), `${entry.name} sprite`)}<span>${escapeHTML(titleCase(entry.name))}</span><small>#${String(entry.id).padStart(3, "0")}</small></button>`).join("")
    || `<p class="muted">No Pokémon match “${escapeHTML(query)}”.</p>`;
}

function submitTeamSearch() {
  const input = $("#add-search");
  const query = input.value.trim().toLowerCase();
  if (!query) {
    showToast("Enter a Pokémon name or National Dex number.");
    input.focus();
    return;
  }
  const normalizedQuery = query.replace(/^#/, "");
  const exactMatch = state.dex.find((entry) => entry.name.toLowerCase() === query || String(entry.id) === normalizedQuery);
  const matches = exactMatch ? [exactMatch] : state.dex.filter((entry) => entry.name.includes(query));
  if (matches.length !== 1) {
    renderSearchResults(input.value);
    showToast(matches.length ? "Choose a Pokémon suggestion to add it." : "No Pokémon match that search.");
    return;
  }
  addToTeam(matches[0].id);
  input.value = "";
  $("#add-results").innerHTML = "";
}

function switchView(view) {
  const currentView = state.activeView;
  if (currentView) state.viewScrollPositions.set(currentView, window.scrollY);
  if (currentView === "builder") persistTeam();

  $$(".tab").forEach((tab) => {
    const active = tab.dataset.view === view;
    tab.classList.toggle("active", active);
    if (active) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  });
  $$(".view").forEach((section) => section.classList.toggle("active", section.id === `${view}-view`));
  if (view === "pokedex") renderDexPage();
  state.activeView = view;
  requestAnimationFrame(() => window.scrollTo({ top: state.viewScrollPositions.get(view) || 0, behavior: "auto" }));
}

function handleTeamChange(event) {
  const control = event.target.closest("[data-field]");
  if (!control) return;
  const index = Number(control.dataset.index);
  const member = state.team[index];
  if (!member) return;
  const field = control.dataset.field;
  if (field === "evs" || field === "ivs") {
    const max = field === "evs" ? Math.min(252, 510 - Object.entries(member.evs).reduce((total, [key, value]) => total + (key === control.dataset.stat ? 0 : value), 0)) : 31;
    const parsed = Number(control.value);
    member[field][control.dataset.stat] = Math.min(max, Math.max(0, Number.isFinite(parsed) ? parsed : 0));
  } else if (field === "level") member.level = Math.min(100, Math.max(1, Number(control.value) || 50));
  else if (field === "ability" || field === "nature") member[field] = control.value;
  renderTeam();
  persistTeam();
}

function initializeEvents() {
  document.addEventListener("error", handlePokemonImageError, true);
  $$(".tab").forEach((tab) => tab.addEventListener("click", () => switchView(tab.dataset.view)));
  $$("[data-open-pokedex]").forEach((button) => button.addEventListener("click", () => switchView("pokedex")));
  initializeColumnVisibility();
  initializeDexSpeciesRules();
  $$('[data-version-select]').forEach((select) => select.addEventListener("change", (event) => {
    state.version = event.target.value;
    state.dexExpandedMoveSearch = "";
    $$('[data-version-select]').forEach((otherSelect) => { otherSelect.value = state.version; });
    if (!state.dexDetailsLoading && refreshCachedMovesForVersion(state.version)) {
      renderTeam();
      renderDexPage();
      persistTeam();
      return;
    }
    state.listDetails.clear();
    state.dexMetadata.clear();
    state.teamLoadErrors.clear();
    renderTeam();
    if (!state.dexCatalogLoading) {
      if (state.dexDetailsLoading) {
        state.dexDetailFailures.clear();
        state.dexDetailProgress = 0;
        renderDexPage();
      } else loadAllDexMetadata();
    }
    persistTeam();
  }));
  $("#generation-select").addEventListener("change", () => { state.generation = $("#generation-select").value; renderDexPage(); });
  $("#dex-search").addEventListener("input", () => {
    clearTimeout(state.dexSearchTimer);
    state.dexSearchTimer = setTimeout(renderDexPage, DEX_SEARCH_DEBOUNCE_MS);
  });
  const specialToggle = $("#hide-special-pokemon");
  if (specialToggle) {
    specialToggle.checked = state.hideSpecialPokemon;
    specialToggle.addEventListener("change", () => {
      state.hideSpecialPokemon = specialToggle.checked;
      renderDexPage();
    });
  }
  $(".dex-table thead").addEventListener("click", (event) => {
    const button = event.target.closest(".sort-button");
    if (button) renderColumnMenu(button.dataset.sort, button);
  });
  $("#column-menu").addEventListener("click", (event) => {
    if (event.target.closest("[data-menu-close]")) closeColumnMenu();
    else if (event.target.closest("[data-menu-clear]")) clearColumnFilter();
    else {
      const sortButton = event.target.closest("[data-menu-sort]");
      if (sortButton) setDexSort($("#column-menu").dataset.key, Number(sortButton.dataset.menuSort));
    }
  });
  $("#column-menu").addEventListener("submit", applyColumnFilter);
  $("#column-menu").addEventListener("change", (event) => {
    if (event.target.matches("[data-filter-operator]")) updateColumnFilterInputs();
  });
  $("#column-menu").addEventListener("input", (event) => {
    if (event.target.matches("[data-option-search]")) filterColumnOptions(event.target.value);
  });
  document.addEventListener("click", (event) => {
    if ($("#column-menu").hidden || $("#column-menu").contains(event.target) || event.target.closest(".sort-button")) return;
    closeColumnMenu();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeColumnMenu();
  });
  updateDexHeaderIndicators();
  $("#dex-rows").addEventListener("click", (event) => {
    const teamToggle = event.target.closest("[data-add-team-toggle]");
    if (teamToggle) {
      openDexTeamPicker(Number(teamToggle.dataset.addTeamToggle));
      return;
    }
    const expand = event.target.closest("[data-expand-id]");
    if (expand) {
      const id = Number(expand.dataset.expandId);
      if (state.expandedId !== id) state.dexExpandedMoveSearch = "";
      state.expandedId = state.expandedId === id ? null : id;
      renderDexPage();
      return;
    }
    const pokemonRow = event.target.closest("[data-dex-row-id]");
    if (pokemonRow) openDexTeamPicker(Number(pokemonRow.dataset.dexRowId));
  });
  $("#dex-rows").addEventListener("input", (event) => {
    const search = event.target.closest("[data-dex-move-search]");
    if (!search) return;
    state.dexExpandedMoveSearch = search.value;
    const id = state.expandedId;
    const data = state.dexMetadata.get(id);
    const key = `${id}:${state.version}`;
    const moveSet = state.dexExpandedMoveSet?.key === key ? state.dexExpandedMoveSet : null;
    if (data) renderDexMoveSet(id, state.version, moveSet?.items || [], moveSet?.loaded || 0, data.moves.length);
  });
  $("#dex-team-picker-search").addEventListener("input", renderDexTeamPicker);
  $("#dex-team-picker-list").addEventListener("click", (event) => {
    const choice = event.target.closest("[data-choose-dex-team]");
    if (!choice) return;
    const pokemonId = state.dexTeamPickerPokemonId;
    const teamId = choice.dataset.chooseDexTeam;
    void addToTeam(pokemonId, teamId).then((added) => {
      if (added) $("#dex-team-picker").close();
    });
  });
  $("#dex-team-picker-close").addEventListener("click", () => $("#dex-team-picker").close());
  $("#dex-team-picker").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  $("#add-search").addEventListener("input", (event) => renderSearchResults(event.target.value));
  $("#add-team-form").addEventListener("submit", (event) => {
    event.preventDefault();
    submitTeamSearch();
  });
  $("#add-results").addEventListener("click", (event) => {
    const result = event.target.closest("[data-select-id]");
    if (!result) return;
    const pokemon = state.dex.find((entry) => entry.id === Number(result.dataset.selectId));
    if (!pokemon) return;
    $("#add-search").value = "";
    $("#add-results").innerHTML = "";
    void addToTeam(pokemon.id);
  });
  $("#team-list").addEventListener("change", handleTeamChange);
  $("#team-list").addEventListener("input", handleEvSliderInput);
  $("#team-list").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const index = Number(button.dataset.index);
    if (button.dataset.action === "open-selector") {
      void openTeamSelector(button.dataset.kind, index, Number(button.dataset.moveIndex || 0));
    } else if (button.dataset.action === "remove") {
      state.expandedTeamMembers.delete(state.team[index]?.id);
      state.team.splice(index, 1);
      renderTeam();
      persistTeam();
    } else if (button.dataset.action === "toggle-details") {
      const memberId = state.team[index]?.id;
      if (memberId === undefined) return;
      if (state.expandedTeamMembers.has(memberId)) state.expandedTeamMembers.delete(memberId);
      else state.expandedTeamMembers.add(memberId);
      renderTeam();
    }
  });
  const selectorDrawer = $("#team-selector-drawer");
  window.addEventListener("resize", syncTeamSelectorPosition);
  selectorDrawer.addEventListener("click", (event) => {
    if (event.target.closest("[data-selector-close]")) {
      closeTeamSelector();
      return;
    }
    const item = event.target.closest("[data-select-item]");
    const move = event.target.closest("[data-select-move]");
    if (!item && !move) return;
    const selector = state.selector;
    const member = selector && state.team[selector.index];
    if (!member) return closeTeamSelector();
    if (item) member.item = item.dataset.selectItem;
    if (move) member.moves[selector.moveIndex] = move.dataset.selectMove;
    closeTeamSelector();
    renderTeam();
    persistTeam();
  });
  selectorDrawer.addEventListener("input", (event) => {
    if (!event.target.matches(".selector-search") || !state.selector) return;
    state.selector.query = event.target.value;
    const selectionStart = event.target.selectionStart;
    renderTeamSelector();
    const search = $(".selector-search", selectorDrawer);
    search?.focus();
    if (selectionStart !== null) search?.setSelectionRange(selectionStart, selectionStart);
  });
  selectorDrawer.addEventListener("change", (event) => {
    if (!state.selector) return;
    if (event.target.matches("[data-selector-category]")) state.selector.category = event.target.value;
    else if (event.target.matches("[data-selector-type]")) state.selector.type = event.target.value;
    else return;
    renderTeamSelector();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.selector) closeTeamSelector();
  });
  $("#team-size").addEventListener("change", (event) => {
    state.teamSize = Math.min(12, Math.max(1, Number(event.target.value) || 6));
    if (state.team.length > state.teamSize) {
      state.team.length = state.teamSize;
      showToast(`Team trimmed to ${state.teamSize} members`);
    }
    renderTeam();
    persistTeam();
  });
  $("#shared-level-enabled").addEventListener("change", (event) => {
    const wasShared = state.sharedLevel;
    state.sharedLevel = event.target.checked;
    if (wasShared && !state.sharedLevel) state.team.forEach((member) => { member.level = state.teamLevel; });
    renderTeam();
    persistTeam();
  });
  $("#shared-level").addEventListener("change", (event) => {
    state.teamLevel = Math.min(100, Math.max(1, Number(event.target.value) || 50));
    renderTeam();
    persistTeam();
  });
  $("#clear-team").addEventListener("click", () => {
    if (!state.team.length) return;
    state.team = [];
    state.expandedTeamMembers.clear();
    renderTeam();
    persistTeam();
    showToast("Team cleared");
  });
  $("#saved-team-select").addEventListener("change", (event) => {
    const selectedId = event.target.value;
    persistTeam();
    const next = state.savedTeams.find((team) => team.id === selectedId);
    if (!next) return;
    state.activeTeamId = next.id;
    applyTeamSnapshot(next);
    persistTeam();
  });
  $("#new-team").addEventListener("click", () => createSavedTeam());
  $("#overview-new-team").addEventListener("click", () => {
    createSavedTeam();
    setTeamEditorOpen(true);
  });
  $("#team-overview-list").addEventListener("click", (event) => {
    const reorder = event.target.closest("[data-move-team]");
    if (reorder) {
      moveSavedTeam(reorder.dataset.moveTeam, Number(reorder.dataset.teamDirection));
      return;
    }
    const card = event.target.closest("[data-open-team]");
    if (card) openSavedTeam(card.dataset.openTeam);
  });
  $("#back-to-teams").addEventListener("click", showTeamOverview);
  $("#toggle-team-calculator").addEventListener("click", (event) => {
    const workspace = $("#team-calculator-workspace");
    const builder = $("#team-editor .builder-layout");
    const isOpening = workspace.hidden;
    workspace.hidden = !isOpening;
    builder.hidden = isOpening;
    event.currentTarget.textContent = isOpening ? "Edit team" : "Open Showdown calculator";
    event.currentTarget.setAttribute("aria-expanded", String(isOpening));
    if (isOpening) {
      renderTeamCalculatorSummary();
      const frame = $("#team-calculator-frame");
      if (!frame.src || frame.src === window.location.href) frame.src = frame.dataset.src;
      const frameWrap = $(".team-calculator-frame-wrap");
      if (!teamCalculatorFitObserver && "ResizeObserver" in window) {
        teamCalculatorFitObserver = new ResizeObserver(fitTeamCalculatorFrame);
        teamCalculatorFitObserver.observe(frameWrap);
      }
      requestAnimationFrame(fitTeamCalculatorFrame);
    }
  });
  $("#export-team-to-calculator").addEventListener("click", async () => {
    if (!state.team.length) {
      showToast("Add at least one Pokémon before exporting this team.");
      return;
    }
    exportActiveTeam();
    const text = $("#team-transfer-text").value;
    try {
      await navigator.clipboard.writeText(text);
      showToast("Team copied. Paste it into the calculator’s Import / Export box.");
    } catch {
      const transfer = $(".team-transfer");
      transfer.open = true;
      $("#team-transfer-text").focus();
      $("#team-transfer-text").select();
      showToast("Clipboard access was blocked. Team text is selected below; copy it, then paste into the calculator.");
    }
  });
  $("#team-calculator-summary").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-copy-calculator-index]");
    if (!button) return;
    const member = state.team[Number(button.dataset.copyCalculatorIndex)];
    if (!member) return;
    const text = formatShowdownSet(member);
    const data = state.listDetails.get(member.id) || state.dex.find((entry) => entry.id === member.id);
    const name = data?.name ? titleCase(data.name) : `Pokémon ${member.id}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${name} copied. Paste it into either Pokémon slot in the calculator.`);
    } catch {
      const transfer = $(".team-transfer");
      transfer.open = true;
      $("#team-transfer-text").value = text;
      $("#team-transfer-text").focus();
      $("#team-transfer-text").select();
      showToast("Clipboard access was blocked. The set is selected below; copy it, then paste into the calculator.");
    }
  });
  $("#save-team").addEventListener("click", saveActiveTeam);
  $("#saved-team-name").addEventListener("change", saveActiveTeam);
  $("#delete-team").addEventListener("click", () => {
    if (state.savedTeams.length < 2) return;
    if (!window.confirm("Delete this saved team? This cannot be undone.")) return;
    const index = state.savedTeams.findIndex((team) => team.id === state.activeTeamId);
    state.savedTeams = state.savedTeams.filter((team) => team.id !== state.activeTeamId);
    const next = state.savedTeams[Math.max(0, index - 1)];
    state.activeTeamId = next.id;
    applyTeamSnapshot(next);
    persistTeam();
    showToast("Team deleted");
  });
  $("#export-team").addEventListener("click", () => {
    exportActiveTeam();
    $("#team-transfer-text").focus();
    $("#team-transfer-text").select();
  });
  $("#import-team").addEventListener("click", importActiveTeam);
}

initializeVersionSelects();
restoreTeam();
initializeEvents();
showTeamOverview();
loadCatalog();
