# Rosetta wire protocol: only what is specific to contacts

The envelope is [`core`'s](../../core/spec/WIRE.md) and is not repeated here: the single `POST`, `{using, methodCalls}` and `{methodResponses}`, the `callId`, the four verbs `get`, `query`, `set`
and `changes` with their examples, the errors of a call and of the request (`unknownMethod`, `invalidArguments`, `forbidden`, `stateMismatch`, `unsupportedFilter`, `unsupportedSort`,
`anchorNotFound`, `cannotCalculateChanges`, the 400 problem details), `guard`, states as opaque strings, sign-in and the limits on purpose (no result references, no `accountId`, no `createdIds`,
no `queryChanges`). What each verb and each field means for entries and memberships (conditions, order, the errors of each verb) is the contract of [`MODEL.md`](MODEL.md), section 3; its comparison with JMAP
is in [`ROSETTA.md`](ROSETTA.md); the data model behind the entries and memberships that travel here is described in [`MODEL.md`](MODEL.md).

The state strings in the examples of [`EXAMPLE.md`](EXAMPLE.md) and of the model (like `"2e46d73b:0"`) are the old style: a state is an opaque string and a client never parses it.

## What the application sets (as the envelope says)

- **The address** (for example `POST /admin/directory`) and how the caller is authenticated.
- **The capability name** (`using`): the application declares it and accepts it; contacts does not fix it. In the examples, `urn:example:rosetta`.
- **The types**: by default `entries` and `memberships`, the names under which each store goes; an application may serve them under others, and each kind of entry (`users`, `persons`, `teams`...) may be
  served as a part of the entries (`ViewStore`, `WireRepository`).
- **The rules** of who may touch what (`guard`): do not touch oneself, fixed groups... belong to the application; contacts does not know about them.

A call is named `entries/query`, `memberships/set`...:

```json
{
  "using": ["urn:example:rosetta"],
  "methodCalls": [
    ["entries/query", {"filter": {"userName": "ana"}}, "c1"],
    ["entries/get", {"ids": ["u1"], "properties": ["userName"]}, "c2"]
  ]
}
```
```json
["entries/set", {
  "ifInState": "2e46d73b:0",
  "create": {"k1": {"roles": ["user"], "userName": "bo"}},
  "update": {"u1": {"name/full": "Ana B", "email": null}},
  "destroy": ["u9"]
}, "c1"]
```

## Passwords

**They do not pass through the wire.** Not in an entry, not in a patch, not in a state: whoever has the passwords port changes them (`PasswordChange`, `identify`; the LDAP adapter).

## The compliance cases through the wire

The 95 compliance cases go through it (store, `handle`, `WireStore`, with JSON there and back): `js/contacts/test/Wire.test.js` and `python/tests/test_compliance.py`. The server in JavaScript
is `Wire` and in Python `pimpinela_core.wire.handle`; the clients are `WireStore` in both (all of them `core`'s: see "The client and the server, in each language" in the envelope).
