# antislop Audit 004: follow-up

**Date:** 2026-10-28
**Approved by the owner:** all findings, F1 to F7.
**Files changed:** `public/index.html`, `public/styles-improved.css`. Nothing in `src/` was touched, so the server did not restart and the "Pausar las 44 activas" run on the samantha account kept going (16 of 44 when this was written).

---

## What was fixed

### F1 (MEDIUM): a lost job now says so — fixed
- `watchBulk` keeps asking while the server cannot be reached ("No hay conexión con el servidor; vuelvo a intentarlo…") instead of stopping.
- When the server answers with no job, the run was forgotten by a restart: the status shows "Se perdió el avance porque el servidor se reinició. Lo que quedó sin hacer sigue en la tabla; pulsa el botón otra vez para continuar."
- **Checked:** rendered with `showBulkLost('delete')` in the running page. A real restart was not provoked, because it would have cut the live pause run.

### F2 (MEDIUM): keyboard focus is kept — fixed
- Starting a run moves focus from the hidden start button to Detener.
- Pressing Detener moves focus to the status line, which explains the wait.
- When a run ends and the table is redrawn, focus goes to the block's status line if it was in the block or already lost.
- The status line has `tabindex="-1"` (focusable by the page, no extra Tab stop) and the page's 3 px focus ring.
- **Checked:** focus on "Eliminar las 15 pausadas", then a running job shown, `document.activeElement` is `deleteAllStop`. Clicking the status line gives a visible 3 px ring (`rgb(13, 110, 106) solid 3px`).

### F3 (MEDIUM): the problems stay on top after validating — fixed
- At the end of "Validar propiedades", the "No disponibles" and "Sin comprobar" groups stay above the table; only the long "Disponibles" list is dropped, since the table already shows those.
- **Checked by code reading only.** A validation run was not started for this follow-up: it rewrites the Plusval status of every listing on the logged-in account (samantha) while a pause run is going.

### F4 (LOW): one failure no longer turns the summary red — fixed
- The summary keeps the normal color; only the part about failures (and a halt reason) is red.
- Singular and plural: "1 no se pudo eliminar y sigue en la tabla…", "2 no se pudieron eliminar y siguen…".
- **Checked:** summary color `rgb(92, 80, 73)`, failure part `rgb(163, 38, 28)`.

### F5 (LOW): bulk runs have a progress bar — fixed
- Same 10 px bar as the validation run, shown only while a run is going.
- **Checked:** live run, bar at 11 of 44, 10 px tall, full width at 375 px.

### F6 (LOW): no more "ya no están en Plusval" three times — fixed
- The intros now read after the alert: "De ellas, 34 siguen activas en Mercado Libre. Puedes pausarlas todas de una vez." and "De ellas, 15 ya están pausadas. Puedes eliminarlas todas de Mercado Libre de una vez." Singular: "De ellas, 1 sigue activa…", "De ellas, 1 ya está pausada."
- The note under the alert about the per-row Pausar button was removed; the pause block says the same thing one line below.

### F7 (LOW): the usual step leads — fixed
- "Pausar las N activas" uses the page's primary button style; "Eliminar las N pausadas" keeps the red outline style.

---

## Gate re-run for the changed parts

- R-02 PASS: no em or en dash in the added lines (diff checked).
- R-03 PASS: at 375 px no page overflow; Detener and "Eliminar las 15 pausadas" are 44 px tall; the bar ends at 359 px of 375.
- R-26 PASS: no new control without an action.
- R-27 PASS: empty (block hidden at 0), loading (bar and count), error (request error toast, lost job, no connection).
- R-32 PASS: focus handled at start, stop and end; visible ring on the status line.
- R-35: the page was run and the changed parts were exercised as listed above. Not clicked: Pausar, Eliminar and Detener on real listings (they change Mercado Libre, and a real run was already in progress), and the validation run (F3).
- Tests: `npm test` 223 of 223 pass (no test covers the page script).

Not done: dark mode was not rendered; the new class `.err-inline` uses the same `--error` token as `.err-text`, which audit 002 checked.
