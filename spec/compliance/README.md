# Contract compliance tests

`cases.json` is data, without code: questions to a store and what it must answer. Any plugin, in any language, fulfils the contract
(`ListStore.js`: `get`, `query`, `set`, `changes`, from JMAP, RFC 8620) if a reader of this file runs all the cases against it and they pass.
`Compliance.js` is the JavaScript reader; another language writes its own from what follows.

## The file

```
{ "looseRoles": [...], "datasets": { "entries": [...], "memberships": [...] },
  "cases": [ { "name", "conditions", "items", "steps": [...] } ] }
```

- `looseRoles`: the `roleName`s of memberships that only say what something takes part in, not where it is (`Membership.isLoose`). The store under test must
  treat them that way: the `memberDeep` and `memberOfDeep` conditions neither return them nor follow the chain through them.
- `name`: what the case tests. It appears in the report.
- `optional` (optional): the name of something a store may not be able to do, and that this case needs. Today only `clientId`: accepting the `id` that
  an object brings in `create`. The reader receives the list of optional things the store can do; without it, it runs every case. A case with `optional`
  that the store cannot do is skipped (and does not count as a failure).
- `conditions`: `entries` or `memberships`. It is the name of the table of filter conditions the store must know: those in `Conditions.js`
  (`ENTRY_CONDITIONS` or `MEMBERSHIP_CONDITIONS`). Each plugin implements them its own way.
- `items`: the objects the store starts with, in that order: either a list, or the name of a set in `datasets`. Each case starts with a fresh store.
- `steps`: run in order; if one fails, the case fails.

## A step

```
{ "verb": "query", "args": { ... }, "expect": { ... }, "capture": { ... } }
```

- `verb`: `get`, `query`, `set` or `changes`; `args`: its arguments, as they are (the JMAP object, with `null` where it says `null`).
- `expect` is one of these three:
  - `{ "response": X }`: the response is exactly X (objects with the same keys, lists with the same elements in the same order).
  - `{ "contains": X }`: like `response`, but in an object only the keys X names count; the rest is ignored. A `{}` means empty.
    Lists are always compared whole, and so are the objects inside a list.
  - `{ "error": "type" }`: the verb fails with that `type` (`stateMismatch`, `unsupportedFilter`, `anchorNotFound`...). Without `error`, failing is a failure.
- Errors of one object inside `set` are not this: they come back in the response (`notCreated`, `notUpdated`, `notDestroyed`) and are checked with `contains`.

## What the store makes up

States (`state`, `newState`...) and the ids of what is created without an id cannot be written in the file. There are three pieces:

1. **Capture**: `"capture": { "s0": "state" }` in a step stores, after checking it, whatever is at that path of the response under that name. The
   path is keys separated by dots (`created.a.id`, `ids.0`). If there is nothing there, the step fails.
2. **Use what was captured**: `{ "$ref": "s0" }`, anywhere a value goes (in `args` or in `expect`, not as a key), stands for what was captured.
3. **Different from what was captured**: `{ "$differs": "s0" }`, only in `expect`, matches any string that is not what was captured. This is how a case says a state has changed.

A name can only be used in the steps after it is captured, within the same case.

## What must be respected

- Without `sort`, ids come out in the order they are stored (that of `items`).
- In `changes`, ids come out in the order things happened; with `maxChanges` ids are counted, not events.
- What lacks the field being sorted on goes last, in both directions.
- A store MAY accept the `id` an object brings in `create` (the list store does); one whose engine assigns ids (Odoo, LDAP) may ignore or
  reject it. Whoever creates always uses the id returned in `created`: cases that are not about `clientId` capture it and do not rely on the one they sent.
- Sorting by a field the store cannot sort on is `unsupportedSort` (RFC 8620, 5.5): which ones it can is up to the store (`Conditions.js`, `ENTRY_SORTS` and
  `MEMBERSHIP_SORTS`).
- An id in both `update` and `destroy` of the same `set`: the change is not made and comes back in `notUpdated` with `willDestroy`; the deletion is made (RFC 8620, 5.3).
- `set` errors that carry a `description` (`invalidPatch`) are compared by `type` only.
- `userName` is compared whole, case-insensitive and trimmed; `active` is a boolean and an entry that does not say it counts as active (`active: true` finds it). Both belong to a user (`role: user`): so as not to mix them with whoever is not one, they are combined with that role.
