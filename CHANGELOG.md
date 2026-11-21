# Changelog

## 0.1.0

The first release. The npm package `contacts-rosetta` (from `js/`) and the PyPI package `contacts-rosetta` (from `python/`) share this version.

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
