# pimpinela-contacts (Python)

Python implementation of Rosetta, a contract for contacts, organizations and directories: the conditions of entries and memberships over the list and SQLite stores and the wire
protocol of [`core`](../../core/python/) (`pimpinela_core`: `ListStore`, `WritableListStore`, `SqlStore`, `handle`, `WireStore`, the case reader), sign-in without a password of its own (`identify`) and an LDAP adapter. Standard library only (a real LDAP
directory needs `ldap3`, and only for the real reader: `pip install pimpinela-contacts[ldap]`). It needs `pimpinela-core` (`core/python`): install that first. Test with `python3 -m unittest`
from this folder; the tests find `pimpinela_core` without installing it, because `tests/__init__.py` (the only place) adds `../../core/python` to `sys.path`.
The model and the contract live in the [`spec/`](../spec/) folder of the repository (`spec/MODEL.md`); the general overview and the other
modules are in the [root README](../README.md).

## Rules

- No data, credentials or code from any company. Test data is made up.
- Passwords do not belong to Rosetta: they are not stored in the entry and do not pass through
  logs or states. They only cross the password port, on their way to whoever checks or changes them.
- No providers that require a key.

## LDAP adapter (`pimpinela_contacts/ldap/`)

An LDAP directory seen through the contract, read-only: two stores,
`entries` and `memberships`, which answer `get` and `query` with the same
conditions and ordering as always (`memberDeep`, `userName`, `active`...), and a
password port. Two small ports touch the directory:

- The reader: `search(base, filter, attributes)` returns a list of
  `{"dn", "attributes"}`. The tests use a fake one over an invented tree
  (`dc=example,dc=test`).
- The bind: `bind(dn, password) -> bool`, supplied by the caller. The port
  `PasswordCheck.check(user_id, password)` uses it with the user's DN; with an
  empty password it returns false without calling bind (LDAP would accept it
  as an anonymous bind). The password is neither stored nor logged.

How the directory is read is a table (`schema.py`): bases, filters, roles and
which attribute is each field (`uid`/`sAMAccountName` to `userName`, `cn` to `name`,
`mail` to `email`...). A group is an entry with the role `organization` and its
`member` values are memberships `{id, member, memberOf}`; a group inside another gives the
hierarchy. The id is `entryUUID` or `objectGUID` and, without them, the DN. `active` only
appears, as `false`, if the account is disabled (`userAccountControl`, bit 2).

It reads when built and on every `refresh()`; in between it asks nothing.

### Without reading it all: `LdapLookup`

An application that only identifies users does not need the whole snapshot. `pimpinela_contacts/ldap/lookup.py`
(`LdapLookup(reader, schema=None)`) provides `entries` and `memberships` with the shape of
`ListStore` (`get` and `query`, the same answers and the same `StoreError`s), but
each question is an LDAP search through the same reader:

- `entries.query({"filter": {"userName": x}})`: one search in the people block, with
  an OR of the attributes that give `userName`; the result is compared again with
  `account_key`, so it does not depend on how the server compares. `entries.get` by ids
  (the directory's or the DN).
- `memberships.query({"filter": {"member": id}})`: the groups that list that DN;
  `memberDeep` climbs through the groups of groups, without repeats (a cycle ends) and with a
  limit on levels declared once (`MAX_DEPTH`). `memberships.get` returns what a recent
  `query` answered: a membership id does not say which DN it came from.
- Anything else (another filter, `AND`/`OR`/`NOT`, `sort`) is `unsupportedFilter` or
  `unsupportedSort`: what can be asked is a table (`ENTRY_FILTERS`,
  `MEMBERSHIP_FILTERS`). `position`, `limit` and `calculateTotal` are the usual ones
  (`pimpinela_core/paging.py`, shared with `ListStore`).

Every outside value that enters a filter goes through `escape.filter_value` (RFC 4515), and the
name that enters a DN goes through `escape.dn_value` (RFC 4514): a name like `x)(uid=*` is
just a name. The searches are built by `finder.py`; translating a record is the same as
in the snapshot (`translate.py`).

### Signing in: `identify` and `open_as`

`pimpinela_contacts/identify.py` is independent of LDAP. `identify(directory, user_name, password)`
works on anything with `entries`, `memberships` and `passwords.check(user_id, password)`:
it looks for the entry with role `user` and that `userName` (if there is more than one, it fails), checks that it is
active, verifies the password and gets its groups by climbing the hierarchy
(`memberDeep`). It returns an `Identity` (`user`, `groups`, `reason`, `ok`); if sign-in fails,
`reason` is `UNKNOWN_USER`, `INACTIVE` or `WRONG_PASSWORD`, so the caller can record it:
nothing is logged here. An empty password or name never reaches the directory. The two halves that need no password are public: `user_named(entries, user_name)` (the `user` entry with that name, or `None`) and `groups_of(memberships, user_id)` (the groups, climbing the hierarchy), for whoever administers users and needs to read their role without signing in. What
each group may do is not decided here; it is up to each application.

Without a service account, `open_as(connect, dn_template, user_name, password, schema=None)`
(`pimpinela_contacts/ldap/open_as.py`) builds the DN from the template
(`uid={username},ou=people,dc=example,dc=test`, with the name escaped), and with
`connect(dn, password) -> reader or None` (supplied by the caller; `None` means the bind was rejected) it
connects as the user themselves. An empty password never reaches `connect`. If it succeeds,
it returns a directory for `identify` with an `LdapLookup` over that connection and a
`passwords.check` that is true only for the id that resolves to the DN that was just
verified (it keeps that DN, never the password); otherwise it returns `None`.

`pimpinela_contacts/ldap/ldap3_io.py` is the real reader, bind and `connect` (`make_connect`) on top of `ldap3`
(imported on use, not needed for the rest). **It is not tested here**: there is
no `ldap3` and no server (neither `make_connect` nor `close`); it is minimal on purpose and must be
tested against a real directory. The rest of the adapter is tested with a fake reader that
really understands the filters (`tests/fake_ldap.py`).

## Status

`get`, `query`, `set` and `changes` in Python (standard library only) over an in-memory list
(or a database), with the conditions and sortable fields of entries and memberships as
data (`pimpinela_contacts/conditions.py`):

- `ListStore` (`pimpinela_core/list_store.py`) reads: `get` and `query`. It is the one the LDAP adapter uses,
  which is read-only and has neither `set` nor `changes`.
- `WritableListStore` (`pimpinela_core/writable_list_store.py`) builds on it and writes: `set` (create,
  change field by field with `pimpinela_core/patch.py` where `null` removes, destroy; `ifInState`; one error
  per object in `notCreated`, `notUpdated`, `notDestroyed`) and `changes` (`sinceState`,
  `maxChanges`). What changes is tracked by `pimpinela_core/journal.py`, which also provides the state.
  Like the JavaScript one, it does not remember changes from before it was created: a `sinceState` from a
  previous run is `cannotCalculateChanges`. It copies on the way in and on the way out; it does not touch what it is given.

The case reader (`pimpinela_core/compliance.py`, which looks for the cases in the path it is given, here `spec/compliance/cases.json`, or in `ROSETTA_CASES`) works out from each case's own steps the verbs
it uses, and cases that need a verb the store does not have are reported as skipped and counted, not
as passed.

`WritableListStore` passes all 95 cases (with the optional `clientId`). A read-only store passes
the 53 read cases and skips 42; one that ignores client ids passes 89 and skips 6.

Both write over a storage port (`pimpinela_core/storage.py`: reading things, and writing
together what a `set` leaves and its journal entry, inside a transaction): memory (`MemoryStorage`) or
SQLite. The logic of `set`, the patch, the filter, the ordering and the pages exists only once.

### On a database: `SqlStore`

`SqlStore(connection, name, conditions, sorts)` (`pimpinela_core/sql_store.py`) is a `WritableListStore` that
stores in SQLite (standard library) and survives a restart: the things, the change journal and the
state go to the database, so `changes` and `ifInState` remain valid after reopening the file and between
two stores over the same one. It is meant for small applications.

- The `sqlite3` connection belongs to the caller: they open it, close it and choose the file. `name` is the type it
  stores (`entries`, `memberships` or another: only letters, digits and `_`); several share a file and each one
  has its own rows and state. Every value goes as a parameter.
- A fixed schema, not one per field (`pimpinela_core/sql_storage.py`): `things` (type, id and the thing's JSON),
  `journal` (the journal), `kinds` (the `token` of each type) and `meta` (the schema version).
- A `set` is a transaction (`BEGIN IMMEDIATE`): the `ifInState`, the writes and the journal entry go in
  together or nothing does. What is read is read from the database, not from memory.
- Filtering, sorting and paging are done in Python over the rows read, with the usual conditions table:
  it is not meant for millions of rows. SQLite allows one writer at a time, and the journal only grows.
- No passwords anywhere: there is no column or table for them.

`SqlStore` also passes all 95 cases. Still missing: `queryChanges` (`canCalculateChanges` is always `false`), pruning
the journal, and pushing the filter down to SQL.

## Install

It is a Python package with no dependencies (`pyproject.toml`). From another application, without downloading anything
from the network, with the repository alongside: `pip install /path/to/pimpinela/core/python /path/to/pimpinela/contacts/python` (or `-e` so it follows
changes in the folder; without network access, add `--no-build-isolation`).

## Tests

    python3 -m unittest      (from this folder, python/)

This includes the LDAP adapter tests (`tests/test_ldap.py`), with no network or server.

The cases are looked up in `spec/compliance/cases.json`, or wherever the
environment variable `ROSETTA_CASES` points. If the file is not there, the tests fail
saying so.
