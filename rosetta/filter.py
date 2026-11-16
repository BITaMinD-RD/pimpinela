"""El filtro de una busqueda, como en JMAP (RFC 8620, 5.5): una condicion o varias con AND, OR y NOT.

Las condiciones las da quien busca, en una tabla por nombre. Una condicion es una funcion
`(item, value) -> bool` o `{"prepare": (list, value) -> (item -> bool)}` si necesita ver la lista entera.
"""
import unicodedata

from .errors import StoreError

OPERATORS = {
    "AND": all,
    "OR": any,
    "NOT": lambda results: not any(results),
}


def matcher(filter, conditions, items=()):
    """Una funcion que dice si un objeto cumple. Se comprueba entero antes de mirar ninguno."""
    if filter is None:
        return lambda item: True
    if not isinstance(filter, dict):
        raise StoreError("invalidArguments", "filter")

    if "operator" in filter:
        combine = OPERATORS.get(filter["operator"]) if isinstance(filter["operator"], str) else None
        if combine is None or not isinstance(filter.get("conditions"), list):
            raise StoreError("unsupportedFilter", f"operator {filter['operator']}")
        parts = [matcher(part, conditions, items) for part in filter["conditions"]]
        return lambda item: combine([part(item) for part in parts])

    unknown = next((name for name in filter if name not in conditions), None)
    if unknown is not None:
        raise StoreError("unsupportedFilter", unknown)
    tests = []
    for name, value in filter.items():
        condition = conditions[name]
        if callable(condition):
            tests.append(lambda item, condition=condition, value=value: condition(item, value))
        else:
            tests.append(condition["prepare"](items, value))
    return lambda item: all(test(item) for test in tests)


def words(text):
    """Sus palabras, en minusculas y sin acentos."""
    plain = unicodedata.normalize("NFD", "" if text is None else str(text).lower())
    return "".join(c for c in plain if not unicodedata.combining(c)).split()


def as_text(value):
    """Un texto o un numero como se escribiria en JSON; lo demas no cuenta."""
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return None
    return str(int(value)) if isinstance(value, float) and value.is_integer() else str(value)


def has_text(texts, query):
    """Como pide JMAP for Contacts (RFC 9610, 3.3.1): sin mayusculas, y todas las palabras, en cualquier orden."""
    haystack = " ".join(words(" ".join(t for t in map(as_text, texts) if t is not None)))
    return all(word in haystack for word in words(query))
