# CBC Hitting League

A phone-friendly site for the CBC Hitting League: live game scoring with one tap per play, scores by date, standings, and final rankings. It's hosted free on GitHub Pages, and all data lives in a Google Sheet you own.

- **Everyone:** Scores page (live and final games, line scores, standings, final rankings).
- **League scorekeeper:** Score a Game and Teams editing, unlocked with a scorer PIN.

## One-time setup (about 10 minutes)

### 1. Create the sheet and backend

1. Create a new, empty Google Sheet (for example "CBC Hitting League").
2. Open **Extensions → Apps Script**. Delete the starter code in `Code.gs`, then paste in the whole of [`apps-script/Code.js`](apps-script/Code.js).
3. Optional: under **Project Settings**, tick "Show appsscript.json", then replace its contents with [`apps-script/appsscript.json`](apps-script/appsscript.json). This sets the time zone to America/New_York.
4. Choose `setup` in the function dropdown and click **Run**. Approve the permissions prompt: it's your own script, so click Advanced, then "Go to …".
   This creates the **Teams**, **Games**, **Events** and **Scoring** tabs and loads the six teams, the 5-week schedule and the 11/22 results. Running it again is safe: it only fills tabs that are empty.
5. Go to **Project Settings → Script Properties → Add script property**:
   - Property: `SCORER_PIN`
   - Value: a PIN of **at least 6 characters**. The backend refuses scoring with anything shorter. After 30 wrong guesses in 10 minutes, scoring locks for the rest of that 10-minute window.
6. Click **Deploy → New deployment**, choose the gear icon, then **Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Click **Deploy**, then copy the **Web app URL** (it ends in `/exec`).

### 2. Publish the site

1. Push this repository to GitHub.
2. In the repository, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.
3. Under **Settings → Secrets and variables → Actions → Variables**, add a **New repository variable**:
   - Name: `API_URL`
   - Value: the Web app URL from step 1.6
4. Push to `main`, or run the "Deploy to GitHub Pages" workflow from the Actions tab. The site appears at `https://<your-user>.github.io/<repo>/`.

The scorer opens **Score a Game** and enters the PIN once. It stays saved on that phone until they tap **Lock**.

## Running a game

- **Score a Game** lists today's games. Tap **Start** (or **Resume**).
- Tap one button per play. Hitting buttons give points to the batting team; pitching and catching buttons give points to the fielding team.
- These end a batter's turn: any hit-zone, net or flyout, a strikeout, or a walk. First-pitch strike, hit-by-pitch and catcher target don't, because the batter stays up. After 4 batters the half-inning flips automatically.
- If a hit-by-pitch also makes it ball four, tap **Hit By Pitch** and then **Walk**.
- **Undo** removes the last play.
- The badge in the scoreboard shows sync status: *Saved*, *Sending…*, or *Offline, n queued*. Taps are never lost when signal drops. They're saved on the phone, keep counting on screen, and send as soon as the connection returns, even after a page reload.
- After the 6th inning you choose **Finalize game** or **Play extra inning**. Playoff (week-5) games can't be finalized while tied. **End game** at the bottom works any time, for example when the 60-minute limit hits.
- If a game was scored on paper, use **Enter final score** on its row instead.
- After week 4, open **Set playoff matchups** to fill the week-5 games from the standings: 1 hosts 2, 3 hosts 4, 5 hosts 6.

## Changing things later

- **Point values or button names:** edit the **Scoring** tab in the sheet (`label`, `points`, `ends_turn`, `sort_order`, `active`). The app picks up changes on the next page load. Past plays keep the points they were scored with.
- **Schedule:** edit rows in the **Games** tab, or add games from the app. Keep `date` as `YYYY-MM-DD`.
- **Fixing a score:** for a game scored in the app, use Undo, or set `voided` to `TRUE` on the wrong row in **Events**. The game's total is recalculated on the next scoring tap or undo. For a game entered as a final score only, just edit `away_score`/`home_score` in **Games**.
- **Changing the PIN:** edit the `SCORER_PIN` script property. The scoring screen asks for the new PIN as soon as a tap is rejected; queued taps wait (and don't count against the lockout) until it's entered.
- **Updating the backend code:** paste the new `Code.js`, then go to **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. This keeps the same URL, so nothing else changes.

## Development

```bash
npm install
npm test                 # unit tests (game logic, standings, outbox, Apps Script backend)
node scripts/dev-api.mjs # local stand-in for the Apps Script backend (PIN 123456)
VITE_API_URL=http://localhost:8787 npm run dev
```

The local dev API runs the real `apps-script/Code.js` against an in-memory sheet seeded the same way `setup()` seeds the real one.

- Design: [`docs/superpowers/specs/2026-11-29-hitting-league-design.md`](docs/superpowers/specs/2026-11-29-hitting-league-design.md)
- Build plan: [`docs/superpowers/plans/2026-11-29-hitting-league.md`](docs/superpowers/plans/2026-11-29-hitting-league.md)
