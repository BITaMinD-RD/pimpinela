# Pimpinela

PIM: Portable Interchange for Names, Events, Locations and Agendas.

Works in the shadows. Your app doesn't even know who's there.

| Package | Folder | Status |
|---|---|---|
| core | `core/` | Available (the JMAP stores, the wire protocol and the case reader that contacts and events share) |
| contacts | `contacts/` | Available (the Rosetta contract for contacts, organizations and directories) |
| events | `events/` | Available in JavaScript (calendars and JSCalendar events with recurrence, over core; the iCalendar plugin in `events/plugins/ics`; the Python side and the other plugins are not written) |

"Rosetta" is the name of the contract: the spec plus the compliance cases.

## Tests

    npm install --offline
    npm test                              # JavaScript (core, then contacts, then events and its ics plugin)
    cd core/python && python3 -m unittest       # Python (core)
    cd contacts/python && python3 -m unittest   # Python (contacts; finds core/python through contacts/python/tests/__init__.py)
