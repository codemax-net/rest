# @codemax/rest

A generic JSON-document REST backend for [Express](https://expressjs.com/). Point it at a JSON dataset, give it a validator (a [jpath](https://s3.codemax.net/metaxas/jpath.git) schema is used as the example throughout), and get a full CRUD router with validation, optimistic concurrency, transactional rollback, and pluggable storage (memory, local file, Google Cloud Storage).

Every resource in the dataset is addressable by URL path; every mutation is validated against the schema before it is persisted, and rolled back if it fails.

## Installation

```
npm install git+https://s3.codemax.net/metaxas/rest.git
```

Dependencies: `express`, `@codemax/jpath`. The Google Cloud Storage backend additionally requires `@google-cloud/storage` (install it yourself if you use that backend).

## Quick start

```js
const express    = require('express');
const restInit   = require('@codemax/rest');
const jpath      = require('@codemax/jpath');
const fileStorage= require('@codemax/rest/storage/file-storage.js');

const app = express();
app.use(express.json({limit:'4mb', strict:false})); // application/json
app.use(express.text({limit:'50kb', type:'text/*'})); // text/plain (scalar values)

const colors = await restInit(
    fileStorage('./colors.json'),       // storage backend
    {                                   // jpath value test for the whole dataset (one way to write the validator)
        '*':{
            id : jpath.ID(),
            hex: /^#[0-9a-f]{6}$/,
            rgb: [jpath.limit(Number,0,255),jpath.limit(Number,0,255),jpath.limit(Number,0,255)]
        }
    },
    '',                                 // rootPath (optional, see below)
    {}                                  // initial dataset if storage is empty
);
app.use('/colors', colors);
app.listen(3000);
```

`restInit(fileStorage, datasetValidator, rootPath='', initDataset=null)` is **async** and returns an Express router.

- **fileStorage** — a storage abstraction (see [Storage backends](#storage-backends)).
- **datasetValidator** — a function `(dataset, baseUrl) => 0 | 'error message'`, or a jpath value-test pattern (the examples in this README use jpath; any function of that shape works just as well). It may also return a *corrected object*: if validation fails but the returned object itself passes the validator, it is adopted as an **upgrade** of the stored data (useful for schema migrations, e.g. combined with `jpath.testOrUpdate`).
- **rootPath** — a prefix prepended to request paths before resolving them in the dataset. Leave `''` unless the router is mounted in a way that strips a prefix you need back. With `rootPath=''`, `PUT /` replaces the entire dataset.
- **initDataset** — used when the storage is empty.

On startup the stored data is loaded and validated. Invalid data is logged (`contains INVALID data!`) but still served — fix or upgrade it via the validator.

The returned router also exposes: `router.load()`, `router.save(metadata?)`, `router.validate(throwError, req?)`, and `router.lastModified`.

## URL semantics

The URL path addresses a node of the JSON document:

```
GET /colors            → the whole dataset (object or array)
GET /colors/red        → dataset.colors.red (mounted at /colors: dataset.red)
GET /colors/red/hex    → a scalar value, e.g. "#ff0000"
GET /colors/red/rgb/0  → an array item
```

- Arrays: `GET` on an array returns its items with `null` entries filtered out. `DELETE` on an array item **splices** it (indices are *not* preserved — see the 2024/03/20 note in `rest.js`).
- **Falsy values** (`0`, `false`, `""`) currently respond `404` on GET/DELETE/PATCH because existence is checked by truthiness. Avoid storing bare falsy scalars as addressable resources.

### Query-string filtering (GET and PATCH)

A query string turns GET into a filter over the destination's values. The query parameters are coerced into a value-test pattern and each value of the destination is tested against it with `jpath.valueFilter`:

```
GET /colors?id=red&id=blue        → items whose id is 'red' OR 'blue'
GET /colors?rgb=255,0,0           → items whose rgb matches (comma lists become jpath.either)
GET /colors?hex                   → items that have a truthy 'hex' (bare key = true)
```

Query values are coerced before they become the filter: numeric strings become numbers, repeated keys become an alternation (`jpath.either(...)` in the example), a bare key means `true`. On **PATCH**, the same filter selects *multiple* items to patch at once. PUT/POST/DELETE/MOVE reject query strings with `400`.

**Reserved names in filters.** `__proto__` is a valid resource identifier (see [Security](#security)), but it may not be usable as a *filter key*: Express's query parser (`qs`, with `allowPrototypes` off by default) drops `__proto__` from `req.query`. The request then arrives with no filter at all, so `GET /items?__proto__=x` returns the whole collection instead of an error or an empty result. This is the query parser's behaviour, not the router's. If you need to filter on such a key, configure Express's query parser yourself (for example `app.set('query parser', …)`), understanding that this re-enables the prototype-related risks that setting guards against.

## HTTP methods

| Method | Semantics | Success |
|---|---|---|
| `GET` | Read a resource, or filter with a query string. Reloads from storage first. | `200` JSON |
| `HEAD` | Existence + `Last-Modified` headers, no body. | `200` |
| `PUT` | Create or replace the resource at the path. Missing intermediate objects are created (and rolled back if the transaction fails). `PUT /` (with `rootPath=''`) replaces the whole dataset. | `201` created (+ `Location`) / `200` replaced, JSON of the stored value |
| `POST` | Append to an array (index assigned, `Location` header), or insert into an object keyed by the body's `id` (must be unique). | `201` + `Location`, JSON of the stored item |
| `PATCH` | Merge-patch (RFC 7396): nested objects merge recursively, `null` deletes a property, arrays and scalars replace; a non-object patch replaces the target entirely. With a query string, patches all matching items (shallow `Object.assign`, an extension beyond RFC 7396). | `200` JSON of affected item(s) |
| `DELETE` | Remove the resource. **Idempotent**: deleting an absent key succeeds (`204`, by design). **Cascades**: if the parent becomes empty, it is removed too, recursively. | `204` |
| `MOVE` | Non-standard: rename an object key. Body is the new id as a JSON string, or `{"id":"newId"}` (which also updates the item's `id` property). | `200` JSON of the moved item |

Notes:

- The JSON returned after PUT/POST/PATCH/MOVE is the **stored** value, which may differ from the request body: the validator is allowed to normalize data (with jpath, for example, `jpath.ID()` enforces `id === key`).
- `PATCH` multi-item mode uses shallow assignment; single-resource mode uses the recursive merge with `null`-deletion.
- `DELETE` cascade example: deleting the only property of `/users/u1` also removes `u1` itself. Design schemas with this in mind (e.g. keep a mandatory `id` property so objects never become empty accidentally).

### Content negotiation

- Requests must `Accept: application/json` (else `406`).
- PUT/POST/PATCH/MOVE bodies must be `application/json` or `text/plain` (else `415`). Use `text/plain` for scalar values (strings, numbers).

### Prefer: return=minimal (RFC 7240)

Send `Prefer: return=minimal` on GET/PUT/PATCH to get a body-less `204` with `Preference-Applied: return=minimal` and `Location` headers instead of the representation. On POST the preference keeps the `201` status (with `Location` and `Preference-Applied`) but omits the body — as in RFC 7240's own example.

### Optimistic concurrency

Every successful mutation updates a locally maintained `Last-Modified` timestamp (second precision), returned on all responses together with `x-fs-last-modified` (the storage's own timestamp).

Clients send `If-Unmodified-Since: <date>`; if the dataset was modified more recently, the request fails with **`412 Precondition Failed`** and the message *"The storage of ... was modified by another user. Refresh and try again."* — refresh (GET) and retry.

Storage-level conflicts (another process wrote the file) are also surfaced as `412`, and the router reloads the dataset from storage.

### Error responses

| Code | Meaning |
|---|---|
| `400` | Query string on a method that doesn't support it |
| `403` | Forbidden path segment or body property (see [Security](#security)) |
| `404` | Resource not found (own properties only; DELETE of an absent key is `204`) |
| `406` | Client does not accept `application/json` |
| `409` | Validation failed (transaction rolled back), id conflict on POST/MOVE, or missing id |
| `412` | `If-Unmodified-Since` precondition failed, or storage generation conflict |
| `415` | Unsupported request content type |
| `500` | Internal error (message included; assumes authorized users) |

Because some proxies/load balancers strip the HTTP status phrase, the phrase is also sent as an **`x-status-phrase`** response header.

### Transactions

Every mutation: `backup()` (a `structuredClone` of the dataset) → apply → validate → save. If validation or saving fails, the backup is restored and the client gets `409` (or `412` + reload for storage conflicts). The dataset in memory is never left in an invalid state by a failed request.

## Storage backends

A storage is any object with the following members. The three bundled backends implement it; you can provide your own (a database, a remote API, …) as long as it behaves the same way.

```js
{
    name,                                                 // identifier, used in the router's log lines
    async loadData(),                                     // → the stored document as a string or Buffer of JSON
    async saveData(data, ifGenerationMatch, metadata),    // persists data; reports a conflict by throwing
    lastModified                                          // optional: a storage-side timestamp (Date or date string)
}
```

The semantics the router relies on:

- **`loadData()`** is called at startup, before every `GET`/`HEAD`, and whenever the router needs to resynchronise with the storage. It must resolve to the whole document as JSON text (a string or a `Buffer`); the router parses and validates it itself.
  - Resolve to a **falsy** value (`''`, `null`, `undefined`) only to say "nothing is stored yet". At startup the router then starts from the `initDataset` passed to `restInit`. A falsy value does not mean "keep what is in memory".
  - **Reject** (throw) when the document cannot be read. The router never writes over a dataset it could not read: a failed read before a write makes the write answer `503` until a later `loadData()` succeeds.
- **`saveData(data, ifGenerationMatch, metadata)`** must write the *whole* document (the router always sends the complete dataset as a JSON string) and resolve when the write is durable. Its other arguments are informational for simple backends:
  - `ifGenerationMatch` is `true` on every call: the router asks for a conditional write. A backend that can detect concurrent writers (the Google Cloud Storage backend uses the object generation) should refuse to overwrite a document changed by another process.
  - `metadata` describes the request that caused the write: `{method, path, query, title, user}`. `query` is the request's query string as JSON (or `''`), `title` is the request's `x-crud-title` header, and `user` is `req.user.id` when an authentication middleware set `req.user` (otherwise `''`). A backend may store it alongside the document or ignore it.
  - To report a **conflict** (the document was modified by another process since it was loaded), throw an error whose `code` is `412`. The router then reloads the document and answers `412 Precondition Failed`, so the client can refresh and retry. If that reload fails as well, the router answers `412` and refuses further writes with `503` until the storage is readable again — it never writes a dataset whose relationship to the stored one is unknown.
  - Throw any other error for an ordinary failure (disk full, network down). The router restores the dataset as it was before the request and answers `409` with the error message.
- **`lastModified`** is optional. When present, the router exposes it in the `x-fs-last-modified` and `x-original-date` response headers and uses it to initialise its own `Last-Modified` timestamp. The optimistic-concurrency header (`If-Unmodified-Since`) is handled by the router itself and does not depend on it.

A backend that cannot detect concurrent writers (such as the bundled file backend) may ignore `ifGenerationMatch` and never throw a `412`; the router still works, but lost updates between processes are not prevented.

### `storage/memory-storage.js`

```js
const storage = require('@codemax/rest/storage/memory-storage.js')('colors.json', JSON.stringify(initialData));
```

In-memory only; nothing is persisted. Ideal for tests.

### `storage/file-storage.js`

```js
const storage = require('@codemax/rest/storage/file-storage.js')(path, readopt={}, writeopt={flag:'w+'}, backupFreq=3);
```

Local file with timestamped backups: before each save the current file is renamed to `<path>.<timestamp>`. `backupFreq` controls backup granularity: `0` yearly, `1` monthly, `2` daily, `3` hourly (default), `4` per minute, `5` per second.

**Rudimentary — intended for localhost/testing only.** It does not implement generation preconditions (no multi-process conflict detection), and a missing file rejects `loadData`.

### `storage/google-storage.js`

```js
const getFileStorage = require('@codemax/rest/storage/google-storage.js');
const storage = getFileStorage('colors.json');            // default bucket
const storage2= getFileStorage('colors.json', myBucket);  // arbitrary bucket
```

Google Cloud Storage with real optimistic concurrency: reads track the file's `etag`/`generation`, saves use `ifGenerationMatch` preconditions, and conflicts raise `412`. Requires `@google-cloud/storage` and application-default credentials; the default bucket is `$GOOGLE_CLOUD_PROJECT.appspot.com` (resolved **at require time**). Per-request metadata (method, path, user, query, `x-crud-title` header) is attached to the stored object.

## Security

**This router performs no authentication or authorization.** Mount it behind your own auth middleware; error messages are returned to clients verbatim (the code assumes authorized users).

Hardening built in (mod 2026/12/05):

- **Prototype-pollution guards.** The module allows stores with otherwise "reserved" property names such as "constructor", "prototype", without polluting the prototype chain

Residual considerations:

- Body size limits are whatever your `express.json`/`express.text` middleware enforces — set them.
- The DELETE cascade (above) means a leaf delete can remove ancestor objects if they get empty; constrain it with your schema if that is undesirable.
- Keep Express patched (`npm audit`); the router inherits Express's security posture.

## Testing

```
npm test
```

Runs `rest.test.mjs`: an in-process Express app on port 3030 with memory storage, exercising GET/PUT/POST/PATCH/DELETE/MOVE, query filters, `Prefer: return=minimal`, `If-Unmodified-Since` concurrency, array semantics, the security regression tests (prototype pollution, inherited-property access), and an RFC-compliance battery. See [RFC-ANALYSIS.md](RFC-ANALYSIS.md) for the RFC-by-RFC analysis and the list of accepted deviations.

## License

ISC (source headers carry an MIT-style permission notice, © 2020 Ambianti B.V., author dr. G. Metaxas).