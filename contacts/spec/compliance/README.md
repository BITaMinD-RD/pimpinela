# Contract compliance cases (contacts)

`cases.json` is data, without code: questions to a store and what it must answer. Any plugin, in any language, fulfils the contacts contract if a reader of this file runs all the cases against it and they pass.
The **format and the reader are [`core`'s](../../../core/spec/compliance/README.md)**: the file, the steps, `expect` (`response`, `contains`, `error`), `capture`, `$ref` and `$differs`, the `optional` cases
(`clientId`) and the rules on ordering, `clientId`, `willDestroy` and errors of one object are read there, and nothing there is changed here. This page only says what is specific to contacts.

## The file

```
{ "looseRoles": [...], "datasets": { "entries": [...], "memberships": [...] },
  "cases": [ { "name", "conditions", "items", "steps": [...] } ] }
```

- `looseRoles`: the `roleName`s of memberships that only say what something takes part in, not where it is (`Membership.isLoose`). The store under test must
  treat them that way: the `memberDeep` and `memberOfDeep` conditions neither return them nor follow the chain through them.
- `conditions`: `entries` or `memberships`. It is the name of the table of filter conditions the store must know: those in `Conditions.js`
  (`ENTRY_CONDITIONS` or `MEMBERSHIP_CONDITIONS`; in Python `conditions.py`). Each plugin implements them its own way.

## What must be respected

- Sorting by a field the store cannot sort on is `unsupportedSort` (RFC 8620, 5.5): which ones it can is up to the store (`Conditions.js`, `ENTRY_SORTS` and `MEMBERSHIP_SORTS`).
- `userName` is compared whole, case-insensitive and trimmed; `active` is a boolean and an entry that does not say it counts as active (`active: true` finds it). Both belong to a user (`role: user`): so as not to mix them with whoever is not one, they are combined with that role.
