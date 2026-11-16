"""El puerto de contrasenas: pregunta al directorio si una contrasena es de un usuario, haciendo un bind con su DN.

La contrasena solo cruza por `check`: no se guarda, no se registra y no va en ningun mensaje. Aqui no hay `set`.
"""


class PasswordCheck:
    def __init__(self, dn_of, bind):
        """`dn_of(id) -> DN o None`; `bind(dn, password) -> bool`, de quien llama."""
        self._dn_of = dn_of
        self._bind = bind

    def check(self, user_id, password):
        # Un bind con contrasena vacia es anonimo y LDAP lo da por bueno: no llega nunca a bind
        if not password:
            return False
        dn = self._dn_of(user_id)
        return dn is not None and bool(self._bind(dn, password))
