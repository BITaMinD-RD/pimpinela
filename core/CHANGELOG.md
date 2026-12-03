# Changelog

## 0.2.0

- **The licence is LGPL-3.0-or-later** (`LICENSE`), with the GPL it builds on in `COPYING`: any application may use these packages, closed ones too, and
  what is changed in Pimpinela itself stays free. 0.1.x was GPL-3.0-or-later. Every package of the repository, npm and PyPI, goes to 0.2.0 together. No code changed.

## 0.1.0

The first release. The npm package `pimpinela-core` (from `js/`) and the PyPI package `pimpinela-core` (from `python/`) share this version.

- **The stores**: `ListStore` and `WritableListStore` over a list, and SQLite in Python, with the four JMAP verbs (`get`, `query`, `set`, `changes`), filters,
  patches and a journal of changes; the hooks `prepare(item, before)` and `check(item, before)` let a package fill and validate what it stores.
- **The wire** (`spec/WIRE.md`): `Wire.handle` on the server and `WireStore` on the client, the JMAP envelope, the errors and the limits, in both languages.
  Each package has its own capability (`urn:pimpinela:contacts`, `urn:pimpinela:events`).
- **The case reader** (`spec/compliance/`): the compliance cases are data, and both languages read them the same way.
- No dependencies: the JavaScript has no DOM and no network of its own; the Python is standard library only.
