# pimpinela_core (Python)

What the Pimpinela packages share, in Python and with the standard library only: `ListStore` (reads: `get` and `query`), `WritableListStore` (writes: `set` and `changes`), `SqlStore` (the same over SQLite, with a storage
port in `storage.py` and `sql_storage.py`), `wire` (the server `handle` and the client `WireStore`, the errors of the request) and `compliance` (the case reader), with their helpers (`filter`, `patch`, `journal`,
`paging`, `collation`, `errors`, `values`). The contract is in [`../spec/`](../spec/) (`WIRE.md`, `compliance/README.md`); what a type can be asked (its conditions and sorts) is the package's that owns it:
contacts has them in `pimpinela_contacts/conditions.py`, and gives them to the stores as `WritableListStore(items, conditions, sorts)`.

Install: `pip install /path/to/pimpinela/core/python` (without network, add `--no-build-isolation`). Test with `python3 -m unittest` from this folder.
The case reader takes the path of the `cases.json` of the package that uses it, or the one in the environment variable `ROSETTA_CASES`, which wins.
`WritableListStore` and `SqlStore` take two optional hooks: `check(item, before)`, which says the fields that are wrong in what is about to be stored and sees the object as it was (`None` in a creation), and `prepare(item, before)`, which gives what is kept (the fields the store sets itself, like a date of creation); `pimpinela_events` uses both.
