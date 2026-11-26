"""The storage port (`storage.py`) over SQLite: what a store keeps survives a restart and is shared by those that open the same file.

A fixed schema, not one per field: one row per thing (`things`: kind, id and its JSON), the change record (`journal`) and the card of each kind (`kinds`: its
`token`, which with the length of the record makes the state). `meta` notes the schema version, so that a future change knows how to migrate. Every value goes as a
parameter, the kind name too, which besides can only have letters, digits and underscore.
The connection belongs to whoever calls (they open it, close it and choose the file). A `set` is a transaction (`BEGIN IMMEDIATE`: one writes at a time); what is read is read from the
database, not from memory. The record only grows: it is not pruned.
"""
import contextlib
import json
import re
import secrets

from .errors import StoreError

SCHEMA_VERSION = "1"
NAME = re.compile(r"[A-Za-z][A-Za-z0-9_]{0,63}")
SCHEMA = (
    "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS kinds (kind TEXT PRIMARY KEY, token TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS things (kind TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (kind, id))",
    "CREATE TABLE IF NOT EXISTS journal (kind TEXT NOT NULL, seq INTEGER NOT NULL, id TEXT NOT NULL, what TEXT NOT NULL, PRIMARY KEY (kind, seq))",
)


class SqlStorage:
    def __init__(self, connection, name):
        if not isinstance(name, str) or not NAME.fullmatch(name):
            raise ValueError(f"not a valid name for a kind: {name!r}")
        self._db = connection
        self._kind = name
        for statement in SCHEMA:
            connection.execute(statement)
        connection.execute("INSERT OR IGNORE INTO meta (key, value) VALUES ('schema', ?)", (SCHEMA_VERSION,))
        connection.execute("INSERT OR IGNORE INTO kinds (kind, token) VALUES (?, ?)", (name, secrets.token_hex(4)))
        connection.commit()
        found = connection.execute("SELECT value FROM meta WHERE key = 'schema'").fetchone()[0]
        if found != SCHEMA_VERSION:
            raise StoreError("serverFail", f"the schema is version {found}, this code knows {SCHEMA_VERSION}")
        self.log = _Log(connection, name)

    @property
    def state(self):
        return f"{self.log.token}:{self.log.length()}"

    def items(self):
        rows = self._db.execute("SELECT body FROM things WHERE kind = ? ORDER BY rowid", (self._kind,))
        return [json.loads(body) for (body,) in rows]

    @contextlib.contextmanager
    def atomic(self):
        self._db.execute("BEGIN IMMEDIATE")
        try:
            yield
        except BaseException:
            self._db.rollback()
            raise
        self._db.commit()

    def commit(self, put, remove, records):
        kind = self._kind
        self._db.executemany(
            "INSERT INTO things (kind, id, body) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET body = excluded.body",
            [(kind, id, json.dumps(item)) for id, item in put.items()],
        )
        self._db.executemany("DELETE FROM things WHERE kind = ? AND id = ?", [(kind, id) for id in remove])
        start = self.log.length()
        self._db.executemany("INSERT INTO journal (kind, seq, id, what) VALUES (?, ?, ?, ?)", [(kind, start + n, id, what) for n, (id, what) in enumerate(records)])


class _Log:
    """The record of a kind, with what `journal.since` asks for."""

    def __init__(self, connection, kind):
        self._db, self._kind = connection, kind

    @property
    def token(self):
        return self._db.execute("SELECT token FROM kinds WHERE kind = ?", (self._kind,)).fetchone()[0]

    def length(self):
        return self._db.execute("SELECT COUNT(*) FROM journal WHERE kind = ?", (self._kind,)).fetchone()[0]

    def records_from(self, start):
        return self._db.execute("SELECT id, what FROM journal WHERE kind = ? AND seq >= ? ORDER BY seq", (self._kind, start)).fetchall()
