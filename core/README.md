# core

What every Pimpinela package shares and none of them owns: the four verbs of a store (`get`, `query`, `set`, `changes`, shaped like JMAP, RFC 8620) over a list, the wire that carries them over HTTP, the errors and the limits,
and the reader of the compliance cases. It knows nothing about entries, memberships, events or calendars: the package that owns a type brings its conditions, its sorts and its rules, and core
brings the rest.

| folder | what it is | language |
|---|---|---|
| [`spec/`](spec/) | the generic part of the contract: [`WIRE.md`](spec/WIRE.md) (the envelope, the four verbs, the errors, `guard`, states, `changes`, sign-in, the limits) and [`compliance/README.md`](spec/compliance/README.md) (the format of `cases.json` and how it is read) | none |
| [`js/`](js/) | `pimpinela-core`: `ListStore`, `Filter`, `Patch`, `Journal`, `ChangeFeed`, `StoreError`, `StoreQuery`, `StoreWrite`, `ViewStore`, `Wire`, `WireStore`, `Sources` and `compliance/Compliance`. No dependencies. Imported as `pimpinela-core/<File>.js` | ES modules |
| [`python/`](python/) | `pimpinela_core`: errors, patch, filter, journal, paging, collation, `ListStore`, `WritableListStore`, `SqlStore` (SQLite), `wire` and `compliance`. Standard library only | Python >= 3.10 |

## What stays in each package

The conditions and sorts tables, the data model, the editors, the deletion policy and whatever else mentions an entry, a membership, an event or a site. `Sources` is here because
every package keeps what each provider said about its things; `DeletionPolicy`, `Deletion` and `References` are not (they work on memberships), and are still contacts'.

## Tests

    npm install --offline
    npm test --workspace core/js          # or `npm test` at the root, which runs core and then contacts
    cd python && python3 -m unittest

The tests of the stores and the wire run over their own small conditions, not over those of any package.
