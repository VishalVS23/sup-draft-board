# Sup Draft Board

A small web app for running the intramural supervisor shift draft live on a Zoom call, plus an
**Officials** tab for referee shifts. You import the director's blank draft sheet and type names as people
pick. When you're done, you export:

1. **The completed Excel sheet**, filled in the way the director does it by hand.
2. **One WhenToWork import CSV** for the whole week (supervisors and officials), so everyone's shifts load at once.
3. **A "who works when" summary** to paste into an email.

There is no backend and no login. Everything stays in your browser and is **autosaved** (localStorage),
so a refresh never loses the draft. Clearing your browser data does delete it, so export when you're done.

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
| `npm test` | Runs the unit tests (parsing, times, overlaps, Sup cells, CSV) |
| `npm run build` | Builds the site into `dist/` |
| `npm run preview` | Serves the built `dist/` folder locally |
| `node sample/make-sample.mjs` | Re-creates the sample draft file in `sample/` |

To try it without real data, import `sample/Sample Draft - Sunday 9-6 - Friday 9-11.xlsx`.

## Put it on GitHub Pages

1. Push this folder to a GitHub repo (branch `main`).
2. On GitHub, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Every push to `main` now runs the tests, builds the site and publishes it at
   `https://<your-username>.github.io/<repo-name>/` (see `.github/workflows/deploy.yml`).

The site is fully static (`base: './'` in `vite.config.ts`), so it works from any folder.
Even when hosted, files you import never leave your computer.

---

## Using it during the draft

### 1. Import
Drag the director's `.xlsx` onto the start screen. A preview lists every shift by day, the dates read from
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
- **Sidebar**: picking order, each person's shift count and hours, a **p** once they have a shift, and
  **Up next** (a guide only, since anyone can be typed anywhere).
- **Warnings** (never blocking): a red box means the same person has overlapping shifts on the same day.
  An orange box means the name isn't on the roster. Open the ⚠ bar for the full list.
- **Changing shifts**: click ✎ on a shift to edit its sport, facility or time. From there you can also
  **Insert below**, **Delete**, or send it **→ Officials**. **+ Add shift** is at the bottom of each day.
  Shifts renumber 1..N across the week automatically, and changed or added cells show yellow.
- **Undo/Redo**: the buttons, or Ctrl+Z / Ctrl+Y.
- **A− / A+** change the text size for screen-sharing.

### 3. Officials tab
- **Create official slots for N sup shifts** copies every sup shift's day, sport, facility and times into a
  game slot. Each slot gets one box per official needed, and the count comes from the sport (Settings → Officials &
  positions; e.g. Basketball = 6). You can also click **→ Officials** on a single sup shift, or
  **+ Add game slot** to add one by hand (✎ to set sport, field, start and end).
- Type official names like sup names. **+ official** adds a box and **×** removes one.
- Empty boxes are exported as **open shifts** (unassigned in WhenToWork). That gives you the skeleton
  of ref shifts to fill in later. You can turn this off in the Export window or in Settings.

### 4. Export
Click **Export**:
- **Completed Excel**: opens your original file and writes each Sup cell as `Name` or `Name/Name` (short first
  names). It puts `p` in column Q next to everyone who got a shift. Days where you added or deleted shifts are
  rewritten (renumbered, black fill on unused rows). Changed or new cells are filled yellow. Saved as
  `<original name> - Completed.xlsx`.
- **WhenToWork CSV**: one row per person per shift. A 2-person shift gives 2 rows, and each open official box
  gives 1 row. Default columns, all values in double quotes:
  `"employee name","date","start time","end time","position name","shift description"`.
  Before downloading it lists any drafted name with no WhenToWork match (and any position name WhenToWork
  doesn't know, if you loaded a WhenToWork file).
- **Who works when**: copy it or download it as `.txt`.

---

## Settings (saved in your browser)

- **Roster & names**: map each person to their **exact WhenToWork name** and add nicknames (`Ced, CJ`).
  Officials are listed here too.
  **Auto-fill:** export any schedule from WhenToWork as CSV and load it here. The app matches sups by first
  name (only when exactly one person matches) and adds everyone who worked an "Official"/"Ref" position to the
  officials roster. It also remembers every position name so typos get flagged.
- **Officials & positions**: the WhenToWork position for each role. There's a default (e.g. `IM Supervisor`,
  `{sportCode} Official`) and per-sport overrides (e.g. `Flag Football → FFB Official`). This tab also holds
  the sport codes, officials needed per sport, and open-shift options.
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
| `src/lib/time.ts` | Time parsing (messy spacing, PM), overlaps, date/time formatting |
| `src/lib/roster.ts` | Name matching, nicknames, autocomplete |
| `src/lib/draft.ts` | Shift numbers, hours, warnings, Sup cell text, positions |
| `src/lib/reducer.ts` | Every change to the draft + undo/redo |
| `src/lib/exportExcel.ts` | Completed Excel export |
| `src/lib/w2w.ts` | WhenToWork CSV rows |
| `src/lib/w2wImport.ts` | Reading a WhenToWork CSV to auto-fill names/positions |
| `src/lib/summary.ts` | "Who works when" text |
| `src/lib/storage.ts` | Autosave + downloads |
| `src/components/*` | The screens (grid, officials, sidebar, settings, export) |
| `src/test/*` | Unit tests (`fixture.ts` builds a fake draft workbook) |
