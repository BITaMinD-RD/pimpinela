# vCard plugin

A plugin that **brings data in from outside** (and takes it out): it reads and writes `.vcf` files and turns their cards into Rosetta entries and back.
It has two parts, both in [`js/`](js/):

- **`VCard.js`**: vCard files, read and written, in the versions phones really export. `VCard.parse(text)` gives plain cards and `VCard.file(cards)`
  the text of a `.vcf`. It knows nothing about Rosetta. The hard part of the format is done by [ical.js](https://github.com/kewisch/ical.js), which reads 3.0
  and 4.0; this adds what phones give and it does not take: 2.1, a byte order mark, and a file where a bad card does not lose the others. It writes 3.0,
  which every address book imports.
- **`EntryVCard.js`**: the bridge to the core. `EntryVCard.card(entry, ...)` turns an entry into a card and `valuesOf(card)` turns a card into what the
  editors of `js/contacts/` take. It imports the core as `pimpinela-contacts/contacts/...`. The types of a card (`cell`, `work`, `home`...) go
  as they are, unless the application gives its own words for them, both ways: `card(entry, { types })` and `valuesOf(card, { types })`, with
  `types = { cell: 'mobile', work: 'office' }`.

## It needs ical.js

ical.js (MPL-2.0) is **not bundled and not a dependency of the core**: `pimpinela-contacts` lists it as an optional peer dependency
(`ical.js` `^2.2.1`), so only whoever uses this plugin installs it. `VCard.js` imports it by its package name, `import ICAL from 'ical.js'`
(ical.js 2.x is an ES module with a default export).

## How to import it

From npm:

    npm install pimpinela-contacts ical.js

    import { VCard } from 'pimpinela-contacts/plugins/vcard/VCard.js';
    import { EntryVCard } from 'pimpinela-contacts/plugins/vcard/EntryVCard.js';

Both bare names, `ical.js` and `pimpinela-contacts/...`, are resolved by Node and by bundlers. In a page without a bundler an import map has to say where they are
(`"ical.js"` to the file of ical.js, `"pimpinela-contacts/contacts/"` to wherever the core is served). An application that carries a generated copy of the
core and of this plugin does the same with its own import map, and with a loader hook in Node.

In this repository the same specifiers work because the package refers to itself by name (`exports` in the root `package.json`).

## Tests

    npm install              # once: ical.js, as a dev dependency
    npm run test:vcard       # or: node --test plugins/vcard/js/test/*.test.js

No network is needed after the install.
