import { NATURES, STAT_KEYS, STAT_LABELS, megaStoneForPokemon, normalizeEvs } from "./domain.mjs";

const SHOWDOWN_SPECIES_TO_POKEAPI = new Map([["indeedee-f", "indeedee-female"]]);
const POKEAPI_SPECIES_TO_SHOWDOWN = new Map([...SHOWDOWN_SPECIES_TO_POKEAPI].map(([showdownName, pokeApiName]) => [pokeApiName, showdownName]));
const STAT_ALIASES = {
  hp: "hp", atk: "attack", attack: "attack", def: "defense", defense: "defense",
  spa: "special-attack", "sp. atk": "special-attack", spd: "special-defense",
  "sp. def": "special-defense", spe: "speed", speed: "speed",
};

const titleCase = (value) => String(value || "").replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const cleanStatValues = (values, fallback, max) => Object.fromEntries(STAT_KEYS.map((key) => {
  const parsed = Number(values?.[key] ?? fallback);
  return [key, Math.min(max, Math.max(0, Number.isFinite(parsed) ? Math.floor(parsed) : fallback))];
}));

export function createTeamMember(id, data = {}, level = 50) {
  return {
    id,
    level,
    ability: data.abilities?.[0]?.name || "",
    item: megaStoneForPokemon(data.name),
    nature: "hardy",
    evs: cleanStatValues({}, 0, 252),
    ivs: cleanStatValues({}, 31, 31),
    moves: Array(4).fill(""),
  };
}

export function formatShowdownSet(member, name, level = member.level) {
  const normalizedName = String(name || "").toLowerCase().replace(/\s+/g, "-");
  const showdownName = POKEAPI_SPECIES_TO_SHOWDOWN.get(normalizedName) || normalizedName;
  const displayName = showdownName.split("-").map(titleCase).join("-");
  const item = member.item ? ` @ ${titleCase(member.item)}` : "";
  const lines = [`${displayName}${item}`];
  if (member.ability) lines.push(`Ability: ${titleCase(member.ability)}`);
  if (level !== 50) lines.push(`Level: ${level}`);
  const evs = STAT_KEYS.filter((key) => member.evs?.[key] > 0).map((key) => `${member.evs[key]} ${STAT_LABELS[key]}`);
  if (evs.length) lines.push(`EVs: ${evs.join(" / ")}`);
  const nature = NATURES.find(([natureName]) => natureName.toLowerCase() === member.nature)?.[0] || "Hardy";
  lines.push(`${nature} Nature`);
  const ivs = STAT_KEYS.filter((key) => member.ivs?.[key] !== 31).map((key) => `${member.ivs[key]} ${STAT_LABELS[key]}`);
  if (ivs.length) lines.push(`IVs: ${ivs.join(" / ")}`);
  (member.moves || []).filter(Boolean).forEach((move) => lines.push(`- ${titleCase(move)}`));
  return lines.join("\n");
}

export function parseShowdownTeam(text, catalog, defaultLevel = 50) {
  const blocks = String(text || "").trim().split(/\n\s*\n/).filter(Boolean);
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
      return catalog.find((pokemon) => pokemon.name.toLowerCase() === pokeApiName)
        || catalog.find((pokemon) => pokemon.name.toLowerCase() === normalizedName)
        || catalog.find((pokemon) => pokemon.name.toLowerCase() === name.toLowerCase());
    }).find(Boolean);
    if (!entry) throw new Error(`Pokémon not found: ${names[0]}`);

    const member = createTeamMember(entry.id, entry, defaultLevel);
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
        const target = /^IVs:/i.test(line) ? ivs : evs;
        const body = line.slice(line.indexOf(":") + 1);
        for (const match of body.matchAll(/(\d+)\s+([a-z. ]+?)(?=\s*\/|$)/gi)) {
          const key = STAT_ALIASES[match[2].trim().toLowerCase()];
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
