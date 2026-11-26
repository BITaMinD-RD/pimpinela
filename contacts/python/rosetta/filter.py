"""The filter of a search, as in JMAP (RFC 8620, 5.5): one condition or several with AND, OR and NOT.

The conditions are given by whoever searches, in a table by name. A condition is a function
`(item, value) -> bool` or `{"prepare": (list, value) -> (item -> bool)}` if it needs to see the whole list.
"""
import unicodedata

from .errors import StoreError

OPERATORS = {
    "AND": all,
    "OR": any,
    "NOT": lambda results: not any(results),
}


def matcher(filter, conditions, items=()):
    """A function that says whether an object meets it. It is checked whole before looking at any."""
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
    """Its words, in lowercase and without accents."""
    plain = unicodedata.normalize("NFD", "" if text is None else str(text).lower())
    return "".join(c for c in plain if not unicodedata.combining(c)).split()


def as_text(value):
    """A text or a number as it would be written in JSON; anything else does not count."""
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return None
    return str(int(value)) if isinstance(value, float) and value.is_integer() else str(value)


def has_text(texts, query):
    """As JMAP for Contacts asks (RFC 9610, 3.3.1): ignoring case, and all the words, in any order."""
    haystack = " ".join(words(" ".join(t for t in map(as_text, texts) if t is not None)))
    return all(word in haystack for word in words(query))
