# `@codemax/rest`

`@codemax/rest` exposes a JSON dataset through an Express router. It provides path-based CRUD operations, dataset validation, optional authorization middleware, and interchangeable storage adapters.

## Requirements

- Node.js 22 or later
- Express 4
- `@codemax/jpath` for validation and query filtering

The runtime uses the `structuredClone` and `Promise.withResolvers` globals.

## Install

```sh
npm install git+https://s3.codemax.net/metaxas/rest.git
```

The Google Cloud Storage adapter requires the optional `@google-cloud/storage` package. Install it when using that adapter.

## Quick start

```js
const express = require('express');
const restInit = require('@codemax/rest');
const memoryStorage = require('@codemax/rest/storage/memory-storage.js');

async function main() {
  const app = express();
  const initialColors = {
    red: { id: 'red', hex: '#ff0000' },
    blue: { id: 'blue', hex: '#0000ff' },
  };

  // Install body parsers before mounting the router.
  app.use(express.json({ strict: false }));
  app.use(express.text({ type: 'text/*' }));

  const colorsRouter = await restInit(
    memoryStorage('colors', JSON.stringify(initialColors)),
    dataset => dataset && dataset.red ? 0 : 'A red color is required'
  );

  app.use('/colors', colorsRouter);
  app.listen(3000, () => console.log('Listening on port 3000'));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
```

The example makes the dataset available at `http://localhost:3000/colors`. For example, `GET /colors/red/hex` returns `"#ff0000"` as JSON.

## Initializer

The CommonJS entry point exports an asynchronous initializer:

```js
const router = await restInit(
  storageHandler,
  datasetValidator,
  datasetRootPath = '',
  initDataset = null,
  authorizationCheck = undefined,
  allowInherited = false
);
```

The initializer loads the dataset from `storageHandler` and returns an Express router. When storage contains no data, it saves `initDataset` and uses that value. The validator may be a function receiving `(dataset, baseUrl)` or a value-test pattern accepted by `@codemax/jpath`. Return a falsy value when the dataset is valid. A truthy validation result rejects a mutation with `409 Conflict`. During initialization, a validation result that is itself accepted by the validator is used as the in-memory dataset.

`datasetRootPath` selects the subtree served by the router. For example, setting it to `catalog/items` makes `GET /api/42` address `dataset.catalog.items["42"]` when the router is mounted at `/api`. An empty value serves the entire dataset. A root-level `PUT` with an empty root path replaces the complete dataset.

`authorizationCheck` is optional Express middleware invoked before a routed operation. Call `next()` to continue or send a response to reject the request. The router does not authenticate requests itself.

`allowInherited` defaults to `false`. When enabled, lookups may resolve inherited properties. The returned router exposes the same setting and allows it to be changed after initialization.

## Routes

The URL path identifies a value in the JSON dataset. Path segments are decoded before lookup. GET and HEAD return `406 Not Acceptable` when the request's `Accept` header excludes `application/json`. Mutation bodies must use `application/json` or `text/plain`, and the application must install a suitable body parser before the router. Use `express.json({ strict: false })` when JSON scalar values should be accepted.

| Method | Behavior | Typical success status |
| --- | --- | --- |
| `GET` | Returns the addressed value as JSON. A missing value or a value of `null` returns `404`. Null entries are omitted from array responses. | `200` |
| `HEAD` | Performs the GET existence check and returns headers without a body. | `200` |
| `PUT` | Creates or replaces a value. Missing intermediate object properties are created. A root-level PUT can replace the complete dataset. | `201` for a new path, `200` for an existing path or dataset replacement |
| `POST` | Appends an item to an array, or adds an object to an object collection using its `id` as the key. | `201` with a resource location, or `204` when none is produced |
| `PATCH` | Recursively merges an object body into the addressed value. A `null` property removes that own property. Array-valued properties replace their values. | `200` |
| `DELETE` | Removes an own property or splices an array item. Empty parent objects and arrays may also be removed recursively. | `204` |
| `MOVE` | Renames an object property. This non-standard method is supported by the router. | `200` |

For object collections, POST expects an object with an `id` property and returns `409 Conflict` if that key already exists. For array collections, POST appends the body and uses its new array index. MOVE accepts a JSON string containing the new key or an object with an `id` property. When given an object, MOVE also updates the moved item's `id`. MOVE does not support arrays.

GET and PATCH support query-string filters. Query values that look numeric are converted to numbers, repeated keys are treated as alternatives, and a key without a value matches falsy values. For example, `GET /colors?id=red&id=blue` selects values whose `id` is `red` or `blue`. Query filtering uses `jpath.valueFilter`.

PUT, POST, DELETE, and MOVE reject query strings with `400 Bad Request`. DELETE returns `404 Not Found` when the target is absent. Removing an array item shifts the later indices because the router uses array splice semantics. A directly addressed leaf value of `0`, `false`, or `''` can be read, though some write operations use truthiness checks when resolving intermediate path nodes.

PATCH with a non-object body, including `null`, follows PUT behavior. A top-level array body is processed as an object with numeric keys. PATCH with a query string applies the patch to each matching value. Both query-based PATCH and MOVE are extensions beyond standard REST method semantics.

## Responses and conditional writes

Mutation responses include the stored value when the method returns a representation. GET, PUT, POST, and PATCH support `Prefer: return=minimal`.
A minimal response has no body and includes `Preference-Applied: return=minimal`. Status and `Location` behavior depends on the method. HEAD, DELETE, and MOVE do not use this preference.

Successful operations include `Last-Modified` and `x-fs-last-modified` headers when applicable. A storage adapter may provide `lastModified`, which the router exposes as `x-original-date` on reads and uses to initialize its modification timestamp.

Clients may send `If-Unmodified-Since` with a write. The router returns `412 Precondition Failed` when the supplied date is equal to or earlier than its current modification timestamp. Because HTTP dates have one-second precision and the timestamp belongs to the whole router, an unchanged resource or a change to another resource can still cause this response. The router also passes a conditional-write flag to the storage adapter. If the adapter detects a generation conflict and throws an error with `code: 412`, the router reloads the dataset and returns the conflict.

Each router serializes its mutations, including the storage save. GET reloads storage under the same lock, then reads the in-memory dataset without holding it. A GET that overlaps a mutation may observe the mutation before it is saved. If the mutation later fails, the router restores the prior dataset. Clients that require the latest committed state should retry after a failed or overlapping write.

Mutation requests may include `Prefer: respond-async` to defer persistence. 
The router applies the change to its in-memory dataset and sends the usual method-specific response with the header `Preference-Applied: respond-async` set without waiting for the storage save. 
The first request without a positive `wait` preference schedules a save after 30 seconds. 
Further requests without a positive `wait` reuse that pending deadline. 
A positive `wait=<seconds>` preference resets the pending save delay. 
Reads through the same router see the in-memory change during this interval, while other processes and restarts may still see the previous stored dataset.
A deferred save failure is logged after the response has already been sent.
A later async mutation can schedule another save.

## Storage adapters

A storage handler implements `loadData(ifGenerationNotMatch)` and `saveData(data, ifGenerationMatch, metadata)`. The router stores the complete dataset as a JSON string.

- `loadData` returns a JSON string or `Buffer` when data is available, `undefined` when no data exists, or `null` when a conditional read confirms that data has not changed.
- `saveData` receives serialized dataset data. Router-initiated conditional reads and writes currently pass the truthy strings `'ifGenerationNotMatch'` and `'ifGenerationMatch'`. Custom adapters should treat these values as enabled flags rather than expecting booleans or generation numbers.
- Save metadata contains `seq`, `method`, `path`, `title`, `query`, and `user`. The title comes from `x-crud-title`. The user is taken from `req.user.id` when available.
- An adapter may expose `lastModified` to provide its stored timestamp.

### In-memory storage

```js
const memoryStorage = require('@codemax/rest/storage/memory-storage.js');
const storage = memoryStorage('colors', JSON.stringify(initialDataset));
```

Adapters created with the same name share data and a generation counter within the process. Data is lost when the process exits.

### File storage

```js
const fileStorage = require('@codemax/rest/storage/file-storage.js');
const storage = fileStorage('./data/colors.json');
```

The signature is `fileStorage(path, readopt = {}, writeopt = { flag: 'w+' }, backupFreq = 3)`. The current implementation does not use `readopt`.

Before each save, the adapter copies the existing live file to `<path>.bk`, replacing it with the immediately previous file version. The first save does not create a `.bk` file. A positive `backupFreq` also enables periodic history backups. The adapter retains the first live-file snapshot in each period. Set `backupFreq` to `0` to disable periodic history files while continuing to update `.bk` on every save. Values `1` through `5` set the history interval to monthly, daily, hourly, per-minute, or per-second. Backup errors abort the save.

The adapter uses a lock directory and checks file generations before conditional writes. If a `<path>.lock` directory remains at startup, loading stops with an error that identifies the lock. After confirming no other process is running, remove the directory and restart. If the adapter cannot remove the lock after a successful save, it logs a `CRITICAL` message and does not report the committed save as failed. The next startup will stop until the lock is removed.

### Google Cloud Storage

```js
const googleStorage = require('@codemax/rest/storage/google-storage.js');
const storage = googleStorage('colors.json');
// A bucket object may also be supplied as the second argument.
```

Install `@google-cloud/storage` and configure Google Cloud credentials before requiring the adapter. By default, it uses the `${GOOGLE_CLOUD_PROJECT}.appspot.com` bucket, determined when the module is loaded. The adapter tracks object generations for conditional writes.

## Router controls

The returned router exposes additional methods and properties:

| Member | Description |
| --- | --- |
| `router.load(ifGenerationNotMatch)` | Reloads data when storage reports a change and returns the current dataset. |
| `router.validate(throwError, req, testDataset)` | Validates `testDataset`, or the current dataset when omitted. Returns a boolean unless `throwError` is truthy and validation fails, in which case it throws an object with `code: 409` and a `message`. |
| `router.save(metadata)` | Persists the current dataset and updates the router's modification timestamp. |
| `router.lastModified` | Exposes the current timestamp, response headers, and its `update()` and `validate(req, res)` methods. |
| `router.authorizationCheck` | Gets or replaces the authorization middleware. The setter accepts a function or `undefined`. |
| `router.datasetRootPath` | Gets or updates the root path. Assigning a nullish value resets it to an empty string. |
| `router.allowInherited` | Gets or updates inherited-property lookup behavior. |
| `router.sRestPathAndFilter` | Symbol used to store the parsed path and query filter on a request. |

## Security considerations

Mount the router behind the application's authentication and access-control middleware. The optional `authorizationCheck` hook provides route-level access control but does not authenticate requests.

With the default `allowInherited: false`, property lookups are limited to own properties. Enabling inherited-property lookup changes the accessible dataset surface. For example, GET can expose inherited properties, including `Object.prototype` at `/__proto__`.

A root-level PUT with an empty `datasetRootPath` replaces the complete dataset. Query parameters are converted and passed to `@codemax/jpath`. Nested query objects, such as `?a[b]=c` with Express's extended query parser, are passed through unchanged.

## Tests

Run the test suite with:

```sh
npm test
```

## License

The package manifest declares the ISC license. Source files include an MIT-style permission notice.
