# Sup Draft Board

A small web app for running the intramural supervisor shift draft live on a Zoom call, plus an
**Officials** tab for referee shifts. You import the director's blank draft sheet and type names as people
pick. When you're done, you export:

1. **The completed Excel sheet**, filled in the way the director does it by hand.
2. **One WhenToWork import CSV** for the whole week (supervisors and officials), so everyone's shifts load at once.
3. **A "who works when" summary** to paste into an email.

There is no backend and no login. Everything stays in your browser and is **autosaved** (localStorage),
so a refresh never loses the draft. Clearing your browser data does delete it, so click **Save draft**
(or Ctrl+S) to keep a copy as a file. See [Saving and opening draft files](#saving-and-opening-draft-files).

---

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install        # first time only
npm run dev        # then open the link it prints (usually http://localhost:5173)
```

Other commands:

| Command | What it does |
| --- | --- |
| `npm test` | Runs the unit tests (parsing, times, overlaps, Sup cells, CSV, sports) |
| `npm run build` | Builds the site into `dist/` |
| `npm run preview` | Serves the built `dist/` folder locally |
| `node sample/make-sample.mjs` | Re-creates the sample draft file in `sample/` |

To try it without real data, import `sample/Sample Draft - Sunday 9-6 - Friday 9-11.xlsx`.
To try the coverage check, load `sample/Sample Fusion Play schedule - week of 9-6.csv` in the **Coverage** window
(it is made up: the real Fusion Play export may have different columns).

## Put it on GitHub Pages

1. Push this folder to a GitHub repo (branch `main`).
2. On GitHub, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Every push to `main` now runs the tests, builds the site and publishes it at
   `https://<your-username>.github.io/<repo-name>/` (see `.github/workflows/deploy.yml`).

The site is fully static (`base: './'` in `vite.config.ts`), so it works from any folder.
Even when hosted, files you import never leave your computer.

---

## Using it during the draft

### 1. Start the week
**From Fusion Play (no director's sheet needed):** export the week's games from Fusion Play (**Game Reports**, CSV).
On the start screen (or **New week** in the top bar) click **Start from Fusion Play games…**, choose the file, and
paste the picking order (one name per line; last week's order is filled in). The app builds:
- **Sup shifts**: for each night and sport, the shift starts "arrive" minutes before the first game and ends "stay"
  minutes after the last game starts. A night longer than the sport's "split" hours becomes two shifts (the second
  sup arrives 15 minutes before their first game). Rules are in **Settings → Sports & positions → Building sup shifts
  from Fusion Play games**; the built-in BB/IWP/DB values match the real Draft 8 (BB: 2 sups, 5:30 - 8:00 and 7:45 - 11:00).
  If the file covers several weeks, nights with no games at all become the "No Games" dates, and a sport that only
  plays some weeks gets "(Only 12/4)".
- **Ref shifts** from the same games (see the Officials tab).
- **An Excel sheet in the director's layout.** Send it to Matt with **Export → Download blank sheet**.

When Matt sends this week's order, click **Paste order** above the picking order (one undo step). The Completed
Excel then writes the list in that order.

**From the director's sheet:** drag the director's `.xlsx` onto the start screen. A preview lists every shift by day, the dates read from
the title, and the picking order. Check that every shift is there, fix the year if needed, then click
**Looks right — start drafting**.

### 2. Draft supervisors (Sup draft tab)
- Click the first box and type. Suggestions come from the roster (nicknames work too).
  **Enter** or **Tab** accepts the highlighted name and jumps to the next box. **Shift+Tab** goes back.
  **Esc** closes the list if you want to keep a name exactly as typed (someone not on the roster).
- **Drag and drop**: drag a name from the sidebar onto any box to fill it. Drag a filled box by its **⠿** handle
  onto another box to move the name, or to swap the two names if that box is filled. Works on the Officials
  tab too, and each drop is one undo step.
- **Jump to #**: type `12`, press Enter, and the cursor lands in shift 12.
- **1 or 2 sups per shift** (Settings → General). The default is 1: a single box that suggests anyone.
  With 2, each shift shows "Returner" and "New kid" boxes. In 1-person mode, **+ add 2nd person** adds
  a second box to one shift (e.g. a trainee shadowing) and **×** removes it.
- **One list or Returners/New kids** (Settings → General): by default the sidebar shows one **Supervisors** list in the
  sheet's order. Tick *Split supervisors into Returners and New kids* for the start of a semester: the sidebar then
  splits at the sheet's `New Kids` header, and 2-per-shift mode labels the boxes "Returner" and "New kid".
- **Adding a supervisor** who isn't on the sheet: Settings → Roster & names → *Add a sup not on the sheet*.
  They're remembered in Settings, so every week's imported sheet gets them too (the import check lists them). Once
  the director's sheet lists them, the app stops adding them. **×** next to an added sup removes them. The Completed
  Excel writes added sups under the Picking Order list in yellow, with their `p`. You can also just type any name
  in a box: it works, and is outlined orange as "not on roster".
- **Sidebar**: picking order, each person's shift count and hours, a **p** once they have a shift, and
  **Up next** (a guide only, since anyone can be typed anywhere).
- **Warnings** (never blocking): a red box means the same person has overlapping shifts on the same day.
  An orange box means the name isn't on the roster. Open the ⚠ bar for the full list.
- **Changing shifts**: click ✎ on a shift to edit its sport, facility or time, or pick its **sport/format** from
  the dropdown (e.g. 4on4 vs 7on7 FFB when the label alone doesn't say). Esc closes the editor.
  A **?** after a sport means it isn't in Settings → Sports & positions. From there you can also
  **Insert below**, **Delete**, or send it **→ Officials**. **+ Add shift** is at the bottom of each day.
  Shifts renumber 1..N across the week automatically, and changed or added cells show yellow.
- **Undo/Redo**: the buttons, or Ctrl+Z / Ctrl+Y.
- **A− / A+** change the text size for screen-sharing.
- **☾ / ☀** switches dark and light mode. Settings → General → Theme can also follow your computer's setting.

### 3. Officials tab
- **Build from Fusion Play games…** (recommended): choose the week's Fusion Play export (or reuse the one loaded
  in the Coverage window). Sup shifts of the same sport, day and time form one block (e.g. both BB 5:30 - 8:00
  shifts). For each block and each date, it makes one slot with
  **(most games starting at the same time) × (refs per game)** empty boxes. Two basketball games at 6:00 × 3 refs = 6.
  Each slot is for that one date only (shown on the card), so weeks with fewer games get fewer refs, and a
  night with no games gets none. Games no sup shift covers are listed so you can add a slot by hand.
  It replaces the existing official slots (it asks first). One Ctrl+Z undoes it. Refs start 15 minutes before
  their first game but never before the sups (BB 5:30 sup shift, first game 6:00 → refs 5:45). Water Polo refs
  start with the sups. Set this per sport in the **Refs start** column (blank = with the sups).
  Checked against a real week: it matched the official shifts WhenToWork actually had, night by night.
- **Refs per game** is set per sport in Settings → Sports & positions (BB 3, 7on7 FFB 3, OSOC 2, IN SOC 2,
  Softball 2, VB 2, 4on4 FFB 2, IWP 1, self-officiated sports 0).
- **Create slots without Fusion Play / Re-sync official slots** makes a game slot for every sup shift whose sport needs officials
  (copying its day, sport, facility and times) and gives each slot one box per official, with the count coming from
  Settings → Sports & positions (e.g. IN SOC = 2, 3v3 = 0). Run it again whenever you change the counts or a
  shift's sport: it adds or removes **empty** boxes, never removes a box with a name in it (it tells you
  if that blocked a change), and removes empty slots whose sport needs no officials. One Ctrl+Z undoes it.
  You can also click **→ Officials** on a single sup shift, or **+ Add game slot** to add one by hand
  (✎ to set sport, field, start and end).
- Type official names like sup names. **+ official** adds a box and **×** removes one.
- Empty boxes are exported as **open shifts** (unassigned in WhenToWork). That gives you the skeleton
  of ref shifts to fill in later. You can turn this off in the Export window or in Settings.

### Auto-pick (demo / test run)
Click **Auto-pick** in the top bar to fill every empty sup shift automatically: round by round down the picking
order, each person takes a random shift they can work (no clashes; back-to-back doubles are allowed).
One **Undo** (Ctrl+Z) takes it all back. Handy for showing the app or testing the exports.

### Presenter window (for Zoom)
Click **Present** in the top bar. A second window opens with a big, clean, read-only board: **On the clock**
(the next person in picking order with no shift, and the few after them), the **Latest pick** (name, shift #,
sport, facility, time), how many spots are picked, and every shift by day with open spots marked **Open**.
The shift that was just picked flashes green.
- In Zoom, choose **Share screen → that window**, and keep typing in the main window. The presenter window updates
  the moment the main window autosaves, so nothing else is needed.
- It follows the main window's theme and text size (A−/A+). Browser zoom (Ctrl + / Ctrl −) works too.
- If the browser blocks the pop-up, allow pop-ups for the site, or open the same address with `?present` at the end.
- "On the clock" is a guide only, like **Up next** in the sidebar. Opening another draft or a big undo doesn't
  count as a pick.

### Coverage check (Fusion Play)
Click **Coverage** in the top bar and load the week's game schedule exported from Fusion Play (`.csv` or `.xlsx`).
It only reads the file. Nothing in the draft changes, and the lists update live as you edit the draft.
- **Columns are found by their header names** (whole words, so `Team One Sportsmanship` is not a sport column):
  a date (`Date`), a start time (`Start`, or one `Time` column that may hold a range like `6:30 PM - 7:30 PM`, or
  the time inside the date like Fusion Play's `Monday, November 16, 2026 at 7:00 PM`), an end time (`End`,
  optional), the sport (`Sport`, `League`, `Activity` or `Program`), the facility (`Facility`, `Location`,
  `Court`, `Field`..., optional), and optionally `Status` and the teams (`Home`/`Away` or `Team One`/`Team Two`).
  Tested with Fusion Play's **Game Reports** export (which has no facility or end time). The window shows which
  column it used for what. Games whose status says cancelled, postponed or rain are skipped, and so are games
  outside the draft's dates (every week of a multi-week draft, minus no-games dates).
- **A game counts as covered** when a sup shift on the same day, of the same sport, is running at the game's
  start time. Sport names are matched through Settings → Sports & positions: a row matches when its label or an
  alias appears in the Fusion Play name as whole words (`Indoor Soccer - CoRec` matches alias `Indoor Soccer`).
  Without a matching row, the names are compared directly (`Flag Football - Men's` matches a `Flag Football` shift).
- **It lists**: games with no sup shift, games that run past their shift's end, games that need refs but have no
  official slot at that time, sup shifts with no games (cancelled? or a name that doesn't match), and Fusion Play
  sports it couldn't match. Fix a name mismatch by adding the Fusion Play name as an alias.
- The loaded file stays until you reload the page.

### Saving and opening draft files
- **Save draft** (or **Ctrl+S**) downloads the whole draft as one file, e.g. `Draft 1 - saved draft.json`.
  It holds every name and shift edit, the official slots, the original director `.xlsx` (so the Completed Excel
  export still works), and your settings.
- **Open…** (top bar) or the start screen takes either a blank director `.xlsx` or a saved draft `.json`.
  Opening a saved draft asks before replacing the current one, and asks whether to also use the settings saved
  in the file (OK) or keep this browser's settings (Cancel). Text size and theme always stay as they are.
- Use it to back up mid-draft, move to another computer, or hand the draft to whoever finishes it.
  Undo history isn't saved in the file.

### 4. Export
Click **Export**:
- **Completed Excel**: opens your original file and writes each Sup cell as `Name` or `Name/Name` (short first
  names). It puts `p` in column Q next to everyone who got a shift. Days where you added or deleted shifts are
  rewritten (renumbered, black fill on unused rows). Changed or new cells are filled yellow. Saved as
  `<original name> - Completed.xlsx`.
- **WhenToWork CSV**: a full preview table shows every row first. Rows whose position isn't an exact WhenToWork
  name are highlighted (checked against your loaded WhenToWork file, or a built-in list of the real positions), and
  any sport with no row in Settings → Sports & positions is listed. One row per person per shift. A 2-person shift gives 2 rows, and each open official box
  gives 1 row.
  **Drafts that cover several weeks** (title like `Sunday 11/15 - Tuesday 12/8`): every pick repeats each week
  until the title's last date, so a shift gets one row per date. A sheet note like `*No Games Monday, 11/23 - Sunday, 11/29`
  is read automatically, and those dates are skipped. Edit the **No games on** box in the Export window to
  change them (any `M/D` or `M/D - M/D`, separated by commas). A sport like `Cornhole (Only 12/4)` only gets the
  date(s) it names. "Who works when" lists every date too. Default columns, all values in double quotes:
  `"employee name","date","start time","end time","position name","shift description"`.
  Before downloading it lists any drafted name with no WhenToWork match (and any position name WhenToWork
  doesn't know, if you loaded a WhenToWork file). Once a WhenToWork export has been loaded in Settings → Roster,
  the app remembers its employee list and flags (red) any exported name WhenToWork doesn't know: WhenToWork would
  import those shifts as **Unassigned**, which looks just like an open shift. It also lists roster sups with no match yet.
  **One file per week:** WhenToWork's upload only fills the week on screen and skips the rest, so a multi-week
  draft gets one download button per week (Sunday to Saturday).
- **Who works when**: copy it or download it as `.txt`.

---

## Settings (saved in your browser)

Every change saves the moment you make it. There's no Save button; **Close** just closes the window.
Settings from older versions are upgraded automatically: your per-sport position overrides and officials counts
are folded into the sports table.

- **Roster & names**: map each person to their **exact WhenToWork name** and add nicknames (`Ced, CJ`).
  Officials are listed here too.
  **Auto-fill:** export any schedule from WhenToWork as CSV and load it here. The app matches sups by first
  name (only when exactly one person matches) and adds everyone who worked an "Official"/"Ref" position to the
  officials roster. It also remembers every position name so typos get flagged.
- **Sports & positions**: one table, one row per sport *and format* (Indoor and Outdoor Soccer are separate rows,
  as are 4on4 and 7on7 Flag Football). Each row has a label (`IN SOC`), aliases (`Indoor Soccer`), the exact
  WhenToWork supervisor and official positions, and refs per game slot. A shift uses:
  1. the row picked in its ✎ editor, else
  2. the first row (top to bottom, use ↑/↓ to reorder) whose label or alias **equals** its sport text.
     Upper/lower case and extra spaces don't matter, but it's a whole-text match: `SOC` does not match `IN SOC`.
  3. Otherwise the defaults below the table: `Intramural Supervisor`, `Intramural Official`, and the default
     officials count.

  Positions that aren't real WhenToWork names are outlined orange. Built-in rows: 3v3 (0 refs), BVB (0 refs),
  IN SOC (2 refs), FFB = 7on7 (3 refs). The tab also holds the open-shift options. `{sportCode}` in description
  templates now means the matched row's label.
- **CSV columns**: header text, order, date format (`MM/DD/YYYY`), time format (`h:mm A` → `6:30 PM`),
  description templates (`{facility} - Shift {number}`), and quoting. Match these to WhenToWork's import template.
- **Config file**: download or load all settings as `config.json`. The built-in defaults live in
  [`src/config.json`](src/config.json). Edit that file to change the defaults for everyone using your copy.

Notes on times: times without AM/PM are treated as **PM** (you can turn this off). Ends earlier than the start roll
past midnight, so `10:00 - 12:00` means 10 PM–midnight. Messy spacing like `6:00- 8:30` is fine.
Dates come from the title (`Sunday 9/6`). The year comes from Settings and defaults to the current year.

---

## How the sheet is read

- `B2:P3` is the title. The first `Dayname M/D` in it gives the dates.
- Day blocks are 5 columns: `[shift #, Sport, Facility, Time, Sup]`, starting in columns **B, G, L**.
  Header rows are found by looking for a day name in those columns, so row numbers aren't hard-coded.
- Each block is scanned until its shifts end. A row with a number in the first column is a shift. Black-filled
  rows are empty slots, and 3 plain empty rows in a row end the block.
- `Picking Order` (column R): returners below it, then `New Kids` and the new staff. The `p` marks go one
  column to the left (Q).

If the Excel export adds more shifts to a top-row day than fit above the bottom-row headers, the extra shifts
are left out of the Excel file (with a warning). They are still in the WhenToWork CSV.

## Code map

| File | What's in it |
| --- | --- |
| `src/lib/parseWorkbook.ts` | Reads the director's sheet into a draft |
| `src/lib/skeleton.ts` | Fusion Play games → the week's sup shifts (arrive/stay/split rules, No Games dates) |
| `src/lib/skeletonSheet.ts` | Writes those shifts as an Excel sheet in the director's layout (then read like his) |
| `src/lib/time.ts` | Time parsing (messy spacing, PM), overlaps, date/time formatting |
| `src/lib/roster.ts` | Name matching, nicknames, autocomplete |
| `src/lib/draft.ts` | Shift numbers, hours, warnings, Sup cell text |
| `src/lib/sports.ts` | Sport registry matching, positions, refs per slot, real W2W position list, slot re-sync |
| `src/lib/reducer.ts` | Every change to the draft + undo/redo |
| `src/lib/exportExcel.ts` | Completed Excel export |
| `src/lib/w2w.ts` | WhenToWork CSV rows |
| `src/lib/w2wImport.ts` | Reading a WhenToWork CSV to auto-fill names/positions |
| `src/lib/coverage.ts` | Coverage check: reads a Fusion Play schedule and compares games with the draft |
| `src/lib/summary.ts` | "Who works when" text |
| `src/lib/weeks.ts` | Which dates each shift happens on (multi-week drafts, no-games dates, "(Only 12/4)") |
| `src/lib/storage.ts` | Autosave + downloads |
| `src/lib/draftFile.ts` | Saved draft files (draft + original .xlsx + settings in one .json) |
| `src/lib/autopick.ts` | Auto-pick: fills empty sup boxes down the picking order, no clashes |
| `src/components/PresenterView.tsx` | The presenter window (`?present`); follows the autosave via `watchSaved` |
| `src/components/*` | The screens (grid, officials, sidebar, settings, export, coverage) |
| `src/test/*` | Unit tests (`fixture.ts` builds a fake draft workbook) |
