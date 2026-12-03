# Pimpinela

PIM: Portable Interchange for Names, Events, Locations and Agendas.

Works in the shadows. Your app doesn't even know who's there.

| Package | Folder | Status |
|---|---|---|
| core | `core/` | Available (the JMAP stores, the wire protocol and the case reader that contacts and events share) |
| contacts | `contacts/` | Available (the Rosetta contract for contacts, organizations and directories) |
| events | `events/` | Available in JavaScript and in Python (calendars and JSCalendar events with the whole RecurrenceRule of RFC 5545, over core; the iCalendar plugin in `events/plugins/ics` is JavaScript only; the other plugins are not written) |

"Rosetta" is the name of the contract: the spec plus the compliance cases.

Repository: https://github.com/BITaMinD-RD/pimpinela. What each release brings is in `core/CHANGELOG.md`, `contacts/CHANGELOG.md` and `events/CHANGELOG.md`.

## Tests

    npm install --offline
    npm test                              # JavaScript (core, then contacts, then events and its ics plugin)
    cd core/python && python3 -m unittest       # Python (core)
    cd contacts/python && python3 -m unittest   # Python (contacts; finds core/python through contacts/python/tests/__init__.py)
    cd events/python && python3 -m pytest       # Python (events; needs pytest, and finds core/python through events/python/tests/__init__.py)

## License

LGPL-3.0-or-later: any application may use Pimpinela, closed ones too, and what is changed in Pimpinela itself stays free. The text is in
[`LICENSE`](LICENSE), and the GPL it builds on in [`COPYING`](COPYING).
