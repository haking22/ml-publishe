# Phase 7: Local <-> Web inventory sync

## Endpoint

`POST /api/sync/inventory` (session cookie required; the user is always the session user, a `userId` in the body is ignored)

Request:
```json
{
  "since": "2026-10-08T12:00:00.000Z",
  "items": [
    { "propertyId": "49717", "title": "...", "sourceUrl": "https://...", "mlUrl": "https://...",
      "mlItemId": "MRD123", "publishedAt": "2026-10-07T05:32:28.639Z",
      "updatedAt": "2026-10-07T05:32:28.639Z", "deleted": false }
  ]
}
```
`since` is optional (omit for a full pull). Max 500 items per call (`400` above that).

Response:
```json
{
  "applied":     ["49717"],                    // client changes that won and were stored
  "conflicts":   [{ "propertyId": "1", "winner": "server", "server": { ... } }],
  "rejected":    [{ "index": 3, "propertyId": "x", "error": "items[3]: updatedAt inválido" }],
  "serverItems": [ { ...changes made by other devices/jobs since `since`... } ],
  "serverTime":  "...",
  "cursor":      "..."                         // send this as `since` next time
}
```
Invalid items are rejected individually; valid ones in the same call are still applied.

## Conflict resolution (timestamp based, last writer wins)

Per `(user, propertyId)`, compare the client's `updatedAt` with the stored `updated_at`:

| Case | Result |
|------|--------|
| no server row | insert, keep client `updatedAt` |
| client newer | client wins, row replaced (`applied`) |
| equal | no-op, already in sync |
| client older | server wins, returned in `conflicts` so the client can overwrite its copy |

Deletes are soft (`deleted_at`) and use the same rule: a delete only wins if it is newer than the last edit, and a newer edit resurrects a deleted item.

The client's `updatedAt` is stored verbatim, so all devices converge on the same value. Items stamped more than 5 minutes in the future are rejected, so a device with a wrong clock cannot make its edits unbeatable.

## Pull cursor and clock skew

Pulling uses `synced_at`, which is always set from the SERVER clock when a row is written (sync, job completion via `markPublished`, migration). A device whose clock is behind therefore cannot cause another device to miss its change. `cursor` trails `serverTime` by 5 seconds to cover transactions that commit slightly after the pull snapshot; the overlap only re-delivers items, and applying an item twice is harmless.

## Local client (Mac)

`scripts/sync-local.js` syncs `data/inventory.json` for one user:

```
SYNC_URL=https://your-app.up.railway.app SYNC_USER=luis22 SYNC_PASSWORD=... node scripts/sync-local.js
```
- Local items have no `updatedAt`, so `publishedAt` is used (a local `updatedAt` field wins if present).
- Server items and server-won conflicts are merged into the local file; `inventory.json.bak` is written first.
- The cursor is kept in `data/sync-state.json`.

## Limitations

- Last-writer-wins at whole-item granularity; concurrent edits to different fields of one item resolve to a single winner.
- Hard deletes are not propagated (soft delete tombstones stay in the table).
- `mlUrl`/`sourceUrl` must be `http(s)`.
