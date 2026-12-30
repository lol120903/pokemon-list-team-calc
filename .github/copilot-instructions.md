# Pokébench repository guidance

- Current app: HTML/CSS/ES-module prototype built with Vite and locally compiled Tailwind CSS v4. Start it with `npm run dev`; run `npm run build` for production output.
- Keep calculation logic in `domain.mjs` as pure functions and cover meaningful rule changes with Node's built-in test runner.
- The app uses PokéAPI at runtime. Keep requests paginated, report API failures, and use only version-eligible moves.
- In the team builder, selecting a Pokémon suggestion adds it immediately. Move and item pickers share a full-height side drawer that starts at the Coverage panel's left edge and extends to the viewport's right edge; keep its option list independently scrollable. Move options must remain constrained to the selected version group and show colored type labels with type and Status/Special/Physical filters.
- Damage calculations use the bundled `@smogon/calc` engine and generation data; use saved team sets as attacker/defender presets and do not replace the engine with approximate local formulas.
- Keep type pills consistent in size and the move search focused when opening a move picker. In Pokémon configuration, order Ability, held item, then Nature.
- The supported stat calculator models Gen III–IX only. Don't claim Gen I–II DV/stat-experience accuracy.
- Do not add a remote executable CDN or build dependency without explicit source authorization. Tailwind uses the local `@tailwindcss/vite` plugin; do not use the Tailwind Play CDN in production.
- See `.github/agents/pokemon-app.agent.md` for feature-specific agent guidance and `docs/backend-data-guide.md` for the database migration path.
