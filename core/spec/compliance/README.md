# Contract compliance cases: the format and the reader

This is `core`'s: the format of a `cases.json` and how it is read, the same for every package (contacts, events). Each package has its own `cases.json` and says in its own
`compliance/README.md` only what is different: its datasets, the names of its conditions and the rules of its data.

`cases.json` is data, without code: questions to a store and what it must answer. Any plugin, in any language, fulfils a package's contract
(`get`, `query`, `set`, `changes`, from JMAP, RFC 8620) if a reader of that file runs all the cases against it and they pass.
`Compliance.js` (`core/js/compliance/`) is the JavaScript reader and `compliance.py` (`core/python/pimpinela_core/`) the Python one; another language writes its own from what follows.

## The file

```
{ "datasets": { "<name>": [...], ... },
  "cases": [ { "name", "conditions", "optional?", "items", "steps": [...] } ] }
```

A package may add other keys at the top (contacts has `looseRoles`); a reader gives the whole file to whoever runs it and only looks at `datasets` and `cases`.

- `name`: what the case tests. It appears in the report.
- `optional` (optional): the name of something a store may not be able to do, and that this case needs. The reader receives the list of optional things the store can do; without it, it
  runs every case. A case with `optional` that the store cannot do is skipped (and does not count as a failure). `clientId` is core's: accepting the `id` that
  an object brings in `create`. A package may add others (events: `recurrence`).
- `conditions`: the name of the table of filter conditions and sorts the store under test must know. Which names there are, and what each condition means, is the package's (contacts: `entries` or `memberships`;
  events: `events` or `calendars`). The reader does not interpret it: it passes it to whoever makes the store.
- `items`: the objects the store starts with, in that order: either a list, or the name of a set in `datasets`. Each case starts with a fresh store. One collection per case.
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
- Sorting by a field the store cannot sort on is `unsupportedSort` (RFC 8620, 5.5): which ones it can is up to the store (the package's table of sorts).
- An id in both `update` and `destroy` of the same `set`: the change is not made and comes back in `notUpdated` with `willDestroy`; the deletion is made (RFC 8620, 5.3).
- `set` errors that carry a `description` (`invalidPatch`) are compared by `type` only.

## The readers

- JavaScript: `Compliance.run(data, makeStore, features)` runs every case that applies and returns each one with its failure, if it had one; `Compliance.runCase(case, makeStore, datasets)` runs one and throws
  with the step that fails and why. `makeStore({ items, conditions })` gives a new store. It knows nothing about `node:test` or files, so that it works in a browser: whoever calls it gives it the cases already read.
- Python: `compliance.run(data, make_store, features, verbs)` and `compliance.run_case(case, make_store, datasets)`. It also works out from each case's own steps the verbs it uses, and a case that needs
  a verb the store does not have (a read-only store has no `set` or `changes`) comes out as `skipped`, with why, and is counted, not passed in silence.
  The file is looked up with `compliance.load()`: the path it is given (each package passes its own `spec/compliance/cases.json`), or the one in the environment variable `ROSETTA_CASES`, which wins. If the file is not there, it fails saying so.
