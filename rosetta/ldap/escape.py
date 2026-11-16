"""Lo que viene de fuera, antes de ir dentro de un filtro LDAP (RFC 4515) o de un DN (RFC 4514).

Todo valor que no escribimos nosotros pasa por aqui: sin esto, un nombre como `x)(uid=*` cambiaria la pregunta.
"""
import re

_FILTER = {"\\": r"\5c", "*": r"\2a", "(": r"\28", ")": r"\29", "\0": r"\00"}
_DN = re.compile(r'[\\",+;<>]')


def filter_value(text):
    """El texto como valor de un filtro: `\\`, `*`, `(`, `)` y NUL, en hexadecimal."""
    return "".join(_FILTER.get(c, c) for c in str(text))


def dn_value(text):
    """El texto como valor de un RDN: los especiales con `\\`, NUL en hexadecimal, y `#` o espacio al principio y espacio al final."""
    text = str(text)
    escaped = _DN.sub(lambda m: "\\" + m.group(), text).replace("\0", r"\00")
    if text.endswith(" "):
        escaped = escaped[:-1] + "\\ "
    return "\\" + escaped if text[:1] in ("#", " ") and not escaped.startswith("\\") else escaped
