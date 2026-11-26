# Rosetta wire protocol (a JMAP profile over HTTP)

A Rosetta store answers four verbs: `get`, `query`, `set` and `changes`, with the shape of JMAP (RFC 8620).
This file says how they travel over HTTP, in JSON, so that a client (in the browser, in JavaScript) and a server
(`rosetta/wire.py`, in Python) can talk without more papers. What each verb and each field means (conditions, order,
the errors of each verb) is the contract of [`MODEL.md`](MODEL.md), section 3; its comparison with JMAP is in [`ROSETTA.md`](ROSETTA.md); the data model behind the entries and memberships that
travel here is described in [`MODEL.md`](MODEL.md). Here there is only the envelope.

**States.** The state strings in the examples (like `"2e46d73b:0"`) are the old style. A state is an opaque string: a client only
compares it and sends it back (in `ifInState`, `sinceState`), and never parses it. In the JavaScript store it is now a fingerprint
of what is stored.

## What the application sets and Rosetta does not

- **The address** (for example `POST /admin/directory`) and how the caller is authenticated.
- **The capability name** (`using`): a string that the application declares once and accepts; Rosetta does not fix it.
  In the examples, `urn:example:rosetta`.
- **The types** (`entries`, `memberships`, or whatever the application serves): the name under which each store goes.
- **The rules** of who may touch what (`guard`): see "Vetoing a call".

## HTTP

- A single point: `POST <address>`, body `application/json`, UTF-8, one request.
- It answers **200** with `application/json` and `{"methodResponses": [...]}`. A failure of one call is also 200
  (it goes inside, in its `error`). That the client has no permission belongs to the application's HTTP (401, 403), before the envelope.
- A failure of the whole request is **400** with `application/problem+json` (RFC 7807): see "Request failures".
- A failure that is neither Rosetta's nor about permission (a server error) is a normal 500; the client treats it as a network failure.

## The request

```json
{
  "using": ["urn:example:rosetta"],
  "methodCalls": [
    ["entries/query", {"filter": {"userName": "ana"}}, "c1"],
    ["entries/get", {"ids": ["u1"], "properties": ["userName"]}, "c2"]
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

## The response

```json
{
  "methodResponses": [
    ["entries/query", {"queryState": "2e46d73b:0", "canCalculateChanges": false, "position": 0, "ids": ["u1"]}, "c1"],
    ["entries/get", {"state": "2e46d73b:0", "list": [{"id": "u1", "userName": "ana"}], "notFound": []}, "c2"]
  ]
}
```

One response per call, **in the same order**, with the same `callId`. It is either `["<type>/<verb>", result, id]` or an error of
that call: `["error", {"type": "..."}, id]`. The other calls run all the same. There is no `sessionState`.

## The four verbs

The result is the verb's own (the contract). Examples with an invented `entries` store.

### `get`

```json
["entries/get", {"ids": ["u1", "zz"], "properties": ["userName"]}, "c1"]
```
```json
["entries/get", {"state": "2e46d73b:0", "list": [{"id": "u1", "userName": "ana"}], "notFound": ["zz"]}, "c1"]
```
Without `ids`, all of them. Without `properties`, whole (`id` is always present).

### `query`

```json
["entries/query", {"filter": {"userName": "ana"}, "sort": [{"property": "userName", "isAscending": true}], "limit": 10, "calculateTotal": true}, "c1"]
```
```json
["entries/query", {"queryState": "2e46d73b:0", "canCalculateChanges": false, "position": 0, "ids": ["u1"], "total": 1}, "c1"]
```
Only ids; the entries are requested with a `get`. Also `position`, `anchor`, `anchorOffset`.

### `set`

```json
["entries/set", {
  "ifInState": "2e46d73b:0",
  "create": {"k1": {"roles": ["user"], "userName": "bo"}},
  "update": {"u1": {"name/full": "Ana B", "email": null}},
  "destroy": ["u9"]
}, "c1"]
```
```json
["entries/set", {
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
- `update`: `{id: patch}`; the patch is a `PatchObject` (key = path with `/`, value = what remains, `null` removes the field).
- `destroy`: list of ids.
- Each object goes on its own: one that cannot go comes back in `notCreated`, `notUpdated` or `notDestroyed` with `{"type": ..., "properties"?: [...], "description"?: "..."}`
  (`invalidProperties`, `notFound`, `invalidPatch`, `willDestroy`, `forbidden`...) and the others go in. It is a 200 and not an `error`.
- An `ifInState` different from the current state: the whole call fails with `["error", {"type": "stateMismatch"}, id]`.

### `changes`

```json
["entries/changes", {"sinceState": "2e46d73b:0", "maxChanges": 50}, "c1"]
```
```json
["entries/changes", {"oldState": "2e46d73b:0", "newState": "2e46d73b:2", "hasMoreChanges": false, "created": ["f840cdd9-..."], "updated": ["u1"], "destroyed": []}, "c1"]
```
A `sinceState` that the store cannot compute (from another run, for example) is `["error", {"type": "cannotCalculateChanges"}, id]`.

## Errors

### Of a call (200, inside `methodResponses`)

`["error", {"type": "<type>"}, "<callId>"]`. The types are JMAP's and the contract's:

| `type` | when |
|---|---|
| `unknownMethod` | the type does not exist, the verb is not one of the four, the name is not `type/verb`, or that store does not have that verb (a read-only one has neither `set` nor `changes`) |
| `invalidArguments` | the call is not `[string, object, string]` (it is answered with the `callId` if it can be read and, if not, with `""`), or an argument is wrong (`limit`...) |
| `forbidden` | the application vetoed the call (`guard`) |
| `stateMismatch`, `unsupportedFilter`, `unsupportedSort`, `anchorNotFound`, `cannotCalculateChanges`... | the store's own |

A failure **of one object** inside a `set` is not this: it goes in `notCreated`/`notUpdated`/`notDestroyed`.
`description` is not sent in an `error`: only `type`.

Examples:

```json
{"methodResponses": [
  ["error", {"type": "unsupportedFilter"}, "c1"],
  ["entries/get", {"state": "2e46d73b:0", "list": [], "notFound": []}, "c2"]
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
Which rules there are (do not touch oneself, fixed groups...) belongs to the application; Rosetta does not know about them.

## Limits, on purpose

- **No result references** (`#ids`, `resultOf`): an argument that starts with `#` is not interpreted. To chain, the client sends another request.
- **No `accountId`**: if it comes in the arguments it is ignored and does not reach the store. The response does not carry it.
- **No `createdIds`**, nor `sessionState`, nor a session object (`/.well-known/jmap`), nor upload, download, `Foo/copy`, `queryChanges`, push or events.
- The values that cross are JSON: nothing else.
- Passwords: **they do not pass through here**. Not in an object, not in a patch, not in a state; whoever has the passwords port changes them.

## Python client side (tests)

`WireStore(send, type, capability)` (`rosetta/wire.py`) is a store that talks over the wire: `get`, `query`, `set` and `changes` build a one-call request with
`callId` `"0"`, send it with `send(request) -> response` and return the result; an `error` is `StoreError(type)`. The 95 compliance cases go through it
(store, `handle`, `WireStore`, with JSON there and back). A JavaScript client does the same with `fetch`: the same
result, and a `throw` of an error with `type` for an `error`; a 400 is an error of the whole request (with its `type` from the body).

## Python server side

    from rosetta import wire
    try:
        body = wire.handle(wire.loads(raw_body), {"entries": entries, "memberships": memberships}, {"urn:example:rosetta"}, guard)
    except wire.RequestError as error:
        status, body = 400, wire.problem_details(error)

`handle` is a pure function over already-read JSON; `loads` raises the `notJSON`. An error that is not a `StoreError` (an application failure) comes out as it is from
`handle`: the HTTP layer turns it into a 500.
