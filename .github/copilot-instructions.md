# Pokébench repository guidance

- Current app: HTML/CSS/ES-module prototype built with Vite and locally compiled Tailwind CSS v4. Start it with `npm run dev`; run `npm run build` for production output.
- Keep calculation logic in `domain.mjs` as pure functions and cover meaningful rule changes with Node's built-in test runner.
- The app uses PokéAPI at runtime. Keep requests paginated, report API failures, and use only version-eligible moves.
- The supported stat calculator models Gen III–IX only. Don't claim Gen I–II DV/stat-experience accuracy.
- Do not add a remote executable CDN or build dependency without explicit source authorization. Tailwind uses the local `@tailwindcss/vite` plugin; do not use the Tailwind Play CDN in production.
- See `.github/agents/pokemon-app.agent.md` for feature-specific agent guidance and `docs/backend-data-guide.md` for the database migration path.
