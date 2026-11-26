# Pimpinela

PIM: Portable Interchange for Names, Events, Locations and Agendas.

Works in the shadows. Your app doesn't even know who's there.

| Package | Folder | Status |
|---|---|---|
| core | `core/` | Coming |
| contacts | `contacts/` | Available (the Rosetta contract for contacts, organizations and directories) |
| events | `events/` | Coming |

"Rosetta" is the name of the contract: the spec plus the compliance cases.

## Tests

    npm install --offline
    npm test                              # JavaScript (contacts)
    cd contacts/python && python3 -m unittest   # Python (contacts)
