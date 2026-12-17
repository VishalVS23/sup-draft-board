# Sup Draft Board: notes for Claude

A static Vite + React + TypeScript app (no backend) for running an intramural supervisor shift draft live on
Zoom, plus an Officials (referee) tab. It exports a completed Excel sheet (ExcelJS) and a WhenToWork import CSV.
The user is a student, not a full-time dev: keep code simple and well commented, and explain changes plainly.
The README has user docs and a code map.

## Commands
- `npm run dev`: dev server at http://localhost:5173 (the localStorage draft is tied to this port)
- `npm test`: Vitest unit tests (`src/test/`, fixture workbook built in `src/test/fixture.ts`).
  On this Windows machine, run it from an uppercase-drive path (`C:\Users\...`). From `c:\...` (VS Code's default)
  every file fails with "Cannot read properties of undefined (reading 'config')", because Vitest gets loaded twice.
- `npx tsc -p tsconfig.json`: type-check (TypeScript 7)
- `npm run build`: type-check + build to `dist/`
- `node sample/make-sample.mjs`: regenerates the sample draft .xlsx
- Commits: use Bash with `git commit -F <message file>`. Windows PowerShell 5.1 mangles double quotes in `-m` messages.

## Deploy
- Repo: https://github.com/VishalVS23/sup-draft-board (public, branch `main`)
- Live: https://vishalvs23.github.io/sup-draft-board/
- Every push to `main` runs tests + build and deploys via `.github/workflows/deploy.yml` (Pages source = GitHub Actions).

## Architecture in one breath
- `Draft` (src/types.ts) = one week's state. It is autosaved to localStorage and undo/redo goes through `src/lib/reducer.ts`.
  `Settings` = cross-week preferences (WhenToWork names, sport registry, CSV columns). Defaults are in `src/config.json`.
- Sport registry (`settings.sports`, logic in `src/lib/sports.ts`): picked `sportId` > exact label/alias match
  (case/space-insensitive, top row wins) > default positions. `withDefaults` in storage.ts migrates the old
  4-table shape (positions.bySport, sportCodes, officials.countBySport).
- The original uploaded .xlsx is kept in localStorage (base64) and re-opened for the Excel export.
- "Save draft" / "Open…" (`src/lib/draftFile.ts`): one .json with `app: 'sup-draft-board'`, `fileVersion`, the draft,
  the original .xlsx (base64) and settings. Bump `FILE_VERSION` only for changes old versions can't read.
- Name boxes are keyed `"<shiftId or officialSlotId>:<boxIndex>"`. `NavContext` (src/components/inputs.tsx)
  handles Enter/Tab focus movement and drag-and-drop (`setBoxes` reducer action = one undo step).
- Presenter window = same page with `?present` (switch in main.tsx). Read-only; it re-reads localStorage on the
  browser's `storage` event (`watchSaved`) and spots picks with `newPicks` (more than 2 changes at once = not a pick). The reducer also stores the last pick in `Draft.lastPicks`, so a presenter opened mid-draft shows it.
- Roster: column R of the sheet ("Picking Order", optional "New Kids" header). `settings.rosterGroups` (default off)
  only changes the display (one "Supervisors" list vs Returners/New kids). Sups added in Settings are group `extra`,
  kept in `settings.extraSups`, re-added to each imported sheet by `carryOverSups` (roster.ts), and written under the
  Picking Order list (yellow) by the Excel export.
- Coverage check (`src/lib/coverage.ts`, Coverage button): read-only comparison of a Fusion Play schedule with the draft.
- Sup shift numbers are always computed 1..N across the week (`shiftNumbers`), never stored.
- Overlap warnings (`findWarnings`): same building + overlap of 15 min or less = a back-to-back double, not red
  (real W2W doubles are 5:45-8:00 then 7:45-11:00).
  WhenToWork makes you override overlapping shifts, so the W2W CSV (`adjustDoubles` in w2w.ts) starts that person's
  later shift when the first ends (8:00 - 11:00). Only their row; the draft/Excel keep 7:45. Listed in Export.
- Auto-pick button (`src/lib/autopick.ts`): fills empty sup boxes round by round down the picking order, random shift
  each pick, no clashes (`clashes` in draft.ts, shared with findWarnings). One `setBoxes` = one undo step.
- Days with added/deleted shifts get their Excel block rewritten. Otherwise cells are edited in place. Changes = yellow FFFF00.

- Start from Fusion Play (decided 2026-12-15, replaces needing the director's sheet): `skeleton.ts` builds sup
  shifts from games (per sport row: facility, supCount, supLead, supStay, splitOver; defaults 30/60/1/never;
  second shift starts HANDOFF=15 min before its first game). `skeletonSheet.ts` writes a director-layout .xlsx, which
  goes through the normal parseWorkbook + preview flow (and is the "blank sheet" sent to Matt). Ref slots are built
  from the same games. Picking order changes weekly (Matt decides): "Paste order" → `setRoster` + `Draft.rosterRewrite`
  (the Excel export rewrites column R). Checked on the real 11/15 file: BB/IWP all nights and Mon DB match Draft 8.
- Year: sheets have none. Importing a sheet sets `settings.year` from the title's weekday + date (`guessYear`,
  e.g. Sunday 1/17 → 2027 when opened in Dec 2026); otherwise `effectiveYear` = settings.year or this year.
- Multi-week drafts (`src/lib/weeks.ts`): a title like "Sunday 11/15- Tuesday 12/8" repeats every pick weekly to
  the last date. `Draft.skip` holds no-games dates (read from a "No Games ..." sheet note, editable in Export).
  "(Only 12/4)" in a sport limits it to those dates. Used by the W2W CSV, "who works when" and coverage.

- WhenToWork import confirmed 2026-12-15 (Claude in Chrome test): rows land on the right day/time/position, blank
  employee = open shift. Upload only fills the week on screen, so Export gives one CSV per week (`draftWeeks`).
  An unknown employee name imports as Unassigned: `settings.w2wEmployees` (from the W2W export) is checked in Export.
  `slotsFromGames` copies ref counts to draft dates outside the Fusion file's date range.

## Open items / unverified assumptions
- Checked 2026-12-14 against real files (kept outside the repo, never commit them: they have real names):
  director sheets Draft 7/8 parse correctly, the real WhenToWork export reads (Employee Name / Position Name), and
  Fusion Play's "Game Reports" CSV reads (date+time in one cell, Team One/Two, no facility, no end time).
- Open (unassigned) official shifts export with a blank employee: confirmed working in WhenToWork (2026-12-15).
- "Start from Fusion Play" UI was clicked through in headless Edge with the sample file only; not yet with a real
  upcoming-games export. Not built yet from the 12-15 test report: refs "per shift" vs "per game" per sport (IWP needs
  2 per shift), nickname match suggestions, Coverage using time/facility, a lasting import summary, explaining
  "(Only 12/4)" in Coverage.
- Sport registry `refs` = officials PER GAME. Main flow: Officials tab → "Build from Fusion Play games"
  (`slotsFromGames` in coverage.ts): per sup-shift block (same day/sport/time) and date, boxes = most games
  starting at once × refs. Those slots have `date` + `fromGames` (re-sync leaves them alone). Matched the real
  W2W official shifts for the week of 11/15 night by night. Fallback "Create slots without Fusion Play" = one
  slot per sup shift with `refs` boxes. Values (2026 history + user): BB 3, 7on7 FFB 3, OSOC 2, Softball 2,
  IN SOC 2, VB 2, 4on4 FFB 2, IWP 1, DB 0, self-officiated 0. Ref start = first game − `refLead` (15) but not
  before the sup start; `refLead` unset = with the sups (IWP). Matched real start times all week. New built-in rows reach existing browsers once (`sportsSeen` in storage.ts).
  Saved rows from before `refLead` existed (IN SOC, FFB) get the built-in value once (`refLeadSeen`).
  IWP: the pool fits at most 2 games at once, so 1 per game gives 2 refs on any night with 2 games (all of 11/15 week).
  W2W position list is hard-coded in `W2W_POSITIONS` (sports.ts).
- The Settings "unexpected scroll" fix (label→div, internally scrolling modal) was not checked in a browser.
