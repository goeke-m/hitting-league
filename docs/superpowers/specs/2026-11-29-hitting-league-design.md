# CBC Hitting League — Scoring SPA Design

Date: 2026-11-29

## Intent

The CBC Hitting League (6 teams, Sunday games) currently tracks scores by hand and
posts results as text messages. We want a small "GameChanger-lite" single-page app,
hosted on GitHub Pages, that lets the league's CBC representative score games live
with quick button taps, and lets everyone else follow live games, see results by
date, and see league standings. A Google Sheet is the data store so the league can
see/fix data by hand.

## Goals

- One-tap scoring on a phone at the field; the rep never waits on the network.
- Live, read-only view for everyone else (scores, line score, standings).
- Data lives in a Google Sheet the league owns.
- Free to run: GitHub Pages + Google Apps Script, no other services.
- Scoring point values editable in the sheet without code changes (the league has
  already changed them once mid-season).

## Non-goals (for now)

- Per-player tracking (rosters, batting order, player stats). Team totals only.
  The event log should not make adding this later hard, but nothing is built for it.
- Multiple scorers / user accounts. One shared scorer PIN.
- Pitcher-inning limits (rule 2) and the 60-minute rule are not enforced by the app;
  the rep can end a game early manually.

## Anti-goals

- Scoring that requires typing, menus, or waiting on a spinner during a game.
- Losing taps when cell signal at the field drops.
- Requiring viewers to sign in to anything.

## Constraints

- Hosting: GitHub Pages (static only).
- Data: Google Sheet, accessed only via a Google Apps Script web app deployed by
  the sheet owner ("Execute as: me", "Anyone" access).
- Primary scoring device: a phone, portrait, one-handed use.

## League rules the app must model

- Home vs away; away bats top, home bats bottom of each inning.
- 6 innings per game. Each half-inning is exactly 4 batters.
- The rep can end a game early (time limit: no new inning after 60 minutes) by
  tapping "End Game". No walk-off / skip-bottom-of-6th logic (builder's call:
  points are additive so both sides take every turn).
- Ties are possible.
- Schedule: 4 weeks of seeding (3 games per Sunday, at 1:00 / 2:15 / 3:30), then
  week 5 placement games: 5th place (seeds 5 v 6), 3rd place (3 v 4),
  Championship (1 v 2).

### Scoring (default values; stored in the `Scoring` tab)

Offensive — points to the batting team, each ENDS the batter's turn:

| Code | Label | Points |
|---|---|---|
| ZONE1 | First Zone | 2 |
| ZONE2 | Second Zone | 4 |
| ZONE3 | Third Zone | 6 |
| TOPNET | Top Net past 4-pt markers | 5 |
| BACKNET | Back Net | 10 |
| FLYOUT | Flyout | 0 |

Defensive — points to the fielding team:

| Code | Label | Points | Ends batter's turn? |
|---|---|---|---|
| FPS | First Pitch Strike | +1 | No |
| KSW | Strikeout Swinging | +2 | Yes |
| KLK | Strikeout Looking | +4 | Yes |
| BB | Walk | −2 | Yes |
| HBP | Hit By Pitch | +2 | No (batter stays up unless it results in a walk, in which case the rep also taps Walk) |
| CATCH | Catcher hits back target | +10 | No |

The `Scoring` tab columns: `code, label, side (offense|defense), points, ends_turn
(TRUE/FALSE), sort_order, active`. The app renders buttons from this tab, so labels,
values, and new/retired actions are editable in the sheet. Events store the points
value at the time of the tap, so later value changes don't rewrite history.

## Approaches considered

1. **Google Sheet + Apps Script web app + scorer PIN (chosen).** Static SPA on Pages
   calls an Apps Script URL; reads are open, writes require the PIN which the script
   validates against a value in Script Properties. Free, no sign-in, sheet can stay
   private. ~1–2 s write latency hidden by optimistic UI + offline queue. PIN is
   "keep honest people out" security — acceptable for a rec league.
2. **Sheets API + Google OAuth sign-in for the rep.** Real per-user auth, but needs a
   Cloud project/consent screen, hourly token expiry can interrupt a game, and
   viewers still need a public sheet or API key. Rejected as too much setup/friction.
3. **SQLite** — either a `.db` file in the repo committed via GitHub API (1–2 min
   lag for viewers due to Pages redeploys, repo bloat) or hosted SQLite (Turso).
   Considered at the user's prompting; user chose to stay with the Sheet.
4. **Database with Sheet export** — rejected; the Sheet should be the source of truth.

## Design

### Sheet tabs

- `Teams`: `id, name, short_name, color, active`. Seeded with: Clintonville Buckeyes,
  Team Yorde, Funky Monkeys, Columbus Sluggers, Team Red, Team Blue.
- `Schedule` / games: `id, date, time, away_team_id, home_team_id, label
  (e.g. "Championship"), status (scheduled|live|final), away_score, home_score,
  started_at, finalized_at`. Seeded with the 5-week schedule; week-5 rows have a
  label and empty team ids until filled from standings. Scores are cached totals
  (recomputed from events on every write) so the scores page doesn't need the event log.
- `Events`: `id (client-generated UUID), game_id, inning, half (top|bottom),
  batter (1–4), code, points, team_id (who gets the points), created_at, voided
  (TRUE/FALSE)`. Undo marks the last non-voided event voided rather than deleting.
- `Scoring`: as above.
- Seed schedule (from the league flyer; all Sundays):

  | Date | 1:00 PM (away @ home) | 2:15 PM | 3:30 PM |
  |---|---|---|---|
  | 11/22/26 | Funky Monkeys @ Buckeyes | Sluggers @ Red | Blue @ Yorde |
  | 11/29/26 | Buckeyes @ Red | Yorde @ Sluggers | Funky Monkeys @ Blue |
  | 12/6/26 | Yorde @ Funky Monkeys | Red @ Blue | Buckeyes @ Sluggers |
  | 12/13/26 | Red @ Yorde | Blue @ Buckeyes | Sluggers @ Funky Monkeys |
  | 12/20/26 | 5th Place Game | 3rd Place Game | Championship Game |

- Seed results: 11/22 games entered as `final` with totals only and no events
  (Monkeys 56 @ Buckeyes 24, Sluggers 61 @ Red 22, Blue 29 @ Yorde 39). If the
  11/29 games were played before launch, the rep enters their totals the same way
  (via the Game page's "edit final score" or directly in the sheet).
- **Score source of truth (my call):** for a game that has ≥1 event, totals are
  always recomputed from events — corrections are made by undo/void or adding
  events, not by editing the totals cell. A game with zero events (seeded/legacy/
  hand-entered) never has its totals touched by the script, so hand edits stick.

### Apps Script API (single deployment)

- `GET ?action=bootstrap` → teams, scoring, all games (small dataset; one call).
- `GET ?action=game&id=` → game + its non-voided events (for live view/line score).
- `POST` (body sent as `text/plain` JSON to avoid CORS preflight) with `pin` and
  `action`: `addEvent`, `undo`, `startGame`, `finalizeGame`,
  `reopenGame`, `saveTeam`, `deleteTeam` (soft: active=FALSE), `saveGame`
  (create ad-hoc / edit schedule / fill playoff teams).
- Writes use `LockService` and are idempotent on event `id` (safe retries from the
  offline queue).
- PIN stored in Script Properties; wrong PIN → error the UI surfaces.

### Game state derivation

**Single scorer, but recoverable (my call):** one device normally scores a game,
but opening the scoring screen always rebuilds state from the server's events
(merged with that device's unsent outbox), so a backup phone can take over if the
rep's battery dies. Undo sends the specific event `id` to void, not "the last
event". No guard against two devices scoring simultaneously.

The current inning/half/batter is derived from the event log: count events with
`ends_turn` in the current half; after the 4th, advance (top → bottom → next inning).
The app does this client-side; the server just stores events. After the bottom of
the 6th completes, the scoring screen prompts "Finalize game?" (rep can also end
early at any time, or continue — no hard stop).

### SPA

- Vite + TypeScript, no UI framework; hash-based routing (`#/scores`, `#/game/:id`,
  `#/teams`) so GitHub Pages deep links work. Deployed by a GitHub Actions workflow
  on push to `main`. The Apps Script URL is a build-time config value.
- **Scores (home page):** date picker defaulting to the most recent game date;
  a card per game with status, totals, and inning line score (when events exist).
  Live games poll every ~15 s. Standings table below.
- **Standings:** W, L, T, PF, PA, Diff; ranked by win % (tie = ½ win), then point
  differential, then PF. Only `final` games from weeks 1–4 count (games with no
  playoff `label`); the standings freeze as seeding after week 4.
- **Final rankings:** week-5 winners determine final placement — Championship
  winner 1st / loser 2nd, 3rd-place game winner 3rd / loser 4th, 5th-place game
  winner 5th / loser 6th. Shown above the standings once any week-5 game is final.
- **Placement-game ties (my call):** a week-5 game can't be finalized while tied;
  the scoring screen offers "Play extra inning" (another 4-batter top and bottom)
  for any game past the 6th, and the rep keeps going until it's decided. Regular-
  season games can still end tied. After week 4 the rep can tap
  "Fill playoff matchups" which sets week-5 teams from standings (5v6, 3v4, 1v2;
  higher seed is home — builder's call, editable).
- **Game (scorer):** lists today's scheduled games → tap to start. Scoring screen:
  header with both scores and "Top 3 · Batter 2/4", offense button group, defense
  button group, Undo, End Game. Big touch targets. Optimistic: tap updates screen
  instantly, event goes into a localStorage-backed outbox flushed in order with
  retries; a sync indicator shows saved / pending (n) / offline. Also: ad-hoc game
  creation, reopen a finalized game.
- **Teams:** list/add/edit/deactivate teams (PIN required to edit).
- **PIN entry:** prompted once on first scorer action, stored in localStorage on
  that device; "lock" button clears it. Viewers never see scoring controls.

## Left to the builder

- Visual design (league colors are blues; mobile-first).
- Exact polling intervals, outbox retry/backoff.
- Setup docs: a README section walking the sheet owner through creating the sheet,
  pasting the script, setting the PIN, deploying, and putting the URL in config.
- Whether to ship a `setup()` Apps Script function that creates tabs/headers and
  seed data (recommended).
- Testing approach (unit tests for state derivation, standings, and scoring math
  at minimum).
