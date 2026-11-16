"""Donde guarda sus cosas un almacen de lista: el puerto que comparten `ListStore` y `WritableListStore`, y su version en memoria.

Un almacenamiento (el puerto) da: `items()` (las cosas, en orden), `state`, `since(...)`/`log` (el registro de cambios, ver `journal.py`), `atomic()` (un contexto:
lo que se lea y se escriba dentro es una sola transaccion, y si algo lanza no queda nada) y `commit(put, remove, records)` (lo que deja un `set`: las cosas que
quedan, las que se quitan y los registros, juntos). La logica de `set`, de los cambios, del filtro, del orden y de las paginas es de los almacenes, una sola vez.
"""
import contextlib
import copy

from . import journal


class MemoryStorage:
    def __init__(self, items=()):
        self._items = {item.get("id"): item for item in copy.deepcopy(list(items))}
        self.log = journal.Journal()

    @property
    def state(self):
        return journal.state(self.log)

    def items(self):
        return list(self._items.values())

    def atomic(self):
        """En memoria `commit` lo escribe todo al final y no hay nadie mas: no hace falta nada."""
        return contextlib.nullcontext()

    def commit(self, put, remove, records):
        self._items.update(put)
        for id in remove:
            self._items.pop(id, None)
        self.log.record(records)
