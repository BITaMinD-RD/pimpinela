# contacts-rosetta

Rosetta is a contract for talking about contacts, organizations and directories (users and groups) without being tied to where they are stored.
It has three parts:

- **The contract**: the four verbs of a store (`get`, `query`, `set`, `changes`, shaped like JMAP, RFC 8620) and the
  model of an entry (JSContact, RFC 9553, with memberships that carry a role, and sources).
- **The exchange model**: how all that travels over HTTP (the JMAP envelope, the errors, the limits).
- **The compliance cases**: questions and answers as data, without code. Whatever passes them all fulfils the contract,
  whatever language it is written in.

Around it there are plugins that fulfil the contract: some **store** (files, SQLite), some **translate** from another system (LDAP,
later CardDAV, Odoo, 365) and some **bring** data in from outside. An application talks to the store and does not know which one is underneath.

The full model (data, contract, editors, deletion policy, who does what, and what is missing) is explained in [`spec/MODEL.md`](spec/MODEL.md).

## Modules

| folder | what it is | language |
|---|---|---|
| [`spec/`](spec/) | the written contract ([`ROSETTA.md`](spec/ROSETTA.md)), the model ([`MODEL.md`](spec/MODEL.md)), the wire protocol ([`WIRE.md`](spec/WIRE.md)) and the cases ([`compliance/`](spec/compliance/): `cases.json` and how to read it). It is the source; it depends on no language | none |
| [`python/`](python/) | the `rosetta` package: list and SQLite stores, the wire protocol, sign-in and the LDAP adapter. Standard library only | Python >= 3.10 |
| [`js/contacts/`](js/contacts/) | the JavaScript core: stores, headless editors, the wire protocol, JSContact and the case reader. No dependencies | ES modules |

## Tests

Each module is tested on its own and reads the cases from `spec/compliance/cases.json` (or from the file named in `ROSETTA_CASES`).

    cd python && python3 -m unittest                 # Python
    cd js/contacts && node --test test/*.test.js     # JavaScript

(`npm test` in `js/contacts/` does the same.) No network is needed.

## How an application brings it in

- **Python**: install it from its folder, without downloading anything: `pip install /path/to/contacts-rosetta/python` (with `-e` it follows
  changes; offline, add `--no-build-isolation`).
- **JavaScript**: the application carries a **generated copy** of the core and never edits it. A script in the application copies only the
  sources of `js/contacts/` (no tests or cases) and writes a `MANIFEST.json` with the commit it comes from and the hash of each
  file; a test in the application fails if someone edits the copy by hand. The script refuses to copy from a repository with
  uncommitted changes. The example is the script of an application that uses it (`tools/vendor-rosetta.mjs`, which is shared and is not part of
  this repository yet).

Change it here, commit it here, and regenerate the copy.

## Rules

- **Invented data only.** No data, credentials or code from any company in the tests, the cases or the examples.
- **Passwords are not Rosetta's**: they are not stored in the entry and do not pass through logs or states. They only cross the password
  port towards whoever checks or changes them.
- No providers that require an API key.
- A change to the contract is made in `spec/` and in both modules at once; the cases are the proof that they still agree.

## Not there yet

- **The UI**: the user editor and the contact views (they need general UI libraries that are not here).
- **The vCard and map plugins** (vCard import and export, OpenStreetMap places).
- **An example page** that puts the pieces together.
- The CardDAV, Odoo and Microsoft 365 adapters: only designed so far (see `spec/ROSETTA.md`).

## Open decisions

- **The name of the wire capability** (the string that goes in `using`) is declared by each application; Rosetta's own name
  (a vendor URN) is provisional and no domain has been decided.
- **No remote yet**: the repository is local only; its address, public name and maintainer are still to be decided.
- Those in section 6 of [`spec/ROSETTA.md`](spec/ROSETTA.md).

## License

GPL-3.0-or-later; the text is in [`LICENSE`](LICENSE).
