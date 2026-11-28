# Rosetta: the model

This document describes how Rosetta is built as of the current code: what it is, the data model, the store contract, the
editors that work without a UI, and who is responsible for what. It is written from the code in `js/contacts/`, `js/contacts-ui/` and
`python/pimpinela_contacts/` and from `core` (`core/js`, `core/python/pimpinela_core/`: the stores, the wire and the case reader), and cites the file for each claim. It is the single source for the model: [`ROSETTA.md`](ROSETTA.md) is the
design note that led to it (comparison with JMAP and JSContact, decisions), [`WIRE.md`](WIRE.md) says what is specific to contacts on the HTTP wire (the envelope is [`core`'s](../../core/spec/WIRE.md)) and
[`compliance/README.md`](compliance/README.md) what is specific to contacts in the compliance cases (the format and the reader are [`core`'s](../../core/spec/compliance/README.md)). Where they differ, the code wins.

If you prefer to see it work first, start with [`EXAMPLE.md`](EXAMPLE.md): one case followed step by step, with the real JSON, tested against the code.

The last section (9), **Not done**, lists open design points, not features.

## 1. What Rosetta is, and what it is not

Rosetta is three small things plus adapters:

1. **A contract**: the four JMAP verbs (`get`, `query`, `set`, `changes`, RFC 8620) with their arguments, answers and errors,
   applied to two collections (entries and memberships). Implemented by `ListStore.js` (JavaScript) and `list_store.py` (Python).
2. **An exchange model**: how those verbs travel over HTTP (`Wire.js`, `pimpinela_core/wire.py`, both in `core`, described in `core/spec/WIRE.md`) and how an entry
   becomes a JSContact card and back (`JSContact.js`).
3. **Compliance cases**: `spec/compliance/cases.json`, 95 cases as data (question, expected answer). Any store in any language
   complies with the contract if a reader of that file passes it all. The JavaScript reader is `core/js/compliance/Compliance.js` and the Python one `core/python/pimpinela_core/compliance.py`.

Around the contract there are adapters of three kinds: those that **store** (in-memory list, files, SQLite), those that
**translate** another system (LDAP today; CardDAV, Graph and Odoo are only designed), and those that **bring** data from
outside (a syncer that reads a provider and writes through the contract).

What it is for: a **local store for small applications** and a **bridge between systems**. The entries of several systems are
kept in one model, each remembering where it came from (`Sources`), so that a syncer can reconcile them without duplicating.

What it is not:

- **It does not serve outward.** There is no daemon and no public API. `Wire.handle` is a pure function over already-parsed JSON;
  the HTTP server, the route, the authentication and the capability name belong to the application (`core/spec/WIRE.md`, "What the
  application sets").
- **It does not own passwords.** A password is never in an entry, a patch, a log or a state. It crosses only through a password
  port (`passwords.check(user_id, password)`) towards whoever verifies it: the LDAP bind or the application's login. See
  `python/pimpinela_contacts/identify.py` and `python/pimpinela_contacts/ldap/passwords.py`.
- **It does not decide what a group may do.** Who is in which group is Rosetta's; what each group may do is the application's.
- **It is not a UI.** The editors have no screen.

```mermaid
flowchart TB
    subgraph App["The application (not Rosetta)"]
        ui["UI, login, capability name"]
        sync["When and where to sync, provider credentials"]
        http["HTTP server and route"]
        port["Port: Repository (getMaster, updateMaster)"]
    end
    subgraph Rosetta["Rosetta (this repository)"]
        editors["Editors: EntryEditor, MembershipEditor, MasterEditor"]
        policy["References, Deletion, DeletionPolicy"]
        plugins["Duplicates, Sources, JSContact"]
        contract["Contract and condition tables"]
        stores["Stores: ListStore, MasterStore, ViewStore, WireStore, SqlStore"]
        wire["Wire.handle"]
        ldap["Adapter that lives here: the LDAP view"]
    end
    subgraph Storage["Storage underneath (not Rosetta)"]
        disk[("IndexedDB via the app DataStore, files, SQLite, a remote server")]
    end
    subgraph External["External systems (not Rosetta)"]
        ext["LDAP directory, CardDAV, Graph, Odoo, providers"]
    end

    ui --> editors
    sync --> editors
    http --> wire
    editors --> policy
    editors --> plugins
    editors --> contract
    contract --- stores
    stores --> port
    port --> disk
    stores --> disk
    ldap --> ext
```

## 2. The data model

### 2.1 Entries: one collection, several roles

There is **one collection of entries**. An entry is always the same kind of object; what it is comes from its `roles` list, and
it may have several at once (a company that is also a site). `OrganizationsEntry.js` holds the definitions.

| class (plural) | role | notes |
|---|---|---|
| `persons` | `person` | |
| `organizations` | `organization` | |
| `teams` | `team` | a unit of an organization; may be unnamed and take its organization's name plus its own `familyName` |
| `sites` | `site` | needs `name` and `lat` (`EntryEditor.RULES`) |
| `users` | `user` | always also `person`; carries `userName` and `active` (SCIM names, RFC 7643) |

A user has no password or anything secret in the entry (see section 1), and without the `user` role the entry keeps neither
`userName` (required, unique among users ignoring case and spaces) nor `active` (active if not said).

`OrganizationsEntry.ROLES` maps class to role. A **class is a part of the collection**: the entries that have any of the roles
of that class (`OrganizationsEntry.filterOf(kind)` is an `OR` of `{role}` conditions). Writing a class goes through
`OrganizationsEntry.withKind`/`changeKind`: new entries receive the role, and an entry that leaves a class only loses that
role; it disappears when it has none left.

Applications add their own:

- `OrganizationsEntry.addKind(kind, role, {nameOf})` adds a class with its role (the library ships none beyond the table above).
- `OrganizationsEntry.addGroup(kind, roles)` adds a class that joins several roles; new entries take the first one. The library
  registers no group.
- `Membership.addLooseRole(role)` and `EntryEditor.addRole(role, {texts, apply})` plug in role-specific rules.
- `OrganizationsEntry.ROLE_FIELDS` lists fields that only exist with a role (`user`: `userName`, `active`); an entry that loses
  the role loses those fields.

An entry carries: `id`, `roles`, `name`, `familyName`, `telephone`, `email`, `url` (lists of `{value, type}`, the first is the
main one), `address` (schema.org parts), `lat`/`lon`, `color` (list of `#rrggbb`), `sources`, and `additionalProperty`.

`additionalProperty` is a list of `{value, type}` where `type` is the field name. A field name **with a dot** is an extension of
an application (`OrganizationsEntry.isExtension`): the forms do not show it, the editors keep it when the user edits the lists
(`applyLists`), and `EntryEditor.merge` keeps the survivor's value. Inside the library the only such field is
`contacts.pinned` (`OrganizationsEntry.PINNED`, the pin, see 5.1) and `jscontact.extra` (`JSContact.EXTRA`). The `calendar.*`
properties used by the calendar application are **not in this repository**: they are one more application extension of this
kind and Rosetta only guarantees that they are preserved.

`name`, `notes`, `image`, `taxID` and the lists are the common fields; `keywords` is an `additionalProperty` whose value is a comma
separated list (`OrganizationsEntry.keywordsOf`).

```mermaid
classDiagram
    class Entry {
        id
        roles
        name
        familyName
        telephone
        email
        url
        address
        lat
        lon
        color
        sources
        additionalProperty
    }
    class Person
    class Organization
    class Team
    class Site
    class User {
        userName
        active
    }
    class Membership {
        id
        member
        memberOf
        roleName
        position
        pref
    }
    class Source {
        provider
        ref
        name
        fetched
    }
    class AdditionalProperty {
        type
        value
    }

    Entry <|-- Person : role person
    Entry <|-- Organization : role organization
    Entry <|-- Team : role team
    Entry <|-- Site : role site
    Person <|-- User : role user
    Entry "1" *-- "0..*" Source : sources
    Entry "1" *-- "0..*" AdditionalProperty : extensions with a dot
    Membership "*" --> "1" Entry : member
    Membership "*" --> "1" Entry : memberOf
```

The subclasses in the diagram are not classes in the store: they are roles of the same stored object. An entry may be a Person
and a Site at once.

### 2.2 Membership

A `Membership` (`Membership.js`) says that an entry is in another one, with a role. It is a **separate collection**, not a field
of the entry. Field names follow schema.org (`member`, `memberOf`, `roleName`, `position`).

- It is stored once, from the member to its group; both directions are read from that one record. Anyone with two roles in the
  same place has two memberships.
- `roleName` is free text chosen by the application. Rosetta knows no domain vocabulary.
- Two orders, two fields. The groups of a member are ordered by `pref` (1 is the main one, as in vCard and JSContact:
  `Membership.inMember`, `groupByMember`). The members of a group are ordered by `position` (`inGroup`, `nextPosition`,
  `reordered`). Records without the field go after those that have it, in list order.
- **Loose roles** (`Membership.addLooseRole`) say what something takes part in, not where it is (a company in a consortium). A loose
  membership does not count for the member's main group, nor for the "only one place" rule, nor for `memberDeep`/`memberOfDeep`.
  The compliance file declares them in `looseRoles`.
- Groups are hierarchical. The contract asks the whole chain in one query: `memberDeep: id` (all memberships of `id` and of every
  group it is in, going up) and `memberOfDeep: id` (all that enter `id` and everything hanging below it). They are conditions over
  the whole list (`Filter.Whole`); the walk is `Membership.reach`; a cycle does not repeat and `MembershipEditor` refuses to close one.

### 2.3 Sources

`Sources.js`. What each provider said about an entry, with its id there: `sources: [{provider, ref, name, lat, lon, address,
photo, fetched}]`. `provider` is always present (`odoo`, `osm`, `ldap`, or `survey`, what a person typed by hand); `ref` is the id
in that provider and may be absent (`survey` has none).

- **Several sources per entry.** Two providers know the same thing: two sources. One provider may give two ids to the same thing
  (duplicates already merged): two sources with the same `provider`.
- What a source said is never edited. The entry carries what the person corrected on top (`name`...), and the original stays
  in `sources`, so correcting loses nothing.
- `Sources.refsOf` gives `{odoo: '373'}`; the condition `source` finds "the entry whose id in Odoo is 373", the query a syncer uses
  most and which JMAP does not have.
- `Sources.join` and `Sources.add` merge without repeating the same provider and ref.

The entry's own `id` plays the role of JSContact's `uid`; the id each system gives it is a source. Adapters are providers.

### 2.4 Relation to JSContact and vCard

JSContact (RFC 9553) is the **exchange format**, not the storage format. `JSContact.js` translates an entry to a card and back
without loss in either direction:

- Entry to card to entry gives the same entry. What the card cannot say (several roles, a group's `familyName`, `color`,
  `sources`, free data) travels with the owner's vendor prefix (`vendor`, a domain of the application: `example.com:sources`),
  which is how JSContact carries custom data; a reader that does not understand it must keep it.
- Card to entry to card gives the same card. What the entry cannot say (a job title, a second address, a creation date) stays in
  the entry as a free datum `jscontact.extra`.
- `kind` comes from the role: `person` and `user` are `individual`, `organization` is `org`, `team` is `group`, `site` is
  `location` (`KIND_OF_ROLE` in `Conditions.js`). JSContact allows one kind; the entry allows several roles.
- Memberships are not in the card: they are another type. Only the `members` of a group (which JSContact has) are given and read
  separately.
- vCard goes through JSContact (RFC 9555). A user is not exported to vCard; in JSContact `userName` and `active` travel with the
  vendor prefix, because the standard has no property for this system's own account (`onlineServices` is for those of other
  systems). The vCard and map plugins are not in this repository yet (section 9).

The vendor prefix is given to `JSContact` at construction and no default is set (see section 9).

## 3. The store contract

### 3.1 The four verbs

Every store answers `get`, `query`, `set` and `changes` with the arguments, answers and errors of RFC 8620. The reference
implementation is `ListStore.js`; this is what it does, which is the contract the compliance cases check.

| verb | arguments | answer |
|---|---|---|
| `get` | `ids`, `properties` (both optional: all, whole) | `state`, `list`, `notFound` |
| `query` | `filter`, `sort`, `position`, `anchor`, `anchorOffset`, `limit`, `calculateTotal` | `queryState`, `canCalculateChanges` (always `false`), `position`, `ids`, `total?` |
| `set` | `ifInState`, `create`, `update`, `destroy` | `oldState`, `newState`, `created`, `updated`, `destroyed`, `notCreated`, `notUpdated`, `notDestroyed` |
| `changes` | `sinceState`, `maxChanges` | `oldState`, `newState`, `hasMoreChanges`, `created`, `updated`, `destroyed` |

Rules worth knowing:

- `query` returns only ids; the objects come from `get`. `StoreQuery.list` does both (it uses only `query` and `get`, so it works
  with any adapter); `StoreQuery.all`, `ids` and `one` are the other helpers.
- What can be filtered (`conditions`) and sorted (`sorts`) is **data**, tables in `Conditions.js` (`ENTRY_CONDITIONS`,
  `MEMBERSHIP_CONDITIONS`, `ENTRY_SORTS`, `MEMBERSHIP_SORTS`). Conditions that exist in JMAP for Contacts have the same name (`uid`,
  `kind`, `text`, `name`, `email`, `phone`, `address`); Rosetta adds `role`, `source`, `userName`, `active`, `located`, `near`,
  `member`, `memberOf`, `memberDeep`, `memberOfDeep`. An unknown condition is `unsupportedFilter`; an unknown sort, `unsupportedSort`.
  Combine with `AND`, `OR`, `NOT`.
- `set` has **no multi-object transaction**, as in JMAP: each object enters or not by itself. A failed object comes back in
  `notCreated`, `notUpdated` or `notDestroyed` with a `type` (`invalidProperties`, `notFound`, `invalidPatch`, `willDestroy`...)
  and the others go on. `update` is a patch by field (`Patch.js`, keys are paths with `/`, `null` removes). An id both in `update`
  and `destroy`: the change is refused (`willDestroy`) and the delete happens.
- `create` may carry an `id`. A store *may* respect it (`ListStore` does); a store whose ids come from its engine (Odoo, LDAP)
  may ignore or refuse it. The caller always uses the id that comes back in `created`. Cases that need it are marked
  `optional: clientId`. This is a deliberate difference from RFC 8620.
- `changes` is limited: `queryChanges` is not implemented, and a `sinceState` the store has not seen answers
  `cannotCalculateChanges` (the client reads everything again, as JMAP says).

### 3.2 State

This changed recently: **the state is a fingerprint of what is stored**, not a counter of what an instance has seen happen.

- `Journal.fingerprint(list)` hashes the JSON of the whole list (53 bits, plus the length) into a short string. Two instances, or
  two tabs, that read the same list compute the same state, and any change changes it.
- The state belongs to the **whole list**, not to each object. `ifInState` fails (`stateMismatch`) if anything in the list changed.
- Every answer carries the state of the list that was **read to answer it** (`get` gives `state`, `query` gives `queryState`).
  `getState()` asks for it directly.
- `set` compares `ifInState` against the list as it really is **at write time**, inside the list's single `update` turn, not
  against what was read earlier.
- A list may offer a cheap `stamp` (a version stored with the data, a file date). While the stamp is unchanged, `ListStore` reuses
  the last read and its state instead of reading the whole list on each question. If someone writes between the stamp and the read,
  the list is newer than its stamp and the next call reads again: the error is always on the safe side.
- `changes` is answered by a `Journal`, which belongs to the **list**, not to who asks: several stores over the same list share one.
  It records which ids were created, updated or destroyed, and for each state it has seen (`observe`) where its log stood. If the
  state moved and nothing was recorded in between, someone wrote without telling (another tab, a store without a feed): nothing is
  known about the older states and `changes` says `cannotCalculateChanges`. A `Journal` created with `told: {feed, collection}`
  listens to a `ChangeFeed` and learns by itself what changes, whoever writes. It lives in memory.
- The Python side has not followed: `core/python/pimpinela_core/journal.py` still builds the state as `token:length-of-log` (a counter, `state(log)`),
  and the examples in `core/spec/WIRE.md` use that shape (`2e46d73b:0`). A state is an opaque string for the client, so the wire is
  unaffected, but the two stores do not give equal states for equal data. See section 9.

### 3.3 The write with `ifInState`

All the editors write through `StoreWrite.change(store, change)` (`StoreWrite.js`), the only place with the retry loop:

1. `get()` the list and its state.
2. Let `change` produce the list it wants.
3. `StoreWrite.diff` computes the difference: `create`, `update` (a patch by field, from `patchOf`) and `destroy`. The order of the
   list cannot be set by a `set`; new items go last.
4. `set` with `ifInState` equal to the state read in step 1.
5. If the answer is `stateMismatch`, read again and start over (`StoreWrite.TRIES`, 5). If an object did not enter
   (`notCreated`, `notUpdated`, `notDestroyed`), `StoreWrite.check` throws. If the list never stops changing, it throws.

```mermaid
sequenceDiagram
    box Rosetta
    participant Ed as Editor
    participant SW as StoreWrite
    participant St as Store
    end
    box The application and its storage
    participant Li as List
    end

    Ed->>SW: change(store, fn)
    SW->>St: get()
    St->>Li: read
    Li-->>St: list
    St-->>SW: state S1 and list
    SW->>SW: fn(copy of list), diff, patches
    SW->>St: set ifInState S1
    St->>Li: update, compare fingerprint at write time
    alt list is still S1
        Li-->>St: written
        St-->>SW: newState S2
        SW-->>Ed: done
    else another write happened, state is S1b
        St-->>SW: error stateMismatch
        SW->>St: get() again, up to 5 tries
        SW->>SW: fn on the new list
        SW->>St: set ifInState S1b
        St-->>SW: newState S3
        SW-->>Ed: done
    end
```

`MasterEditor.save` has its own loop with the same rule, for one entry (it patches only that id).

### 3.4 The port an application implements

`ListStore` does not know where the list lives. It is given a `List`, which is two or three functions:

```
read():   Promise<any[]>                     the whole list
update(change): Promise<void>                read and write in one turn; change gets the current list
                                             and returns the one that stays (nothing returned: nothing written)
stamp():  string | Promise<string>           optional, cheap, changes whenever the list changes
```

`update` is where atomicity of one collection lives: nobody writes between its read and its write. `ListStore.memory(items)`
is the reference list for tests.

For an application that already has a repository with whole-collection reads and writes, `MasterStore.of(repo, kind, options)`
wraps it with one line. The repository needs:

- `getMaster(kind)`: the whole collection;
- `updateMaster(kind, change)`: read, let `change` modify, write what it returns, with nobody writing in between;
- `masterStamp(kind)` (optional): the cheap stamp for that collection.

`MasterStore.conditionsOf(kind)` and `sortsOf(kind)` choose the tables for entries, a class of entries, or memberships. For another
kind the only condition is `uid`.

### 3.5 How the stores stack

```mermaid
flowchart TB
    subgraph app["The application (not Rosetta)"]
        repo["Repository: getMaster, updateMaster, masterStamp"]
        server["HTTP server and route"]
    end
    subgraph core["Rosetta, no UI"]
        master["MasterStore.of repo kind"]
        list["ListStore with a List: read, update, stamp"]
        journal["Journal: fingerprint, observe, changes"]
        view["ViewStore: a part of a store by filter"]
        wirestore["WireStore: the verbs over HTTP"]
        wire["Wire.handle: server side"]
        editors["Editors and StoreQuery helpers"]
    end

    master --> repo
    master --> list
    list --- journal
    list --> view
    list --> wire
    server --> wire
    wire -. JSON over HTTP .-> wirestore
    wirestore --> view
    list --> editors
    view --> editors
    wirestore --> editors
```

- **`ListStore`**: the four verbs over one list. Filters by looking at the list; an engine that can search (SQL, LDAP) answers
  in its own way.
- **`MasterStore.of`**: builds a `ListStore` from a repository with `getMaster`/`updateMaster`.
- **`ViewStore`** (`ViewStore.js`): a part of a store, defined by a filter, with the same verbs. It is how a class
  (`teams`, `sites`) is a part of the one entries collection. What does not belong to the part does not exist for the caller:
  `notFound` on get, update and destroy, and `invalidProperties` on create. It works over any adapter because it uses only
  the verbs. Its `get` takes the list, the state and the membership of the part from **one read** (an older version asked the ids
  first and the records after, and a write could slip in between); its `getState()` is the whole store's, so it also changes with
  what is not in the part; in `changes`, destroyed ids cannot be told apart, so all of them come out.
- **`WireStore`** (`WireStore.js`): a store at the other end of HTTP. Each verb builds a one-call request and sends it with
  `send`; `WireStore.http(url)` is a `send` over `fetch`. An `error` of the call is thrown as a `StoreError`.
- **`WireRepository`**: gives the editors `storeOf('entries' | 'memberships' | a class)` over the wire, with classes as
  `ViewStore`s.
- **`Wire.handle`** (`Wire.js`): the server side, a pure function over a dictionary of stores.

## 4. Editors without UI

The editors take a `MasterEditor.Stores` (`storeOf(kind)` and optionally a `changes` event target) or a `MasterEditor.Repo`
(also `getMaster`, `updateMaster`, `updateFile`, `read`, `names`, `remove`), never a file or a screen. They work over the JSON as
stored, not over a class, so they do not lose fields they do not know.

- **`MasterEditor`** is the base: validates and writes texts (`name`, `notes`), `sources` (whole list, or `refs`, or one `source`
  to add), the pin (`pinned`), creates an entry by hand (always with a `survey` source), merges two entries (`merge`), and deletes
  (`remove`, `plan`). It asks `Deletion` for the plan (section 5).
- **`EntryEditor`** edits any entry; the class chooses the view (`persons`, `teams`...). It adds the role rules (`RULES`), the lists
  (`applyLists`), `color`, `address`, the coordinates of a site, and the account fields of a `user`. Its `merge` makes the
  survivor take the roles of the one that leaves, joins sources, fills what is missing, and then collapses memberships: one per member, group and role, and
  none pointing at itself.
- **`MembershipEditor`** creates and reorders memberships. Options say which classes can be members, which can be groups and which
  members are "in one place only" (entering another group makes them leave the previous one, except loose memberships).
  `reorder(ids, among)` renumbers `position` or `pref`.
- **`Duplicates`** finds entries that are one (section 6).

The user editor is not a new editor: the application's users screen joins the `EntryEditor` of the class `users`, the groups of
`MembersView` and a line with the real groups (`memberDeep`). The password is not part of the model: the screen only offers to
change it if the application gives it a port `passwords.set(userId, password)`, and the password is an argument of that call,
without going through any editor or store.

All writes go through `StoreWrite.change`, so a concurrent writer causes a retry, not a lost update.

### The screens, and what is generated

The screens of these editors are in `js/contacts-ui/` (the master editor view, the members, the users, the details block, the sources
field). They draw and collect clicks; who validates and writes is the editor they are given. They import sibling folders with
relative paths, `../contacts/`, `../forms/`, `../history/` and `../text/`, and the page must load Web Awesome and the `wax-*` elements of `webawesome-extras`. The first is this repository's own.
The others, and `js/vendor/` (the tool that makes the copies), are **generated copies** of the modules of the same name in the sibling repositories
`webutils` (`text`, `forms`, `history`, `vendor`): `js/forms/`, `js/history/` and `js/text/` are there so the relative imports work the same in Rosetta and in every application,
where all the libraries sit side by side under `lib/`. Each has a `MANIFEST.json` (repository, commit, hash of each file) and
`js/tools/test/Manifest.test.js` fails if one is edited by hand; they are changed in their repository and regenerated with `js/tools/vendor.mjs`.
Likewise an application carries generated copies of `js/contacts/` and `js/contacts-ui/`.

## 5. Deleting and merging: the policy and `References`

Two things decide a delete and a merge, and they are kept apart:

- **`References.js`** is one table: one line per place where the id of another thing is stored. Merging (`rename`) and checking (`check`,
  `repair`) come from all of it, and if the data moves to a database each line is a foreign key. Each `References.Link` says `target`
  (the class it points to), where the id is (`collection` or `file`, and `path`, with `*` for each element of a list), and, for a link
  outside the memberships, what it does when its target is deleted: it **blocks** (the default) or **cleans** itself (`cleans: true | 'row' | 'file'`: the
  reference, the whole row, or the whole file goes). Other options: `rows` (only some rows of a list), `unique` (merging may join two rows
  into one), `summary` (what is counted), `loose` (if it points to nothing it may be removed). The library's table
  (`References.ORGANIZATIONS`) has the memberships: every class, as the `member` and as the `memberOf` of a row. An application adds its
  own lines (partners, files of matches), and these are the ones that block or clean at delete time.
- **The deletion policy** (`DeletionPolicy`, `Deletion.js`) says what happens to what is **inside** an entry that is deleted, through
  memberships, whatever the kinds. Rosetta has the mechanism and a default; each application passes its policy as data
  (`new References(links, { policy })`). The memberships are not in the blocking or cleaning of `References`: a membership whose end is deleted
  always goes, and what is on the other side of it is the policy's.

### 5.1 The policy

```js
{ default: { contents: 'detach', confirm: 'once', pinned: 'survives', pinnedSelf: 'allow' },
  except: [{ from: 'competitions', to: 'groups', contents: 'cascade' }],
  labels: { groups: { one: 'grupo', many: 'grupos' } } }
```

`default` holds for every relation (a container and what is inside it, by a membership). Each `except` overrides it for the relations that
match its `from` (the class of the entry that is deleted), `to` (the class of what is inside) and `role` (the `roleName` of the membership), all optional,
each a class or a list; the first that fits wins, and what it does not say comes from `default`. The options:

| option | values | meaning |
|---|---|---|
| `contents` | `block` | refuse deleting while there is anything inside |
| | `detach` | delete the entry and its relation rows; what was inside stays, even orphaned |
| | `cascade` | recursive: also take what was **only** inside it, and so on down. What is also inside something that stays (by another `cascade` or `ask` relation) is only let go. A cycle ends: it all goes or all stays |
| | `ask` | like `cascade`, but each entry that would go is left to the application to decide (`pending`) |
| `confirm` | `once`, `each` | one summary ("3 equipos, 12 relaciones") or one by one. Rosetta only says it in the plan; the UI asks |
| `pinned` | `survives` | a pinned entry is not taken along, only let go (the default) |
| | `blocks` | a pinned entry that would go prevents deleting what is above it |
| | `ask` | it is asked about even when the rest goes in bulk |
| | `ignored` | the pin does not count |
| `pinnedSelf` (only in `default`) | `protect`, `allow` | a pinned entry cannot be deleted directly (unpin first), or can |
| `keep` + `kept` | function, `survives` \| `blocks` \| `ask` | the application's own predicate (`entry => boolean`, in a calendar, "followed"), apart from the pin, with the same three behaviours |
| `within` | `detach`, `block` | what happens to an entry that is *inside* something when it is deleted itself: its row goes, or it cannot be deleted while it is placed |

The **pin** (`contacts.pinned`, `OrganizationsEntry.PINNED`) is manual only: a person sets and removes it (`pinned: true | false | null` in the
editors) and nothing sets it. What it protects is the policy's. An entry that is not reached by a `cascade` or `ask` is never touched by `pinned` or `keep`.

An entry that a cascade would take but cannot (it is pinned or kept with `survives`, has something inside that blocks, is placed with `within: 'block'`,
is named from outside the memberships by a link that blocks, or was declined) is not refused: it stays, and the plan says why (`detached[].why`).
Only what is deleted directly, or a pinned or kept entry with `blocks`, refuses the whole delete.

### 5.2 The plan and the delete, step by step

`MasterEditor.plan(id, decisions)` reads and decides everything; it changes nothing. It returns:

- `goes`: what goes, per entry `{kind, id, depth}`, the deepest first and the entry last;
- `detached`: what was inside and stays, with `from` and `why`;
- `blocked`: what prevents the delete and why (the application's own blockers first, without a reason, then `contents`, `within`, `pinned`, `kept`, `pinnedSelf`), each with a count and a label;
- `pending`: what waits for a decision (`ask`, a pin with `pinned: 'ask'`, a kept entry with `kept: 'ask'`). The application asks, then calls `plan` again with
  `decisions` (`{id: true | false}`): the deeper ones appear once the one above is decided. What is not decided stays;
- `files` (the files that go with it, `cleans: 'file'`), `relations` (the membership rows that go) and `confirm` (`once` or `each`).

`MasterEditor.remove(id, decisions)`:

1. If the entry does not exist, fail.
2. `plan`: if anything is `blocked` (the application's own blockers, `ownBlockers`, plus the policy's), fail with the count and the hint that it can be merged instead.
3. Remove the membership rows of everything that goes, in both directions, in one write.
4. For each item of `goes`, deepest first: `clean` (what `References` cleans outside the memberships: rows and files) and remove the entry from its class with `put`.

```mermaid
sequenceDiagram
    box Rosetta
    participant Ed as MasterEditor
    participant De as Deletion
    participant Re as References
    participant Ent as Entries store
    participant Mem as Memberships store
    end

    Ed->>Ent: one(id), does it exist
    Ed->>De: plan(kind, id, decisions)
    De->>Ent: read the entries
    De->>Mem: read the memberships
    De->>Re: count what names each candidate from outside, files that go
    De-->>Ed: goes, detached, blocked, pending, files
    Ed->>Re: ownBlockers(id)
    Re-->>Ed: none
    Ed->>De: removeRelations(plan)
    De->>Mem: change, drop every row of what goes
    Note over De,Mem: StoreWrite.change on memberships, own ifInState retry
    loop each item of goes, deepest first
        Ed->>Re: clean(kind, each)
        Ed->>Ent: put, remove it from its class
        Note over Ed,Ent: StoreWrite.change on entries, own ifInState retry
    end
    Ed-->>Ed: summary with the collections and files touched
```

Each `Mem` and `Ent` step is a separate, individually safe write. Between two steps the whole thing is **not** atomic:
see section 9. The decision logic is what is tested (`Deletion.test.js`): each `contents` value, each `pinned` value and `pinnedSelf`, `keep`, `except`,
a cycle, a cascade three levels deep and a person who is also in another team that stays.

`merge(keepId, dropId)` uses the table (`References.rename`): what pointed to the entry that leaves now points to the one
that stays; with `unique`, rows that become equal join into one.

`References.check` and `repair` find ids that point to something that does not exist (a class with no entries is not checked: it is
not known what is in it).

## 6. Duplicates

`Duplicates.js` is a plugin: it reads a list of entries (of one class) and the memberships, and **proposes**. It reads and writes
no store. Merging is the editor's `merge`; `Duplicates.mergeAll(editor, groups)` calls it for each group.

`Duplicates.find(entries, memberships)` returns `{auto, proposals}`:

- **`auto`, merged by itself, only two cases:**
  - `sameSource`: they share a source with the same `provider` and the same `ref` (sources without `ref`, like `survey`, do not count);
  - `identical`: the same fields (all but `id`) **and** the same memberships: the same groups with the same `roleName`, and the same
    members with theirs, compared as sets. The ids, `pref` and `position` do not count: they are order, not content.
- **`proposals`, only proposed, a person decides:** the same shown name (`sameName`, which includes the parent's name) or the same
  phone or email (`sameValue`). **The same name is never enough**: two units called "B" in different organizations are different
  things. What already merges by itself is not proposed again.
- Groups are transitive: if A and B share a source and B and C another, the three are one. Of each group, `keep` is the entry with
  most memberships pointing to it (its own and its members'), because it breaks most if it goes; on a tie, the first in the list.
- `Duplicates.rank(entry, others, {shown, similarity})` orders the other entries by similarity to one (most similar first), and
  **alphabetically by the shown name** on a tie. The default similarity is the share of words they have in common
  (`Filter.words`); an application can give a more tolerant function.
- `Duplicates.groupsOf(id, entries, memberships, nameOf)` lists the groups of an entry, with an optional function that names each
  group.

There is no Python version.

## 7. The wire, and the Python side

### 7.1 The wire

The four verbs travel as JMAP over HTTP, in JSON: one `POST` endpoint, a request `{using, methodCalls}` whose calls run in order
(`name` is `<kind>/<verb>`, for example `entries/query`), and an answer `{methodResponses}` with one entry per call. The address,
the authentication, the capability name and the kind names belong to the application. The full protocol (envelope, errors,
`guard`, limits) is [`core/spec/WIRE.md`](../../core/spec/WIRE.md). The servers are `Wire.js` and `pimpinela_core/wire.py`; the clients are `WireStore` in both, and the
95 compliance cases also pass through the wire.

### 7.2 Python

`python/pimpinela_contacts/`, standard library only (real LDAP needs `ldap3`, only for the real reader).

- **Stores**: `list_store.py` and `writable_list_store.py` (the same verbs as `ListStore`), `sql_store.py` over `sql_storage.py`
  (SQLite: a fixed schema with `things`, `journal`, `kinds`, `meta`; a `set` is one `BEGIN IMMEDIATE` transaction; the journal
  survives a restart and is never pruned). It is for small applications: it filters, sorts and pages in Python over the rows read,
  with the same condition tables, so nothing is declared twice. The connection belongs to the caller.
- **`identify(directory, user_name, password)`** (`identify.py`): finds the entry with role `user` and that `userName` (more than one
  fails), checks it is active, checks the password through the port `passwords.check`, and returns the groups going up with
  `memberDeep`. Failure gives a `reason` (`unknownUser`, `inactive`, `wrongPassword`); nothing is logged here. An empty name or
  password does not reach the directory. `user_named` and `groups_of` are public for administrators who must read without
  logging in.
- **LDAP** (`pimpinela_contacts/ldap/`): a read-only view of a directory as `entries` and `memberships`. Two small ports touch the directory: the
  reader (`search(base, filter, attributes)`) and the bind. How the directory is read is a table (`schema.py`). `LdapLookup`
  answers each question with one LDAP search instead of reading everything. `open_as(connect, dn_template, user_name, password)`
  connects as the user itself; an empty password never reaches `connect` (LDAP would take it as anonymous).
- **Wire**: the Python client (`WireStore`) and server (`wire.handle`) are described in [`core/spec/WIRE.md`](../../core/spec/WIRE.md), section "The client and the server, in each language".
- **Escaping**: every outside value that enters a filter goes through `escape.filter_value` (RFC 4515) and every name that enters a DN
  through `escape.dn_value` (RFC 4514), so a name like `x)(uid=*` is only a name.

## 8. Responsibilities

| | Rosetta | The store | The application |
|---|---|---|---|
| The contract | defines verbs, answers, errors, condition and sort tables | implements them | uses them |
| Recognition | `Sources`, the `source` condition, `Duplicates` (what is the same thing) | gives `source` fast if its engine can | chooses which providers exist |
| Merge rules | `merge`, `References.rename`, `unique`, the mechanism of delete (`Deletion`) and its default policy | writes the result | decides when and whom to merge (or accepts the proposals) |
| Sync logic | what a syncer reads and writes through the contract; keeps `sources` | persists what it is given | **when and where** to sync, credentials of providers |
| What goes together and what a delete takes | declares it: the `References` table, the deletion policy (`DeletionPolicy`), `Membership` rules, loose roles, classes (`addKind`, `addGroup`) | does not know | adds its own lines, kinds and roles |
| Persistence | none | yes: files, SQLite, remote | picks the engine |
| Caching | only the stamp-based reuse inside `ListStore` today (see section 9) | belongs here | |
| Notification across tabs or processes | `ChangeFeed` and `Journal` in memory | belongs here | |
| Atomic writes across collections | cannot (no such verb) | belongs here (see section 9) | |
| Consistent reads across collections | cannot | belongs here (see section 9) | |
| UI, forms, routes | none | none | all of it |
| Passwords | never; only the port | the LDAP bind, or the application's own check | owns login, sessions, what a group may do |

```mermaid
flowchart LR
    subgraph A["The application (not Rosetta)"]
        a1["When and where to sync"]
        a2["UI and forms"]
        a3["Providers and their credentials"]
        a4["Login, permissions, capability name"]
        a5["HTTP server and route"]
        a6["Port: Repository, List"]
    end
    subgraph R["Rosetta (this repository)"]
        r1["Contract and condition tables"]
        r2["Recognition: sources, duplicates"]
        r3["Merge and delete: References, Deletion, policy"]
        r4["Sync logic and translators: JSContact"]
        r5["Declaring what goes together"]
        r6["Wire.handle"]
    end
    subgraph S["The store layer (not Rosetta)"]
        s1["Persistence"]
        s2["Caching"]
        s3["Cross-tab notification"]
        s4["Atomic multi-collection writes"]
        s5["Consistent multi-collection reads"]
    end
    A --> R
    R --> a6
    a6 --> S
```

The line is: Rosetta says **what** goes together and **what must hold**; the store says **how** it is made to hold across
more than one thing; the application says **when** and **for whom**.

## 9. Not done: known gaps and open design points

This is the only list of open points in the repository: other documents link here. None of this exists yet; it is written down so
nobody assumes it does.

1. **Atomic writes across collections.** A delete or merge touches memberships and entries. Today `MasterEditor.remove` writes
   one collection at a time (section 5.2), each write safe by itself (`ifInState`, retry) but with no atomicity across them. If the
   process stops between two writes, a membership may be gone and its entry still there, or the other way round. `References.check` and `repair`
   find that afterwards, but nothing prevents it. A store that can do it (a SQL transaction, a combined write) should offer a
   write over several collections, and the editors should use it. JMAP has no such verb, so this is an extension to design. The
   Python side already has the transaction inside one collection (`BEGIN IMMEDIATE`).
2. **Consistent reads across collections.** `Deletion.plan` reads memberships and entries in separate calls, so a write
   between them can give a plan built on two different moments. The two ways considered: a single read transaction over the
   collections, or an optimistic re-read that compares the stamps (or states) of each collection before and after and repeats if any moved.
   Neither is built. The delete protects itself only by each write being safe by itself.
3. **The cache belongs in the store (a `DataStore`), not in Rosetta.** `ListStore` keeps the last read keyed by the list's `stamp`
   only as a stopgap. Keeping data in memory, deciding when it is stale and telling other tabs belong to the layer that holds the
   data. Rosetta should ask for a consistent view and not decide how it is cached.
4. **Batching JMAP calls in `WireStore`.** Each verb sends a one-call request. JMAP allows many calls in one request, and the
   server (`Wire.handle`) already runs them in order. `WireStore` does not group them, so a plan that needs three reads makes three
   round trips. Result references (`#ids`) stay out on purpose (`core/spec/WIRE.md`).
5. **The vendor domain of the capability is undecided.** The name of Rosetta's own capability in `using` is provisional
   (a vendor URN with no decided domain), and the application declares the one it accepts. The vendor prefix of `JSContact`
   (`example.com:sources`...) has no domain either: it is given at construction and none is set. It is needed the day a card leaves the
   house. There is no remote yet: the repository is local only, and its address, public name and maintainer are to be decided.
6. **Python state is a counter.** `core/python/pimpinela_core/journal.py` computes the state as `token:length-of-log`, while the JavaScript
   `ListStore` now computes a fingerprint of what is stored. The compliance cases do not depend on the state's shape, so both pass,
   but two stores over the same data do not give equal states, and the examples in `core/spec/WIRE.md` show the old shape.
7. **`queryChanges` and capabilities.** `canCalculateChanges` is always `false`; a `changes` from a state the store has not seen is
   `cannotCalculateChanges`. Limits and capabilities are not declared per account.
8. **Address books, now or later?** There are none and no per-book rights (JMAP Sharing, RFC 9670, hangs sharing on them), so
   who may see or change a contacts address book is not yet Rosetta's in code. An application that only reads does not need
   them; a server application will. Per card and per field would come later, and only if really needed.
9. **`Duplicates` has no Python version**, and its default similarity is only shared words, with no tolerance for typos.
10. **Not in this repository yet:** the vCard and map plugins (vCard import and export, OpenStreetMap places) and an example page
    that puts the pieces together.
11. **The CardDAV, Odoo and Microsoft 365 adapters are only designed.** Their engines have not been read against the four verbs; the
    documentation of each has to be read before writing its adapter (see `ROSETTA.md`, section 7). The directory (users, groups) is
    read through LDAP and `identify`; a write side for it is not built.
