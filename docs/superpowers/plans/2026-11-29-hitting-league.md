# CBC Hitting League SPA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A GitHub Pages SPA for scoring CBC Hitting League games live (one-tap buttons), with scores-by-date, standings, final rankings, and team management, backed by a Google Sheet through an Apps Script web app guarded by a scorer PIN.

**Architecture:** Static Vite + TypeScript SPA (no UI framework, hash routing) talks to a single Apps Script web app (`doGet` reads, `doPost` writes with PIN). All game logic (current batter, line score, standings, rankings) is pure TS in `src/domain/` and unit-tested. The Apps Script backend keeps its logic in pure functions over a `Store` interface so it runs under Vitest with an in-memory store and in GAS with a Sheets-backed store. Scoring taps are optimistic and go through a localStorage outbox.

**Tech Stack:** Vite 5, TypeScript 5, Vitest 2 (+ jsdom only where noted), Google Apps Script (V8), GitHub Actions `actions/deploy-pages`.

**Spec:** `docs/superpowers/specs/2026-11-29-hitting-league-design.md`

## Global Constraints

- Hosting: GitHub Pages, static only. Vite `base: './'`; hash routes `#/scores` (default), `#/game`, `#/game/:id`, `#/teams`.
- API URL comes from `import.meta.env.VITE_API_URL`, set in CI from repo variable `API_URL`.
- POST bodies are sent as `Content-Type: text/plain;charset=utf-8` JSON (avoids CORS preflight to Apps Script).
- PIN lives in Apps Script Script Properties key `SCORER_PIN`; client stores it in localStorage key `hl.pin`.
- Every half-inning is exactly 4 batters; regulation is 6 innings; away bats top, home bats bottom.
- Points are stored on each event at tap time; totals are sums of non-voided events' points by `team_id`.
- A game with ≥1 event: totals recomputed from events on every event write. A game with 0 events: script never touches its totals.
- Standings: only `final` games with empty `label`; rank by win% (tie = ½ win), then diff (PF−PA), then PF, then team name A→Z.
- Playoff labels, exact strings: `5th Place Game`, `3rd Place Game`, `Championship Game`. Higher seed is home.
- A labeled (week-5) game cannot be finalized while tied — enforced client-side and server-side.
- Mobile-first, portrait; scoring buttons ≥ 56px tall. League palette: blues.
- No per-player tracking, no pitcher/60-minute enforcement.

## Review Focus

1. **Sheets auto-typing:** Sheets turns `2026-11-22` into a Date and `TRUE` into a boolean. The API must always return `date` as `'YYYY-MM-DD'` strings and booleans as JS booleans (pinned in Task 3 `normalizeRow` tests).
2. **Retried tap that already landed:** an outbox retry after a timeout re-sends an `addEvent` the server already wrote. It must not double-count (Task 3 idempotency test, Task 4 outbox test).
3. **Undo across a half-inning boundary / undo before sync:** undoing the 4th batter's out must move the state back to that half. Undoing a tap that hasn't synced yet must still void it once it syncs (Task 2 and Task 4 tests).
4. **Wrong or changed PIN mid-game:** taps must stay queued, not be dropped, and the UI must show a PIN error (Task 4 test).
5. **Page reload mid-game with unsent taps:** the scoring screen must still show those taps in the score and batter position (Task 4 `mergePending` test).

---

## File Structure

```
hitting-league/
  index.html
  package.json, tsconfig.json, vite.config.ts
  .github/workflows/deploy.yml
  README.md                       # setup guide for sheet owner
  apps-script/
    Code.js                       # GAS backend: pure handlers + Store + doGet/doPost + setup()
    appsscript.json
  src/
    main.ts                       # boot, router wiring
    router.ts                     # hash router
    types.ts                      # shared types
    style.css
    domain/
      gameState.ts                # deriveState, lineScore
      standings.ts                # computeStandings, finalRankings, playoffMatchups
    api/
      client.ts                   # fetch wrappers
      outbox.ts                   # persistent ordered write queue
      pin.ts                      # PIN get/set/clear/prompt
    views/
      scores.ts                   # scores by date + standings + rankings
      gameList.ts                 # scorer: today's games, ad-hoc, fill playoffs
      scoring.ts                  # scorer: live scoring screen
      teams.ts                    # team management
      dom.ts                      # tiny h() helper + toast
  tests/
    gameState.test.ts
    standings.test.ts
    backend.test.ts
    outbox.test.ts
```

---

### Task 1: Project scaffold, shared types, CI deploy

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.ts`, `src/router.ts`, `src/types.ts`, `src/style.css`, `src/views/dom.ts`, `.github/workflows/deploy.yml`, `.gitignore`

**Interfaces:**
- Produces (`src/types.ts`):
```ts
export type Half = 'top' | 'bottom';
export type Side = 'offense' | 'defense';
export type GameStatus = 'scheduled' | 'live' | 'final';
export interface Team { id: string; name: string; short_name: string; color: string; active: boolean }
export interface ScoringAction { code: string; label: string; side: Side; points: number; ends_turn: boolean; sort_order: number; active: boolean }
export interface Game { id: string; date: string; time: string; away_team_id: string; home_team_id: string; label: string; status: GameStatus; away_score: number; home_score: number; started_at: string; finalized_at: string }
export interface GameEvent { id: string; game_id: string; inning: number; half: Half; batter: number; code: string; points: number; team_id: string; created_at: string; voided: boolean }
export interface Bootstrap { teams: Team[]; scoring: ScoringAction[]; games: Game[] }
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string; code?: 'BAD_PIN' | 'NOT_FOUND' | 'INVALID' };
```
- Produces (`src/router.ts`): `route(pattern: string, render: (el: HTMLElement, params: Record<string,string>) => void | (() => void)): void; start(root: HTMLElement): void` — render may return a cleanup fn (used to stop polling).
- Produces (`src/views/dom.ts`): `h(tag: string, attrs?: Record<string, any>, ...children: (Node|string|null|false)[]): HTMLElement`, `toast(msg: string): void`.

- [ ] **Step 1:** `git init`, `npm create vite@5` equivalent by hand: deps `vite@^5`, `typescript@^5`, `vitest@^2`, `jsdom@^25`; scripts `dev`, `build` (`tsc --noEmit && vite build`), `test` (`vitest run`). `vite.config.ts` sets `base: './'` and `test.environment: 'node'`.
- [ ] **Step 2:** `index.html` with `<nav>` (Scores · Score a Game · Teams) and `<main id="app">`; `main.ts` registers placeholder routes; router falls back to `#/scores`.
- [ ] **Step 3:** `.github/workflows/deploy.yml`: on push to `main` → `npm ci && npm test && npm run build` with `VITE_API_URL: ${{ vars.API_URL }}` → `actions/upload-pages-artifact@v3` (`dist`) → `actions/deploy-pages@v4`.
- [ ] **Step 4:** Run `npm run build && npm test`. Expected: build succeeds; vitest reports "No test files found" (exit configured with `passWithNoTests: true`).
- [ ] **Step 5:** Commit `chore: scaffold vite app, types, router, pages deploy`.

---

### Task 2: Game state derivation & line score

**Files:**
- Create: `src/domain/gameState.ts`
- Test: `tests/gameState.test.ts`

**Interfaces:**
- Consumes: `Game`, `GameEvent`, `ScoringAction`, `Half` from Task 1.
- Produces:
```ts
export interface GameState {
  inning: number; half: Half; batter: number;          // batter 1-4 currently up
  battingTeamId: string; fieldingTeamId: string;
  awayScore: number; homeScore: number;
  completedInnings: number;                            // full innings (top+bottom) done
  awaitingDecision: boolean;                           // true when completedInnings >= 6 and the next half has no events
}
export function deriveState(game: Game, events: GameEvent[], scoring: ScoringAction[]): GameState;
export function lineScore(game: Game, events: GameEvent[]): { innings: number; away: number[]; home: number[] };
export function teamForAction(state: GameState, action: ScoringAction): string; // offense→batting, defense→fielding
export function canFinalize(game: Game, state: GameState): boolean;           // false if game.label && tied
```
Voided events are ignored everywhere. Turn-ending is looked up by `code` in `scoring`; an unknown code counts as not ending the turn. Events are processed in `created_at` order.

- [ ] **Step 1: Write failing tests** in `tests/gameState.test.ts` (helper `ev(code, opts)` builds events; scoring fixture = spec defaults):
  - `fresh game is top 1, batter 1, away batting, 0-0`
  - `FPS and HBP and CATCH do not advance batter`: events [FPS, HBP, CATCH] → batter 1; awayScore 0, homeScore 13 (1+2+10 to home/fielding).
  - `4 turn-ending events flip to bottom 1`: [ZONE1, KSW, BB, FLYOUT] → half 'bottom', inning 1, batter 1; away 2, home 2+(-2)=0.
  - `undo across boundary`: same 4 events with the last `voided: true` → half 'top', batter 4.
  - `after bottom 6 complete awaitingDecision is true and inning is 7 top`.
  - `extra inning events clear awaitingDecision`: one event in top 7 → false.
  - `lineScore sums per inning per team including defense points`: away row `[2,0,...]`, home row `[0,...]` for fixture; `innings` = max(6, last inning with events).
  - `canFinalize false for tied Championship Game, true for tied unlabeled game`.
- [ ] **Step 2:** `npx vitest run tests/gameState.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3:** Implement in `src/domain/gameState.ts`.
- [ ] **Step 4:** Re-run — Expected: all PASS.
- [ ] **Step 5:** Commit `feat: derive game state and line score from event log`.

---

### Task 3: Apps Script backend (pure handlers + Sheets store + setup)

**Files:**
- Create: `apps-script/Code.js`, `apps-script/appsscript.json`
- Test: `tests/backend.test.ts`

**Interfaces:**
- Produces (in `Code.js`, exported for tests via `if (typeof module !== 'undefined') module.exports = {...}`):
```js
// Store: readAll(tab) -> object[]; append(tab, obj); update(tab, id, patch) -> boolean
function MemoryStore(seed) {}            // for tests
function SheetStore(spreadsheet) {}      // GAS impl; header row = column names
function normalizeRow(tab, obj) -> obj   // Date → 'YYYY-MM-DD' (Session tz) for `date`, Date → ISO for *_at, 'TRUE'/'FALSE'/bool → bool, numeric cols → Number, '' numbers → 0
function handleGet(store, params) -> ApiResult        // action: 'bootstrap' | 'game' (id)
function handlePost(store, body, pin) -> ApiResult    // body.action + fields; pin = configured PIN
function recomputeTotals(store, gameId)               // only if game has ≥1 event (voided or not counts as "has events")
function doGet(e), doPost(e)                          // wrap with ContentService JSON; LockService around doPost
function setup()                                      // creates tabs, headers, '@' text format on date/time/id cols, seeds data
```
- POST actions & fields: `checkPin{}`; `addEvent{event: GameEvent}` (duplicate id → ok, no-op); `undo{eventId}`; `startGame{gameId}` (status live, started_at now); `finalizeGame{gameId}` (reject `INVALID` if labeled and tied); `reopenGame{gameId}`; `saveTeam{team}` (upsert by id; new id = slug of name); `deleteTeam{teamId}` (active=false); `saveGame{game}` (upsert; new id = `${date}-${n}`; may set totals only when game has 0 events).
- Bad pin → `{ok:false, code:'BAD_PIN', error:'Incorrect scorer PIN'}`.
- Tabs/columns exactly as the spec's "Sheet tabs" section; `setup()` seeds the spec's teams (ids `buckeyes, yorde, monkeys, sluggers, red, blue`), scoring table, full 5-week schedule from the spec table (week-5 rows: labels, empty team ids), and 11/22 games as `final` with the spec's totals.

- [ ] **Step 1: Write failing tests** (`tests/backend.test.ts`, load via `createRequire` of `apps-script/Code.js`, use `MemoryStore`):
  - `bootstrap returns teams, scoring, games`
  - `addEvent without correct pin returns BAD_PIN and writes nothing`
  - `addEvent is idempotent on event id`: send same event twice → 1 row, home_score counted once.
  - `addEvent recomputes totals from non-voided events`; `undo voids and recomputes`.
  - `game with zero events keeps hand-entered totals after saveGame and bootstrap`.
  - `finalizeGame rejects tied Championship Game with INVALID`; accepts tied unlabeled game.
  - `normalizeRow converts Date to YYYY-MM-DD and 'TRUE' to true` (Review Focus 1).
  - `setup seed data`: run a `seedData()` helper (pure, returns `{teams, scoring, games}`) → 6 teams, 12 scoring actions, 15 games, 3 final with totals 24/56, 22/61, 39/29 (home/away as per spec table).
- [ ] **Step 2:** `npx vitest run tests/backend.test.ts` — Expected: FAIL.
- [ ] **Step 3:** Implement `Code.js` (`setup()` uses `seedData()`); `appsscript.json` with `"runtimeVersion": "V8"`, `"webapp": {"executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS"}`.
- [ ] **Step 4:** Re-run — Expected: PASS.
- [ ] **Step 5:** Commit `feat: apps script backend with pin-guarded writes and seed setup`.

---

### Task 4: API client, outbox, PIN

**Files:**
- Create: `src/api/client.ts`, `src/api/outbox.ts`, `src/api/pin.ts`
- Test: `tests/outbox.test.ts`

**Interfaces:**
- Consumes: types from Task 1; POST action names/fields from Task 3.
- Produces:
```ts
// client.ts
export function getBootstrap(): Promise<Bootstrap>;
export function getGame(id: string): Promise<{ game: Game; events: GameEvent[] }>;
export function post<T = unknown>(action: string, fields: object): Promise<ApiResult<T>>; // adds pin from pin.ts; throws on network error
// outbox.ts
export type OutboxItem = { id: string; action: 'addEvent' | 'undo'; fields: any };
export type SyncStatus = { pending: number; state: 'saved' | 'pending' | 'offline' | 'bad_pin' };
export function createOutbox(opts: { storage: Pick<Storage,'getItem'|'setItem'>; send: (i: OutboxItem) => Promise<ApiResult<unknown>>; onStatus?: (s: SyncStatus) => void; key?: string /* default 'hl.outbox' */ }): {
  enqueue(item: OutboxItem): void; flush(): Promise<void>; items(): OutboxItem[];
};
export function mergePending(events: GameEvent[], pending: OutboxItem[], gameId: string): GameEvent[];
// pin.ts
export function getPin(): string | null; export function setPin(p: string): void; export function clearPin(): void;
export function ensurePin(): Promise<string>; // prompts via a modal, verifies with post('checkPin'), stores on success
```
Outbox rules: strictly in order, one at a time; network throw → stop, state `offline`, retry with backoff (2s,4s,8s… max 30s) and on `online` event; `BAD_PIN` → stop, state `bad_pin`, items kept; other `ok:false` → drop item and `toast` the error; persisted after every change.

- [ ] **Step 1: Write failing tests** (`tests/outbox.test.ts`, in-memory storage, fake `send`):
  - `sends items in enqueue order` (addEvent A, addEvent B, undo A).
  - `network error keeps item and reports offline`; next flush succeeds → `saved`, pending 0.
  - `BAD_PIN keeps all items and reports bad_pin` (Review Focus 4).
  - `persists across instances`: enqueue, new outbox with same storage → `items()` length 1.
  - `mergePending adds unsent events and applies unsent undos` (Review Focus 5); `mergePending ignores events already on server` (Review Focus 2).
  - `undo of an unsynced event`: pending [addEvent X, undo X] merged → X voided (Review Focus 3).
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Implement the three files.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5:** Commit `feat: api client, persistent outbox, scorer pin`.

---

### Task 5: Standings, final rankings, playoff matchups

**Files:**
- Create: `src/domain/standings.ts`
- Test: `tests/standings.test.ts`

**Interfaces:**
- Consumes: `Team`, `Game`.
- Produces:
```ts
export interface StandingRow { teamId: string; w: number; l: number; t: number; pf: number; pa: number; diff: number; pct: number }
export function computeStandings(teams: Team[], games: Game[]): StandingRow[]; // active teams only, all appear even with 0 games
export function finalRankings(games: Game[]): { place: number; teamId: string }[]; // from final labeled games; [] if none final
export function playoffMatchups(standings: StandingRow[], games: Game[]): Game[]; // returns the 3 labeled games with away/home set (seed2@seed1, seed4@seed3, seed6@seed5)
```
- [ ] **Step 1: Write failing tests:**
  - `day-1 seed results`: Sluggers 1-0 +39 first, Monkeys second, Yorde third; Red last (−39).
  - `tie counts half win`: 1 tie ranks above 0-1, below 1-0.
  - `labeled and non-final games excluded`.
  - `tiebreak order pct → diff → pf → name`.
  - `finalRankings`: Championship winner 1, loser 2; 3rd game winner 3, loser 4; 5th game 5/6; only finished games produce rows.
  - `playoffMatchups`: seeds 1–6 → Championship home=seed1 away=seed2, etc.; keeps each game's id/date/time.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement. **Step 4:** Run — PASS.
- [ ] **Step 5:** Commit `feat: standings, final rankings, playoff matchups`.

---

### Task 6: Scores page (home)

**Files:**
- Create: `src/views/scores.ts`; Modify: `src/main.ts`, `src/style.css`

**Interfaces:**
- Consumes: `getBootstrap`, `getGame` (Task 4); `lineScore` (Task 2); `computeStandings`, `finalRankings` (Task 5).
- Produces: `renderScores(el: HTMLElement, params: {date?: string}): () => void` routed at `#/scores` and `#/scores/:date`.
- Behavior: date chips for every distinct game date; default = latest date ≤ today, else earliest date. One card per game (time, label, team names, totals, status badge LIVE/FINAL/time). Cards for games with events show the line score (fetch `getGame` per live/final game on that date). If any game on the date is `live`, re-fetch every 15s; cleanup clears the interval. Below: Final Rankings (if any), then Standings table (#, Team, W, L, T, PF, PA, Diff).

- [ ] **Step 1:** Implement. **Step 2:** `npm run build` — Expected: success. **Step 3:** Manual check with `npm run dev` against a deployed script (or a `VITE_API_URL` pointing to a local JSON stub): 11/22 shows the 3 finals, standings match Task 5 test. **Step 4:** Commit `feat: scores, standings and rankings page`.

---

### Task 7: Scorer game list + scoring screen

**Files:**
- Create: `src/views/gameList.ts`, `src/views/scoring.ts`; Modify: `src/main.ts`, `src/style.css`

**Interfaces:**
- Consumes: Tasks 2, 4, 5.
- Produces: `renderGameList(el)` at `#/game`; `renderScoring(el, {id})` at `#/game/:id`.
- Game list (requires `ensurePin()` first; header has a "Lock" button → `clearPin()` and back to `#/scores`): today's games (fallback: next game date) with Start/Resume/View buttons; "New ad-hoc game" form (date, time, away, home) → `saveGame`; "Fill playoff matchups" (confirm dialog) → `saveGame` for each of `playoffMatchups(...)`; for 0-event games an "Enter final score" form → `saveGame` with totals + status final.
- Scoring screen: on open `getGame` + `mergePending(events, outbox.items())` → `deriveState`. Header: away/home short names + scores, "Top 3 · Batter 2/4", sync indicator from `SyncStatus` (`Saved ✓` / `Sending n…` / `Offline – n queued` / `Wrong PIN – tap to re-enter`). Buttons rendered from active `scoring` sorted by `sort_order`, grouped Offense/Defense, label + signed points. Tap: build `GameEvent` (`crypto.randomUUID()`, current inning/half/batter, `teamForAction`), append locally, re-derive, enqueue `addEvent`, `navigator.vibrate?.(15)`. Undo: void the last non-voided local event, enqueue `undo{eventId}`. When `awaitingDecision`: sheet with "Finalize game" (disabled with note "Playoff games can't end tied" when `!canFinalize`) and "Play extra inning". "End Game" button always available (confirm → finalize, same `canFinalize` rule). Finalize waits for outbox to drain, then `post('finalizeGame')`. Final games show "Reopen".
- If game status is `scheduled`, opening it calls `startGame` first.

- [ ] **Step 1:** Implement. **Step 2:** `npm run build` — success. **Step 3:** Manual phone-width check (devtools 390×844): score a half-inning of 4 turns, verify flip to bottom; toggle devtools offline, tap 3 times, see "Offline – 3 queued", go online, see "Saved ✓" and sheet rows; reload mid-game with offline queue and confirm the score persists. **Step 4:** Commit `feat: scorer game list and one-tap scoring screen`.

---

### Task 8: Teams page

**Files:**
- Create: `src/views/teams.ts`; Modify: `src/main.ts`

**Interfaces:**
- Consumes: `getBootstrap`, `post('saveTeam'|'deleteTeam')`, `ensurePin`.
- Produces: `renderTeams(el)` at `#/teams`.
- Read-only list (color swatch, name, short name) for everyone; "Edit" toggle → `ensurePin()` → inline edit rows (name, short name, `<input type=color>`), Add team, Deactivate (confirm; blocked with message if the team is in a non-final game).

- [ ] **Step 1:** Implement. **Step 2:** `npm run build` — success. **Step 3:** Manual: rename a team, see it reflected on Scores. **Step 4:** Commit `feat: team management page`.

---

### Task 9: Setup guide & end-to-end verification

**Files:**
- Create: `README.md`

- [ ] **Step 1:** Write README: (1) create a Google Sheet; (2) Extensions → Apps Script, paste `apps-script/Code.js`, run `setup()` once and authorize; (3) Project Settings → Script Properties → `SCORER_PIN`; (4) Deploy → New deployment → Web app, execute as me, access Anyone → copy URL; (5) GitHub repo → Settings → Pages: source "GitHub Actions"; Settings → Variables → `API_URL` = the URL; (6) push to `main`. Include "changing point values" (edit `Scoring` tab) and "redeploy the script after code changes (Manage deployments → edit → new version, same URL)".
- [ ] **Step 2:** `npm test && npm run build` — Expected: all tests pass, build succeeds.
- [ ] **Step 3:** Commit `docs: setup guide`.
