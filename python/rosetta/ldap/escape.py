"""What comes from outside, before going inside an LDAP filter (RFC 4515) or a DN (RFC 4514).

Every value we do not write ourselves goes through here: without this, a name like `x)(uid=*` would change the question.
"""
import re

_FILTER = {"\\": r"\5c", "*": r"\2a", "(": r"\28", ")": r"\29", "\0": r"\00"}
_DN = re.compile(r'[\\",+;<>]')


def filter_value(text):
    """The text as a filter value: `\\`, `*`, `(`, `)` and NUL, in hexadecimal."""
    return "".join(_FILTER.get(c, c) for c in str(text))


def dn_value(text):
    """The text as an RDN value: the special characters with `\\`, NUL in hexadecimal, and `#` or a space at the start and a space at the end."""
    text = str(text)
    escaped = _DN.sub(lambda m: "\\" + m.group(), text).replace("\0", r"\00")
    if text.endswith(" "):
        escaped = escaped[:-1] + "\\ "
    return "\\" + escaped if text[:1] in ("#", " ") and not escaped.startswith("\\") else escaped
