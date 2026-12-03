"""A list store that saves in a database (SQLite) and survives a restart: the same `get`, `query`, `set` and `changes` of `WritableListStore`.

It is for small applications, not for millions of rows: filtering, sorting and paging are done in Python over the rows read, with the table of conditions
the package gives it (contacts: `pimpinela_contacts/conditions.py`), so as not to declare anything twice. The `sqlite3` connection belongs to whoever calls (they open it, close it and choose the file); `name` is the kind
it keeps (`entries`, `memberships`, `events` or another) and several stores share a connection or a file, each with its rows and its state. Two stores over the same file
see each other: the state and the things are read from the database. See `sql_storage.py`.
"""
import uuid

from .sql_storage import SqlStorage
from .writable_list_store import WritableListStore


class SqlStore(WritableListStore):
    def __init__(self, connection, name, conditions=None, sorts=(), new_id=lambda: str(uuid.uuid4()), check=lambda item, before=None: [],
                 prepare=lambda item, before=None: item):
        super().__init__((), conditions, sorts, new_id, check, SqlStorage(connection, name), prepare)
