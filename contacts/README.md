# pimpinela-contacts

Pimpinela contacts fulfils Rosetta, a contract for talking about contacts, organizations and directories (users and groups) without being tied to where they are stored.
It has three parts:

- **The contract**: the four verbs of a store (`get`, `query`, `set`, `changes`, shaped like JMAP, RFC 8620) and the
  model of an entry (JSContact, RFC 9553, with memberships that carry a role, and sources).
- **The exchange model**: how all that travels over HTTP (the JMAP envelope, the errors, the limits).
- **The compliance cases**: questions and answers as data, without code. Whatever passes them all fulfils the contract,
  whatever language it is written in.

Around it there are plugins that fulfil the contract: some **store** (files, SQLite), some **translate** from another system (LDAP,
later CardDAV, Odoo, 365) and some **bring** data in from outside. An application talks to the store and does not know which one is underneath.

**Start here:** [`spec/EXAMPLE.md`](spec/EXAMPLE.md) follows one small case (a company, a department, a person and a site) from the first entry to the JSContact card, with the real JSON of every call. It is tested, so it cannot drift from the code.

The full model (data, contract, editors, deletion policy, who does what) is explained in [`spec/MODEL.md`](spec/MODEL.md).

## Modules

| folder | what it is | language |
|---|---|---|
| [`spec/`](spec/) | the model and the contract ([`MODEL.md`](spec/MODEL.md)), the comparison with the standards ([`ROSETTA.md`](spec/ROSETTA.md)), what is specific to contacts on the wire ([`WIRE.md`](spec/WIRE.md); the envelope is [`core`](../core/spec/WIRE.md)'s) and the cases ([`compliance/`](spec/compliance/): `cases.json` and what is specific to reading it; the format is [`core`](../core/spec/compliance/README.md)'s). It is the source; it depends on no language | none |
| [`python/`](python/) | the `rosetta` package: the conditions of entries and memberships, sign-in and the LDAP adapter, over the stores and the wire of [`core`](../core/python/) (`pimpinela_core`). Standard library only | Python >= 3.10 |
| [`js/contacts/`](js/contacts/) | the JavaScript core of contacts: the conditions of entries, headless editors, JSContact and the stores over them. Imports `pimpinela-core` ([`../core/js`](../core/js/): the stores, the wire protocol and the case reader) | ES modules |
| [`js/contacts-ui/`](js/contacts-ui/) | the screens of the core: master editor view, members, users, details, sources. Imports `../contacts/`, `pimpinela-core/`, `../forms/`, `../history/` and `../text/`; needs Web Awesome and [webawesome-extras](../../webawesome-extras) (the `wax-*` elements) loaded by the page | ES modules |
| [`plugins/vcard/`](plugins/vcard/) | the vCard plugin: reads and writes `.vcf` files and bridges their cards to entries. Imports the core as `pimpinela-contacts/contacts/...` and needs [ical.js](https://github.com/kewisch/ical.js) (optional, only for whoever uses it) | ES modules |
| `js/vendor/`, `js/forms/`, `js/history/`, `js/text/` | **generated copies** of modules of [webutils](../../webutils) (see below); not edited here | ES modules |

## Tests

Each module is tested on its own and reads the cases from `spec/compliance/cases.json` (or from the file named in `ROSETTA_CASES`).

    cd python && python3 -m unittest                 # Python (finds ../../core/python through python/tests/__init__.py, the one place that adds it to sys.path)
    cd js/contacts && node --test test/*.test.js     # JavaScript (needs `npm install --offline` at the repository root, which links pimpinela-core)
    cd js/contacts-ui && node --test test/*.test.js  # the screens
    cd js && node --test tools/test/*.test.js        # the generated copies are untouched
    npm run test:vcard                               # the vCard plugin (after `npm install`, which brings ical.js)

(`npm test` in `js/contacts/` does the same, and `npm test` at the root runs the suites of `core` and of contacts. The tests of the stores, the wire and the case reader moved to [`core`](../core/) with them.) No network is needed, except
`npm install` once for ical.js.

## How an application brings it in

- **Python**: install `core` first and then this one, from their folders, without downloading anything: `pip install /path/to/pimpinela/core/python /path/to/pimpinela/contacts/python` (with `-e` it follows
  changes; offline, add `--no-build-isolation`).
- **npm**: `npm install pimpinela-contacts`, published from the repository root (`package.json`), which ships `js/contacts`, `js/contacts-ui`, `js/forms`,
  `js/history`, `js/text` and `plugins/vcard/js` without tests, as `pimpinela-contacts/contacts/*`, `pimpinela-contacts/contacts-ui/*`, ... and
  `pimpinela-contacts/plugins/vcard/*`. The vCard plugin needs `ical.js`, an optional peer dependency.
- **JavaScript**: the application carries a **generated copy** of the core and never edits it. A script in the application copies only the
  sources of `js/contacts/`, `js/contacts-ui/` and `plugins/vcard/js/` (no tests or cases) and writes a `MANIFEST.json` with the commit it comes from and the hash of each
  file; a test in the application fails if someone edits the copy by hand. The script refuses to copy from a repository with
  uncommitted changes. The script is `js/vendor/Vendor.js` of [webutils](../../webutils), which is where it lives; the application only lists
  what it takes (`tools/vendor.mjs` in the calendar application).

Change it here, commit it here, and regenerate the copy.

### What is generated here, and from where

Every file lives in exactly one repository. Rosetta itself carries generated copies of modules of the sibling repository `webutils`
(general browser libraries), with a `MANIFEST.json` each (repository, commit, hash of every file):

| folder | comes from | why it is here |
|---|---|---|
| `js/forms/`, `js/history/`, `js/text/` | `webutils/js/forms`, `webutils/js/history`, `webutils/js/text` | the behaviours (`Dirty`, `ButtonLabel`; `BackClose`) and the tolerant search the screens in `js/contacts-ui/` import by name, as `pimpinela-contacts/forms/`, `pimpinela-contacts/history/` and `pimpinela-contacts/text/` (the `exports` of `package.json`): an application maps those names to wherever it has them |
| `js/vendor/` | `webutils/js/vendor` | the tool that makes and checks these copies |

They are not edited by hand: change them in their repository, commit there, and run `node js/tools/vendor.mjs` (it looks for `../../webutils`; another
path with `webutils=/path` or `VENDOR_WEBUTILS`). It refuses to copy from a repository with uncommitted changes. `js/tools/test/Manifest.test.js` fails if a
copy differs from its manifest.

## Rules

- **Invented data only.** No data, credentials or code from any company in the tests, the cases or the examples.
- **Passwords are not Rosetta's**: they are not stored in the entry and do not pass through logs or states. They only cross the password
  port towards whoever checks or changes them.
- No providers that require an API key.
- A change to the contract is made in `spec/` and in both modules at once; the cases are the proof that they still agree.

What is not done yet and what is still undecided is listed in one place: [`spec/MODEL.md`](spec/MODEL.md), section 9.

## Versions

The releases and what each one contains are listed in [`CHANGELOG.md`](CHANGELOG.md).

## License

LGPL-3.0-or-later: it can be used by any application, closed ones too, and what is changed in Pimpinela itself stays free. The text is in [`LICENSE`](LICENSE), and the GPL it builds on in [`COPYING`](COPYING).
