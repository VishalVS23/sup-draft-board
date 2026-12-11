# Sup Draft Board: notes for Claude

A static Vite + React + TypeScript app (no backend) for running an intramural supervisor shift draft live on
Zoom, plus an Officials (referee) tab. It exports a completed Excel sheet (ExcelJS) and a WhenToWork import CSV.
The user is a student, not a full-time dev: keep code simple and well commented, and explain changes plainly.
The README has user docs and a code map.

## Commands
- `npm run dev`: dev server at http://localhost:5173 (the localStorage draft is tied to this port)
- `npm test`: Vitest unit tests (`src/test/`, fixture workbook built in `src/test/fixture.ts`)
- `npx tsc -p tsconfig.json`: type-check (TypeScript 7)
- `npm run build`: type-check + build to `dist/`
- `node sample/make-sample.mjs`: regenerates the sample draft .xlsx

## Deploy
- Repo: https://github.com/VishalVS23/sup-draft-board (public, branch `main`)
- Live: https://vishalvs23.github.io/sup-draft-board/
- Every push to `main` runs tests + build and deploys via `.github/workflows/deploy.yml` (Pages source = GitHub Actions).

## Architecture in one breath
- `Draft` (src/types.ts) = one week's state. It is autosaved to localStorage and undo/redo goes through `src/lib/reducer.ts`.
  `Settings` = cross-week preferences (WhenToWork names, positions, CSV columns). Defaults are in `src/config.json`.
- The original uploaded .xlsx is kept in localStorage (base64) and re-opened for the Excel export.
- Name boxes are keyed `"<shiftId or officialSlotId>:<boxIndex>"`. `NavContext` (src/components/inputs.tsx)
  handles Enter/Tab focus movement and drag-and-drop (`setBoxes` reducer action = one undo step).
- Sup shift numbers are always computed 1..N across the week (`shiftNumbers`), never stored.
- Days with added/deleted shifts get their Excel block rewritten. Otherwise cells are edited in place. Changes = yellow FFFF00.

## Open items / unverified assumptions
- The parser was built from the user's description, not a real director file. Verify against a real file when available.
- Open (unassigned) official shifts export with a blank employee. Unconfirmed that WhenToWork accepts this
  (configurable: Settings → Officials & positions → open employee value).
- The WhenToWork schedule-CSV reader finds columns whose headers contain "employee" / "position". Real export headers are unverified.
- Officials-per-sport counts and sport codes in `src/config.json` are placeholder guesses.
- GitHub Actions warns that actions/checkout@v4 etc. target the deprecated Node 20. Bump the action versions eventually.
