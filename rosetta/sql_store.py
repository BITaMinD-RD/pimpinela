"""Un almacen de lista que guarda en una base de datos (SQLite) y sobrevive a un reinicio: los mismos `get`, `query`, `set` y `changes` de `WritableListStore`.

Es para aplicaciones pequenas, no para millones de filas: filtrar, ordenar y paginar se hace en Python sobre las filas leidas, con la misma tabla de condiciones
de siempre (`conditions.py`), para no declarar nada dos veces. La conexion `sqlite3` es de quien llama (la abre, la cierra y elige el fichero); `name` es el tipo
que guarda (`entries`, `memberships` u otro) y varios almacenes comparten conexion o fichero, cada uno con sus filas y su estado. Dos almacenes sobre el mismo fichero
se ven: el estado y las cosas se leen de la base. Ver `sql_storage.py`.
"""
import uuid

from .sql_storage import SqlStorage
from .writable_list_store import WritableListStore


class SqlStore(WritableListStore):
    def __init__(self, connection, name, conditions=None, sorts=(), new_id=lambda: str(uuid.uuid4()), check=lambda item: []):
        super().__init__((), conditions, sorts, new_id, check, SqlStorage(connection, name))
