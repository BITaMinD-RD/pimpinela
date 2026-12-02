# The Pimpinela wire protocol (a JMAP profile over HTTP)

This is `core`'s: the envelope that every Pimpinela package (contacts, events) uses and that none of them repeats.

A store answers four verbs: `get`, `query`, `set` and `changes`, with the shape of JMAP (RFC 8620).
This file says how they travel over HTTP, in JSON, so that a client (in the browser, in JavaScript) and a server
(`Wire` in `core/js`, `pimpinela_core.wire` in `core/python`) can talk without more papers. What each verb and each field means for a given kind of object
(conditions, order, the errors of each verb) is the model of the package that owns the type (for contacts, `contacts/spec/MODEL.md`, section 3; for events, `events/spec/MODEL.md`, section 3). Here there is only the envelope.
The examples use an invented type, `things`.

**States.** The state strings in the examples (like `"2e46d73b:0"`) are the old style. A state is an opaque string: a client only
compares it and sends it back (in `ifInState`, `sinceState`), and never parses it. In the JavaScript store it is a fingerprint
of what is stored. A state belongs to a type (one state for all the `things`, another for the `places`).

## What the application sets and the package does not

- **The address** (for example `POST /admin/directory`) and how the caller is authenticated.
- **The capability name** (`using`): a string that the application declares once and accepts; core does not fix it. In the examples, `urn:example:pimpinela`.
  Each package has its own capability, one per kind of data as in JMAP (`urn:ietf:params:jmap:contacts`, `...:calendars`): `urn:pimpinela:contacts` and `urn:pimpinela:events`.
  An application that serves both declares both, and a request names the ones it uses.
- **The types** (`things`, or `entries` and `memberships` in contacts, `Calendar` and `CalendarEvent` in events): the name under which each store goes.
- **The rules** of who may touch what (`guard`): see "Vetoing a call".

## HTTP

- A single point: `POST <address>`, body `application/json`, UTF-8, one request.
- It answers **200** with `application/json` and `{"methodResponses": [...]}`. A failure of one call is also 200
  (it goes inside, in its `error`). That the client has no permission belongs to the application's HTTP (401, 403), before the envelope.
- A failure of the whole request is **400** with `application/problem+json` (RFC 7807): see "Request failures".
- A failure that is neither the store's nor about permission (a server error) is a normal 500; the client treats it as a network failure.

## The request

```json
{
  "using": ["urn:example:pimpinela"],
  "methodCalls": [
    ["things/query", {"filter": {"name": "ana"}}, "c1"],
    ["things/get", {"ids": ["u1"], "properties": ["name"]}, "c2"]
  ]
}
```

- `using`: a non-empty list of strings; each one has to be a capability that the application accepts.
- `methodCalls`: a list (it may be empty) of calls `[name, arguments, callId]`:
  - `name`: `"<type>/<verb>"`, the verb one of `get`, `query`, `set`, `changes`.
  - `arguments`: an object (`{}` if there are none).
  - `callId`: a string chosen by the client; the response returns it to match them up (it need not be unique).
- The calls run **in order**, each one with what the previous ones left (a `set` and then a `get` see the change).
  There is no transaction between calls: what one did is not undone if the next one fails.
- One request may mix types of several packages (`using` names all their capabilities); there are no result references between them (see "Limits, on purpose").

## The response

```json
{
  "methodResponses": [
    ["things/query", {"queryState": "2e46d73b:0", "canCalculateChanges": false, "position": 0, "ids": ["u1"]}, "c1"],
    ["things/get", {"state": "2e46d73b:0", "list": [{"id": "u1", "name": "ana"}], "notFound": []}, "c2"]
  ]
}
```

One response per call, **in the same order**, with the same `callId`. It is either `["<type>/<verb>", result, id]` or an error of
that call: `["error", {"type": "..."}, id]`. The other calls run all the same. There is no `sessionState`.

## The four verbs

The result is the verb's own (the contract). Examples with an invented `things` store.

### `get`

```json
["things/get", {"ids": ["u1", "zz"], "properties": ["name"]}, "c1"]
```
```json
["things/get", {"state": "2e46d73b:0", "list": [{"id": "u1", "name": "ana"}], "notFound": ["zz"]}, "c1"]
```
Without `ids`, all of them. Without `properties`, whole (`id` is always present).

### `query`

```json
["things/query", {"filter": {"name": "ana"}, "sort": [{"property": "name", "isAscending": true}], "limit": 10, "calculateTotal": true}, "c1"]
```
```json
["things/query", {"queryState": "2e46d73b:0", "canCalculateChanges": false, "position": 0, "ids": ["u1"], "total": 1}, "c1"]
```
Only ids; the objects are requested with a `get`. Also `position`, `anchor`, `anchorOffset`.
The filter is a condition (`{ "name": "ana", "role": "x" }`: all it says has to hold) or an operator (`{"operator": "AND" | "OR" | "NOT", "conditions": [...]}`), as JMAP says (RFC 8620, 5.5);
which conditions and which sorts a type has is the model's of the package that owns it. One that the store does not know is `unsupportedFilter` or `unsupportedSort`, never ignored.

### `set`

```json
["things/set", {
  "ifInState": "2e46d73b:0",
  "create": {"k1": {"name": "bo"}},
  "update": {"u1": {"address/city": "Hilltown", "email": null}},
  "destroy": ["u9"]
}, "c1"]
```
```json
["things/set", {
  "oldState": "2e46d73b:0",
  "created": {"k1": {"id": "f840cdd9-6d37-45e8-a2e2-4568a61bb697"}},
  "updated": {"u1": null},
  "destroyed": [],
  "notCreated": {},
  "notUpdated": {},
  "notDestroyed": {"u9": {"type": "notFound"}},
  "newState": "2e46d73b:2"
}, "c1"]
```
- `create`: `{clientKey: object}`; in `created` the same key gives the `id` that was used: whoever creates uses **that one**.
- `update`: `{id: patch}`; the patch is a `PatchObject` (key = path with `/`, value = what remains, `null` removes the field; `~1` is a `/` inside a name).
- `destroy`: list of ids.
- Each object goes on its own: one that cannot go comes back in `notCreated`, `notUpdated` or `notDestroyed` with `{"type": ..., "properties"?: [...], "description"?: "..."}`
  (`invalidProperties`, `notFound`, `invalidPatch`, `willDestroy`, `forbidden`...) and the others go in. It is a 200 and not an `error`.
- An `ifInState` different from the current state: the whole call fails with `["error", {"type": "stateMismatch"}, id]`.
- An id in both `update` and `destroy`: the change is not made and comes back in `notUpdated` with `willDestroy`; the deletion is made (RFC 8620, 5.3).

### `changes`

```json
["things/changes", {"sinceState": "2e46d73b:0", "maxChanges": 50}, "c1"]
```
```json
["things/changes", {"oldState": "2e46d73b:0", "newState": "2e46d73b:2", "hasMoreChanges": false, "created": ["f840cdd9-..."], "updated": ["u1"], "destroyed": []}, "c1"]
```
Each id comes once, by how it was and how it is: what was created and removed in between is not there. With `maxChanges` ids are counted, not events. A `sinceState` that the store cannot compute
(from another run, for example) is `["error", {"type": "cannotCalculateChanges"}, id]`, and the client reads everything again, as JMAP says.

## Errors

### Of a call (200, inside `methodResponses`)

`["error", {"type": "<type>"}, "<callId>"]`. The types are JMAP's and the contract's:

| `type` | when |
|---|---|
| `unknownMethod` | the type does not exist, the verb is not one of the four, the name is not `type/verb`, or that store does not have that verb (a read-only one has neither `set` nor `changes`) |
| `invalidArguments` | the call is not `[string, object, string]` (it is answered with the `callId` if it can be read and, if not, with `""`), or an argument is wrong (`limit`...) |
| `forbidden` | the application vetoed the call (`guard`) |
| `stateMismatch`, `unsupportedFilter`, `unsupportedSort`, `anchorNotFound`, `cannotCalculateChanges`... | the store's own |

A package may add types of its own (events: `tooManyOccurrences`); it says them in its own WIRE.md.
A failure **of one object** inside a `set` is not this: it goes in `notCreated`/`notUpdated`/`notDestroyed`.
`description` is not sent in an `error`: only `type`.

Examples:

```json
{"methodResponses": [
  ["error", {"type": "unsupportedFilter"}, "c1"],
  ["things/get", {"state": "2e46d73b:0", "list": [], "notFound": []}, "c2"]
]}
```
```json
{"methodResponses": [["error", {"type": "unknownMethod"}, "c1"]]}
```

### Of the request (400, `application/problem+json`)

If the whole request is not valid, no call runs and the body is a problem details object (RFC 7807) with the JMAP `type`,
`status` 400 and, sometimes, `detail` (text for people; nothing depends on it):

| `type` | when |
|---|---|
| `urn:ietf:params:jmap:error:notJSON` | the body is not valid JSON (nor UTF-8) |
| `urn:ietf:params:jmap:error:notRequest` | it is JSON but not a request: it is not an object, or `using` is not a non-empty list of strings, or `methodCalls` is not a list |
| `urn:ietf:params:jmap:error:unknownCapability` | some string in `using` is not a capability that the application accepts |

```json
{"type": "urn:ietf:params:jmap:error:unknownCapability", "status": 400, "detail": "not accepted: urn:other"}
```

## Vetoing a call (`guard`)

The application may give `guard(type, verb, arguments) -> arguments`. It is called before each call that was understood (not for an unknown method), with the
arguments without `accountId`. It may return them changed or raise `StoreError("forbidden")` (or another type): that call comes back as an error and the others go on.
Which rules there are (do not touch oneself, fixed groups...) belongs to the application; core does not know about them.

## Sign-in

Who is calling is the application's HTTP (a session, a token): it happens before the envelope and answers 401 or 403 there. **Passwords do not pass through here**: not in an object, not in a patch, not in a state,
not in a log. Checking one is a port of the package that has users (contacts: `identify`, which is told the directory and a password check and returns who the user is and their groups); core only fixes
that the credentials of the transport (cookies, headers) are the client's `send` and never part of the JSON of a call (`WireStore.http` sends `credentials: same-origin` and the headers it is given).

## Limits, on purpose

- **No result references** (`#ids`, `resultOf`): an argument that starts with `#` is not interpreted. To chain, the client sends another request.
- **No `accountId`**: if it comes in the arguments it is ignored and does not reach the store. The response does not carry it.
- **No `createdIds`**, nor `sessionState`, nor a session object (`/.well-known/jmap`), nor upload, download, `Foo/copy`, `queryChanges` (`canCalculateChanges` is always `false`), push or events.
- The values that cross are JSON: nothing else.
- Passwords: **they do not pass through here** (see "Sign-in").

## The client and the server, in each language

- **JavaScript**: `WireStore` (`core/js/WireStore.js`) is a store that talks over the wire, `new WireStore({ send, kind, capability })`: `get`, `query`, `set` and `changes` build a one-call request with
  `callId` `"0"`, send it with `send(request) -> response` and return the result; an `error` is thrown as a `StoreError` with its `type`. `WireStore.http(url, { fetch, headers })` is the `send` over `fetch`: a 400 is an error of
  the whole request (a `StoreError` with the `type` of its problem details); any other failure is an `Error` that carries only the status. `Wire.handle(request, stores, capabilities, guard)` is the server side, a pure function over json
  already read, and `Wire.local` a `send` that does not leave the process, for testing a client without a server.
- **Python**: `pimpinela_core.wire.WireStore(send, type, capability)` is the client with the same behaviour, and the server is

        from pimpinela_core import wire
        try:
            body = wire.handle(wire.loads(raw_body), {"things": things}, {"urn:example:pimpinela"}, guard)
        except wire.RequestError as error:
            status, body = 400, wire.problem_details(error)

  `handle` is a pure function over already-read JSON; `loads` raises the `notJSON`. An error that is not a `StoreError` (an application failure) comes out as it is from
  `handle`: the HTTP layer turns it into a 500.

The compliance cases of every package go through both ends too (store, `handle`, `WireStore`, with JSON there and back): see [`compliance/README.md`](compliance/README.md).
