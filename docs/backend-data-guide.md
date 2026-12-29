# Backend and database guide

The current prototype stores only the user's team in browser local storage and reads catalog data from PokéAPI. This guide describes a small backend path that keeps team records portable while avoiding an API request for every screen visit.

## Suggested first backend

Use SQLite for a single-user/local deployment or prototype, with a thin HTTP API (for example, Node.js built-in HTTP or a small framework). Move to PostgreSQL if the app needs hosted multi-user access, concurrent writes, or managed backups. Keep user accounts out of the first migration unless cross-device sync is a requirement.

Import catalog data into the database on a controlled job rather than making the browser download a full Pokédex. Store the source and import timestamp for each imported dataset; keep the import idempotent and report missing relationships instead of silently substituting data.

## Relational schema

| Table | Important fields and relationships |
| --- | --- |
| `species` | `id`, `national_dex_number`, `name`, `generation`, `genus`, `is_legendary`, `is_mythical`, optional reviewed `is_box_legendary`, `is_baby`, `capture_rate` |
| `pokemon_forms` | `id`, `species_id`, `name`, `is_default`, `is_mega`, `region`, `height`, `weight`, `sprite_url` |
| `types` | `id`, `name` (unique) |
| `form_types` | `form_id`, `type_id`, `slot`; unique `(form_id, slot)` |
| `stats` | `form_id`, `hp`, `attack`, `defense`, `special_attack`, `special_defense`, `speed` |
| `abilities` | `id`, `name`, `description` |
| `form_abilities` | `form_id`, `ability_id`, `is_hidden`; unique `(form_id, ability_id)` |
| `moves` | `id`, `name`, `type_id`, `damage_class`, `power`, `accuracy`, `pp`, `effect`, `effect_chance` |
| `versions` | `id`, `generation`, `name`, `version_group` (unique) |
| `learnsets` | `form_id`, `move_id`, `version_id`, `learn_method`, `level`; unique `(form_id, move_id, version_id, learn_method)` |
| `evolutions` | `from_species_id`, `to_species_id`, `trigger`, `conditions_json` |
| `teams` | `id`, optional `user_id`, `name`, `team_size`, `team_level`, `uses_shared_level`, `version_id`, timestamps |
| `team_members` | `id`, `team_id`, `position`, `form_id`, `level`, `ability_id`, `nature`, six EV fields, six IV fields; unique `(team_id, position)` |
| `team_member_moves` | `team_member_id`, `slot`, `move_id`; unique `(team_member_id, slot)` |

Use foreign keys and checks for valid ranges (`team_size` 1–12, level 1–100, EV 0–252, IV 0–31, move slot 0–3). A separate form record lets regional and mega variants have their own typing, abilities, and stats while sharing species-level evolution and category metadata.

## API outline

- `GET /api/pokemon?generation=&type=&ability=&search=&sort=&page=&pageSize=` — server-side filtering and pagination.
- `GET /api/pokemon/:formId` — species, form, stats, types, abilities, evolution, and metadata.
- `GET /api/pokemon/:formId/moves?version=` — only moves legal/learnable in that version group, including effect and power.
- `GET /api/teams` and `POST /api/teams` — list and create teams (scope by user if accounts are added).
- `GET /api/teams/:teamId`, `PUT /api/teams/:teamId`, `DELETE /api/teams/:teamId` — team CRUD with member ordering and sets.

Validate every write on the server. A version change should trigger learnset validation; return invalid move slots to the client as validation errors instead of quietly deleting the moves.

## Data sourcing

PokéAPI is suitable for species, forms, stats, type/ability associations, evolution chains, and version-group move availability. It does not expose a box-legendary flag; source that from a reviewed supplemental dataset and keep it nullable with provenance rather than guessing from legendary status. Pokémon Showdown's maintained data can improve competitive descriptions and ruleset accuracy. Before storing or redistributing either dataset, confirm its current license/attribution requirements and document provenance per imported field.

Do not treat a missing entry as a neutral/default value. Return a clear import/API error with the field/source that failed, then let an operator resolve source gaps (the supplied spreadsheet may be a reviewed supplemental source). Re-import by stable source IDs and retain a source version/import timestamp so corrections can be compared.

## Migration from this prototype

1. Keep the saved-team JSON shape documented and add an export action before replacing browser storage.
2. Add `POST /api/teams` and import exported teams with server validation.
3. Keep local-only mode available until the user signs into a hosted service; don't require accounts for the first backend.
4. Replace API calls behind a small client data-provider module with the local backend, while leaving team-builder UI independent of the provider.
5. Add a dataset refresh job and test that every selected move belongs to the member's selected version group.

## Important rule-model boundary

The prototype calculates Gen III–IX stats. Gen I–II require separate DV/stat-experience rules and have no nature modifiers. Add those rules as explicit version-specific calculator strategies before describing the product as a historically accurate calculator. Damage calculation is also separate from type coverage and must account for move category, power, stats, STAB, matchup multipliers, and battle modifiers.
