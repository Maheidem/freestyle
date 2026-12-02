# Server refresh — report

## What was built
A Refresh button on every configured own-server row on the Models page (own-server picker). It re-probes just that server and updates the row in place — no delete and re-insert of the server.

- Server: new route `POST /api/servers/:id/refresh` (`apps/server/src/routes/servers.ts`). Loads the server by id (404 if missing), re-probes it via the existing `probeView`, persists the flavor if it changed, returns the same `ServerView` shape as `GET /api/servers`. Failure keeps the server and returns a `reachable: false` view with the probe error.
- Renderer: `useServers.refresh(id)` (`use-servers.ts`) posts to the route, updates the cached servers entry in place and invalidates the configured-models cache. `ServerRow` gets an always-visible Refresh button (`servers-section.tsx`, `data-testid="server-row"`, spinner while busy), replacing the error-only Retry button. New i18n key `models.servers.refresh` in `en.json` and `template.json` (7 real locales fall back to English).

## Files
- specs/server-refresh.md — spec
- specs/server-refresh-owner-questions.md — owner questions with recommended answers
- apps/server/src/routes/servers.ts — new route
- apps/server/tests/servers-route.test.ts — 3 new tests (re-probe + flavor persist, 404, failure keeps server)
- apps/electron/src/renderer/src/pages/models/use-servers.ts — refresh()
- apps/electron/src/renderer/src/pages/models/servers-section.tsx — Refresh button
- apps/electron/src/renderer/src/locales/en.json, template.json — refresh key
- apps/electron/tests/server-refresh.test.ts — Playwright E2E

## RED / GREEN E2E
Run via `pnpm --filter @openstyle/electron exec playwright test tests/server-refresh.test.ts` (playwright directly — the `test:e2e` wrapper's `sign:dev` step fails in this worktree: codesign error inside node_modules, not related to this change).

RED (fix stashed, build red):
```text
1 failed
tests/server-refresh.test.ts:172:5 › refresh updates a configured server row without delete and re-add
```text
Failing assertion at line 188: `const row = dialog().getByTestId("server-row");` — visible-element expectation on a row that does not exist without the fix.

GREEN (fix applied, rebuilt, re-run):
```text
✓ 1 tests/server-refresh.test.ts:172:5 › refresh updates a configured server row without delete and re-add (360ms)
1 passed (2.8s)
```text

## Prototype
`pnpm proto run server-refresh` → proposed frame shows the row with a Refresh button in the own-server picker. `out/summary.txt`: 1/2 pass — `refreshed.dark over16=0.223%` (thin scrollbar-strip artifact on the right edge; the sample PNG and the frame look right). Not fully green at the gate; the mock frame is what the owner rejected or approved, no approval was recorded (no ask_user channel; recommended answer used and recorded in the owner-questions file).

## Real-life QA (evidence)
Folder: `/Users/maheidem/Library/Application Support/Openstyle-eval/qa/server-refresh-20261202-1714/` (3 screenshots + manifest.json)
- 01-before-refresh.png — row: oMLX (127.0.0.1:59004), 2 models, Refresh + Remove
- 02-after-refresh.png — after fake server gains a 3rd model and Refresh is clicked: 3 models, Refresh + Remove still visible
- 03-after-refresh-final.png — final settled state
- manifest.json — acceptance table, verdicts pass

Known gaps: the screenshots are a model look (Playwright + eyeball via the read tool), not a human look; the fidelity gate failure is a known artifact; other locales (de/es/fr/it/ja/pt) do not carry the new `refresh` string yet.

## Tests / checks run
- `pnpm --filter @openstyle/server test tests/servers-route.test.ts` — 23 passed
- Playwright E2E — 1 passed
- `pnpm run knip` — clean (only configuration hints)
- `pnpm biome check .` — NOT RUN: the biome binary crashes in this worktree (`Linter process terminated abnormally (possibly out of memory)`, even on `--version`); nothing to validate locally, not attributed to the change

## Open
- Owner approval of the prototype board (review.html at .proto/server-refresh/out/review.html) — not recorded
- Owner-visible text in 7 non-English locales
- biome check blocking on an environment crash

## Review round (reviewer fixes)

- `servers-section.tsx`: `onRefresh: () => Promise<unknown> | void` → `Promise<unknown>` (fixes the `noConfusingVoidType` biome warning).
- `query.ts`: stale comment said `refetch` is the Retry — wrong: `servers.refetch` re-probes everything and is used by the onboarding duplicate path; the row Refresh button uses `refresh`. Comment updated to match.
- `use-servers.ts`: `UseServers.refetch` is **not** unused — `use-remote-source.ts` (onboarding, duplicate path) consumes it, so I kept it rather than deleting (minimal change). No code change.
- Locales: added `models.servers.refresh` to de/es/fr/it/ja/pt (Aktualisieren / Actualizar / Actualiser / Aggiorna / 更新 / Atualizar). No placeholders. The surrounding `servers` section remains untranslated (falls back to English), as before.

Checks:
- `biome check .` — no warnings in touched files (16 pre-existing warnings elsewhere, unchanged)
- `pnpm --filter @openstyle/electron typecheck` — pass
- `pnpm --filter @openstyle/electron test` — 70 files, 1015 passed
- `pnpm --filter @openstyle/server test tests/servers-route.test.ts` — 23 passed
- `pnpm run knip` — clean (6 configuration hints, unchanged)
- E2E `tests/server-refresh.test.ts` after rebuild — 1 passed (364ms)
