"""El orden de los textos al ordenar: numeros como numeros, sin mayusculas ni acentos (como `localeCompare` con `numeric` y `sensitivity: base`)."""
import re
import unicodedata

_PARTS = re.compile(r"(\d+)")


def key(value):
    """Una clave que se compara con `<`: los trozos de cifras, por su valor; el resto, sin acentos ni mayusculas."""
    plain = unicodedata.normalize("NFD", str(value))
    plain = "".join(c for c in plain if not unicodedata.combining(c)).casefold()
    return [(0, int(part), "") if i % 2 else (1, 0, part) for i, part in enumerate(_PARTS.split(plain))]


def compare(a, b):
    """-1, 0 o 1."""
    x, y = key(a), key(b)
    return (x > y) - (x < y)
