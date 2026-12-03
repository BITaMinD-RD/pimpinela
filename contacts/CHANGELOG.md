# Changelog

## 0.2.0

- **The licence is LGPL-3.0-or-later** (`LICENSE`), with the GPL it builds on in `COPYING`: any application may use these packages, closed ones too, and
  what is changed in Pimpinela itself stays free. 0.1.x was GPL-3.0-or-later. Every package of the repository, npm and PyPI, goes to 0.2.0 together. No code changed.

## 0.1.1

npm only: the Python package does not change and stays at 0.1.0.

- **The screens import `forms`, `history` and `text` by name** (`pimpinela-contacts/forms/Dirty.js` and the like), not as the sibling folders `../forms/`: an
  application maps those names in its import map and may keep the screens wherever it wants, and its own copies of those modules serve both.

## 0.1.0

The first release. The npm package `pimpinela-contacts` (from this folder) and the PyPI package `pimpinela-contacts` (from `python/`) share this version, and
both need `pimpinela-core` 0.1.0.

- **The capability** in `using` is `urn:pimpinela:contacts` (`core/spec/WIRE.md`).
- **`core` takes the generic part.** The stores (`ListStore`, `WritableListStore`, SQLite), filters, patches, journal, the wire (`Wire`, `WireStore`) and the case reader moved to the new package `core` (`pimpinela-core` in npm, `pimpinela_core` in Python), imported as `pimpinela-core/<File>.js` and `from pimpinela_core import ...`; the generic parts of `spec/WIRE.md` and `spec/compliance/README.md` moved to `core/spec/`. No behaviour changed.
- **The contract and the model** (`spec/`): the four verbs of a store (`get`, `query`, `set`, `changes`, shaped like JMAP), the entry model on
  JSContact (RFC 9553) with memberships that carry a role, sources, editors and the deletion policy (`spec/MODEL.md`), the comparison with the
  standards (`spec/ROSETTA.md`) and a tested worked example (`spec/EXAMPLE.md`).
- **The wire protocol** (`spec/WIRE.md`): the JMAP envelope, the errors and the limits, in both languages.
- **The compliance cases** (`spec/compliance/`): 95 questions and answers as data, read by both implementations; what passes them all fulfils the contract.
- **Python** (`python/`, Python 3.10+, standard library only): list and SQLite stores, `get`/`query`/`set`/`changes`, the wire protocol, sign-in
  without a password of its own (`identify`) and a read-only LDAP adapter (the real LDAP reader is not tested here).
- **JavaScript core** (`js/contacts/`, no dependencies): stores, headless editors, the wire protocol, JSContact and change feeds.
- **JavaScript screens** (`js/contacts-ui/`): master editor view, members, users, details and sources; they need Web Awesome and
  webawesome-extras loaded by the page. Published together with the generated copies of `forms`, `history` and `text` they import.
- **vCard plugin** (`plugins/vcard/`): `VCard` reads and writes `.vcf` files (2.1, 3.0 and 4.0 in, 3.0 out) and `EntryVCard` bridges their cards to
  entries. It imports ical.js by its package name, which is an optional peer dependency (`^2.2.1`): only whoever uses the plugin installs it.
