# contacts

Who and where, with no DOM and no network, and with no football in it: an organization, the teams that belong to it and the sites where
it works. A company with its departments and branches fits, and so does an association with its working groups and premises.
Every entity has its own id, is referenced by it, and carries in `sources` what each provider said about it.

It imports nothing from outside the repository, and from it only `pimpinela-core` (`core/js`, imported as `pimpinela-core/<File>.js`): the part that is not about entries and that the other packages use too.

| class | what it is | for example |
|---|---|---|
| `Sources` (in `core`) | what each provider (`odoo`, `osm`...) or `survey` said about something: its id and what it tells. Functions over anything with `sources` | |
| `OrganizationsEntry` | any entry, always the same object: a person, an organization, a team, a site or several at once, as its `roles` say. With `lat` and `lon` it works with anything that measures distances. Its colors (`color`, as in schema.org) are a list of `#rrggbb`, the main one first (`colorOf`, `setColor`) | a club, a driver, a pitch, a department |
| `Membership` | that something belongs to something else, with a role: a person in a team, a team in its organization. Fields as in schema.org; the role is free text. Stored once, from the member to its group; both directions are read from there | a coach, a manager |

A member in several groups has a main one: the first of its memberships in the list (`groupByMember`). The members of a group are ordered by
`position`, 1 being the main one (`inGroup`, `membersOf`); a new one goes last and `reordered` moves them. What an entry does not say it takes
from above, going up `memberOf` through the main group (`valueUp`, `pathUp`): Pepito, in Sales inside Tomasa, shows the color of Sales and the
phone of Tomasa, and nothing is copied.

To write them there is one editor with no DOM, `EntryEditor` over `MasterEditor`: it validates what comes in (lists, address, color) and works on the raw json, so no field is lost; an empty value removes the entry's own one, so it inherits again. `MembershipEditor` writes memberships, gives each new one its `position` and reorders them (`reorder`). Who points to what is in `References`, a table: merge and check come from it, and what outside the memberships blocks or cleans a delete. What happens to what is inside a deleted entry is a policy each application passes as data (`DeletionPolicy`, applied by `Deletion`): block, detach, cascade or ask, with the pin and the application's own keep.

## Finding duplicates (plugin)

`Duplicates` only reads a list of entries and their memberships and says which are one; merging is done by the editor that already exists (`EntryEditor.merge`).

```js
const { auto, proposals } = Duplicates.find(entries, memberships);   // groups: { reason, reasons, ids, keep, via }
await Duplicates.mergeAll(editor, auto);                              // what is merged by itself; or the proposals a person accepted
Duplicates.rank(entry, others, { similarity });                       // the others, most alike first, then alphabetical
Duplicates.groupsOf(id, entries, memberships);                        // the names of its groups, to tell homonyms apart
```

- **Merged by itself, only two cases.** `sameSource`: they share a source with the same `provider` and `ref` (names do not matter; `survey` has no `ref` and does not count). `identical`: the same fields (all but `id`) **and** the same memberships, compared as sets of (group, `roleName`) and (member, `roleName`): their ids, `pref` and `position` are order, not content, and do not count.
- **Only proposed.** `sameName` (the name as seen, its parent included, ignoring case and accents) and `sameValue` (same mail, or same phone with at least six digits). A name alone never means a duplicate: two teams with the same name in different clubs are two things.
- **Groups are transitive** (A~B by a source and B~C by another is one). `keep` is the entry with most memberships pointing at it (its own and its members'), the one that breaks most if it goes; on a tie, the first of the list, the oldest (entries carry no date and stores append).
- **Similarity.** `rank` uses only the library's own normalisation (`Filter.words`); an application with a more tolerant matcher passes its `similarity(a, b)` (higher is more alike).
- `EntryEditor.merge` leaves no repeated membership (same member, group and role) and none pointing at itself.
- Python: not ported yet; it is a plugin, the contract does not change.

## Asking, whatever is underneath

What follows about the stores (`ListStore`, `WireStore` and `Wire`, `Filter`, `Patch`, `Journal`, `ChangeFeed`, `StoreQuery`, `StoreWrite`, `ViewStore`, `StoreError`) is in `core/js`, shared with the other packages, and is imported as `pimpinela-core/ListStore.js` and so on; what stays here is the table of conditions and sorts of entries and memberships (`Conditions.js`) and `MasterStore`. The case reader `Compliance` is core's too (`pimpinela-core/compliance/Compliance.js`); the cases are `spec/compliance/cases.json`.

`ListStore` is one type of things (the entries, the memberships) that is asked with the four verbs of JMAP (RFC 8620), with their arguments, answers and errors,
so that whoever uses it does not know what is underneath and another adapter (SQL, CardDAV, LDAP, Odoo) gives the same with its own engine. Why JMAP, and what
fits and what does not, is in `spec/ROSETTA.md` of this repository.

```js
const entries = new ListStore({ list: ListStore.memory(items), conditions: ENTRY_CONDITIONS });   // or a list over a file: { read, update }
await entries.get({ ids: ['ana'], properties: ['name'] });                // { state, list, notFound }
await entries.query({ filter: { role: 'site', near: { lat, lon, meters: 500 } }, sort: [{ property: 'name' }], limit: 20 });   // { ids, position, total? }
await entries.set({ ifInState, create: { a: { name: 'Luis' } }, update: { ana: { 'address/postalCode': '08202' } }, destroy: ['x'] });
await entries.changes({ sinceState });                                    // { created, updated, destroyed, newState, hasMoreChanges }
```

- **This adapter** is for what is read and written whole, a list: a file, or memory. It searches by looking at the list.
- **`WireStore`** is a store on the other side of the network: each verb is a one-call request of the Rosetta wire (`spec/WIRE.md`), sent with `WireStore.http(url)` (or any `send`), and an `error` is thrown as a `StoreError`. `WireRepository` gives the editors their `storeOf` over two of them (`entries`, `memberships`), with each class as a part of the entries (`ViewStore`). `Wire` is the server side of that wire in JavaScript, in process; with it the compliance cases run through the wire.
- **Filters** (`Filter`) are a condition, or several joined with `AND`, `OR`, `NOT`. What can be asked is a table by name (`Conditions.js`): the ones JMAP for
  Contacts has are called the same and mean the same (`uid`, `kind`, `text`, `name`, `email`, `phone`, `address`); `role`, `source` (the id in another system),
  `located` and `near` are from here. `OrganizationsEntry.filterOf('sites')` is the filter of a class. A condition that is not in the table is not ignored: `unsupportedFilter`.
- **Changes** go field by field (`Patch`, the PatchObject of JMAP): two that change different fields of one entry do not step on each other.
- **No transaction of several objects**: in a `set` each one goes in or not on its own (`notCreated`, `notUpdated`, `notDestroyed` say why).
- **The state** is of the whole list and comes from what is stored (a fingerprint of it, `getState()`), so any instance or tab that reads the same list sees the same
  one, every answer carries the state of the list it was made from, and `ifInState` is checked against the list that is there when writing. A list can give a cheap
  `stamp` so that the store keeps the list it read while the stamp does not change, instead of reading it all on each question.
- **`changes`** is kept by the `Journal`: what was created, changed and removed, in order. Several stores over the same list share one. It answers since a state it has
  seen; to any other (another tab, another run), `cannotCalculateChanges`, and whoever asks reads it all again. Given a `ChangeFeed` (`told`), the journal counts what
  others write on the same list too; without it, a write nobody told it about makes the states before it unanswerable.
- **`StoreQuery`** is what is asked most, made with those verbs: `list(store, query, properties)` searches and brings what it finds, and `one(store, id, filter)`
  brings one. It is not part of the contract: it works with any adapter.
- **What fails** in a whole call is a `StoreError` with the `type` of JMAP (`stateMismatch`, `unsupportedFilter`, `anchorNotFound`...).
- **`ViewStore`** is a part of a store as if it were a whole one: what meets a filter (the sites among the entries), with the same verbs. Whoever asks for the
  sites does not see the rest and cannot touch it.
- **`MasterStore.of(repo, kind)`** is the store of a master of a repository that reads and writes them whole (`getMaster`, `updateMaster`): what its `storeOf`
  gives when it has nothing better, so any repository of the editors, a test one too, can be asked with one line.
- **The editors' repository** (`MasterEditor.Repo`) has `storeOf(kind)`: the editors ask through it where they looked for one thing
  (whether an id exists, the members of a group); what works on a whole master (merging, repairing references, lists for the screen) still reads it whole.
- Not yet: `queryChanges` and permissions.

## With the outside: JSContact

`JSContact` turns an entry into a card of JSContact (RFC 9553) and back: the format to talk to the outside (a JMAP server and, through RFC 9555, a vCard), not
the way entries are stored. `new JSContact({ vendor })` takes a domain of whoever uses it, to name what is not in the standard.

```js
const codec = new JSContact({ vendor: 'example.com' });
codec.card(entry, { members });      // { '@type': 'Card', uid, kind, name, phones, emails, links, addresses, keywords, 'example.com:sources': [...] }
codec.entry(card);                   // the entry; JSContact.membersOf(card) gives the members of a group
```

- **In its place**: the id is the `uid`; the roles give the `kind` (a person is `individual`, a company `org`, a team `group`, a site `location`); name and family name
  of a person are its `given` and `surname`, and of anything else its `full` name; `telephone`, `email` and `url` are `phones`, `emails` and `links`, the first one
  preferred, with the type `work` or `home` as a context and any other as its label; the address and `lat`/`lon` are one address with its coordinates; the
  keywords, `keywords`.
- **With the prefix**: what the standard does not have, namely several roles or none, the family name of what is not a person, the colors, the sources, the free
  data and any other field of the entry.
- **Nothing is lost either way.** Entry to card and back gives the same entry. Card to entry and back gives the same card: what the entry cannot say (a title, a
  second address, when it was created) stays in it as it came, in a free field (`jscontact.extra`), and goes back to its place. If something the entry does
  understand is changed here (a phone), that property is what the entry says now, and the rest still goes back.
- Memberships are not in the card: they are another type. Only the members of a group, which JSContact does carry, are given and read apart.
- Keywords come back as one row (`Cliente, Vip`) after the other free data.

Tests: `npm test` in this folder for these; `Sources` has its own test too.
