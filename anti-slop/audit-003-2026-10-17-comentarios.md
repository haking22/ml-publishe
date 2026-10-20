# antislop-code Audit Report 003 (code comments)

**Date:** 2026-10-17
**Project:** ML Publisher
**Mode:** AFTER
**Scope:** every `//` comment in `src/`, `scripts/` and `tests/` (264 comment lines), searched for decorative separators, ALL CAPS labels, end markers, step narration, vague TODOs, emoji and comment blocks of 4 or more lines. The files written this session (`title.js`, `retitle.js`, `title.test.js`) were read line by line.
**Method:** grep plus reading. No code was touched.

---

## Verdict

**Almost clean.** 4 findings, all LOW. The repo has no end markers, no step narration, no vague TODOs and no decorative emoji in comments. The `✅` and `🏠` in `tests/text.test.js:7` are test data, not comments, and stay.

---

## Findings

### C1 (LOW): `====` banners above test groups
- **Tell:** decorative separators.
- **Evidence:** `tests/phase8.test.js:69`, `:198`, `:230` are `// =====…` lines directly above `describe('Auth')`, `describe('Inventory')` and `describe('Server configuration')`.
- **Fix (not applied):** delete the three lines. The `describe` names already label each group.

### C2 (LOW): `---- … ----` labels
- **Tell:** decorative separators and an empty label.
- **Evidence:** `tests/phase8.test.js:16` (`// ---- environment must be set before the app modules are loaded ----`) and `:27` (`// ---- helpers ----`).
- **Fix (not applied):** line 16 carries a real constraint, so reword it as a plain line: `// Set the environment before the app modules load.` Delete line 27.

### C3 (LOW): Stale and long header in `retitle.js`
- **Tell:** over-explained comment, and one sentence that is no longer true.
- **Evidence:** `scripts/retitle.js:7` says "Se detiene en el primer fallo", but since the last change the script skips a failed listing and stops after three failures in a row. The header runs 7 lines (`:2-8`).
- **Fix (not applied):** keep the usage line and cut the rest to two lines: that without `--apply` it only reads and writes the report, and that `--apply` changes titles one by one, skips a listing that fails and stops after three failures in a row.

### C4 (LOW): Three-line header in `title.js`
- **Tell:** over-explained comment.
- **Evidence:** `src/backend/services/title.js:1-3` says why the title is composed, which facts it uses and the exception for the project name.
- **Fix (not applied):** two lines: why the title is composed from type, operation, rooms, area and place, and that only the project name survives from the Plusval title.

---

## Kept on purpose

- `scripts/publish-list.js:2-8` and `scripts/retitle.js:2` usage headers: they document the command line.
- `src/backend/services/title.js:9, 14, 30, 46` and `scripts/retitle.js:43, 46, 82`: each states a rule or a trap the code does not show.

## Note

`tests/phase8.test.js` already has 12 uncommitted added lines from before this audit. C1 and C2 only touch comment lines, but they are in a file with work in progress.

---

## Fix log (approved: C1 to C4)

- **C1 fixed.** The three `// =====` lines were removed from `tests/phase8.test.js`.
- **C2 fixed.** Line 16 now reads `// Set the environment before the app modules load.` and the `// ---- helpers ----` line was removed.
- **C3 fixed.** The `scripts/retitle.js` header is two lines after the usage line and now says the script skips a failed listing and stops after three failures in a row.
- **C4 fixed.** The `src/backend/services/title.js` header is two lines.

Verification: a line-by-line diff of `tests/phase8.test.js` against a copy made before the edit shows only the comment lines above. `node --check` passes on the three files and the 10 tests in `tests/title.test.js` pass. The Postgres-based tests, including `phase8.test.js`, were not run: they fail on this machine because of a missing library.
