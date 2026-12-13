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
  browser's `storage` event (`watchSaved`) and spots picks with `newPicks` (more than 2 changes at once = not a pick).
- Roster: column R of the sheet ("Picking Order", optional "New Kids" header). `settings.rosterGroups` (default off)
  only changes the display (one "Supervisors" list vs Returners/New kids). Sups added in Settings are group `extra`,
  kept in `settings.extraSups`, re-added to each imported sheet by `carryOverSups` (roster.ts), and written under the
  Picking Order list (yellow) by the Excel export.
- Coverage check (`src/lib/coverage.ts`, Coverage button): read-only comparison of a Fusion Play schedule with the draft.
- Sup shift numbers are always computed 1..N across the week (`shiftNumbers`), never stored.
- Days with added/deleted shifts get their Excel block rewritten. Otherwise cells are edited in place. Changes = yellow FFFF00.

## Open items / unverified assumptions
- The parser was built from the user's description, not a real director file. Verify against a real file when available.
- Open (unassigned) official shifts export with a blank employee. Unconfirmed that WhenToWork accepts this
  (configurable: Settings → Officials & positions → open employee value).
- The WhenToWork schedule-CSV reader finds columns whose headers contain "employee" / "position". Real export headers are unverified.
- Sport registry rows/refs come from the user (3v3 0, BVB 0, IN SOC 2, FFB=7on7 3). Outdoor soccer and 4on4 FFB
  rows are not added yet (refs unknown). W2W position list is hard-coded in `W2W_POSITIONS` (sports.ts).
- Coverage check (`src/lib/coverage.ts`): built without a real Fusion Play export. Columns are found by header words
  (`COLUMN_WORDS`). `sample/Sample Fusion Play schedule - week of 9-6.csv` is made up. Verify with a real export.
- The Settings "unexpected scroll" fix (label→div, internally scrolling modal) was not checked in a browser.
