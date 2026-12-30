# Pokébench

A browser app for building Pokémon teams and browsing a version-aware Pokédex.

## Run locally

Requires Node.js 18 or newer. Install dependencies, then start Vite:

```powershell
npm install
npm run dev
```

Open the local URL printed by Vite. Pokémon data loads from PokéAPI, so an internet connection is required. Teams are saved in this browser's local storage and are not uploaded.

Build locally with `npm run build`; preview the production build with `npm run preview`. Tailwind CSS v4 is compiled locally by the Vite plugin. The app does not load Tailwind from a browser CDN.

## What works in this prototype

- Load all PokéAPI Pokémon/form entries at startup into one continuous Pokédex list; inspect types, abilities, base stats/BST, mega/regional form labels, category, height/weight, egg groups, generation, and evolution relationships.
- Filter and sort the full loaded Pokédex by every visible column. Multi-value filters match any checked type, ability, category, form, or egg group; columns can be hidden from the Columns menu.
- Expand learnable-move names in the table; open details for move power/effect, abilities, evolution, forms, and other species information.
- Choose the game/version group for learnsets from the selector beside the Pokédex generation filter; the choice updates Pokédex move lists and team move options.
- Assemble teams from 1–12 members (default six), choose an individual or shared level, ability, nature, EVs/IVs, and up to four moves learnable in the selected version.
- Calculate damage from saved team sets: choose attacker/defender sets, use the selected set's stats, ability, item, nature, and moves, and adjust generation, critical hits, move mode, weather, terrain, statuses, boosts, screens, and field effects.
- Review basic defensive type matchups and offensive move-type coverage.
- Save and restore multiple teams in browser local storage.

PokéAPI catalog names are requested in pages of 200, then detail metadata is loaded progressively in small batches with at most six Pokémon requests in flight. Loaded entries appear while the remaining details continue loading, and API responses are cached in IndexedDB for 30 days across refreshes. The Pokédex reports progress and failed detail requests. Generation filtering shows default National Dex species, while alternate forms remain available in the all-generations view.

The calculator currently uses modern (Gen III–IX) stat formulas, including the 510 EV budget and Shedinja's 1 HP. Gen I–II use DVs/stat experience and have no natures; the app disables nature selection and marks those sets as not modeled. Coverage uses the modern type chart and is not a damage calculator.

PokéAPI exposes Legendary/Mythical category flags but does not identify "box legendary" status; that field needs a reviewed supplemental dataset. Current form labels are derived from PokéAPI form names.

The UI combines project styles with Tailwind CSS v4, compiled locally through the Vite plugin. Do not add the Tailwind Play CDN or another remote executable stylesheet to the app.

## Data sources and MCPs

- [PokéAPI](https://pokeapi.co/) provides the REST catalog used by the prototype. Its [API documentation](https://pokeapi.co/docs/v2) describes species, forms, moves, abilities, stats, and version-group learnsets.
- [`@smogon/calc`](https://github.com/smogon/damage-calc) provides the generation-aware damage engine and bundled battle data. Its MIT license and copyright notice are included in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
- [Pokémon Showdown](https://github.com/smogon/pokemon-showdown) is a candidate for an offline competitive-data import, subject to confirming its data license/attribution requirements and desired supported formats.
- MCP is optional development tooling, not the web app's data API. Context7 is useful for framework/library documentation, Playwright for browser-level testing, and GitHub MCP for repository workflows. A Pokémon-specific MCP is not required for this app to fetch its data.

Pokémon names, art, sprites, and game data are third-party material. Review source-specific terms and attribution requirements before publishing.

## Checks

```powershell
npm test
node --check app.js
node --check server.js
```

For a future database-backed version, see [the backend data guide](./docs/backend-data-guide.md).
