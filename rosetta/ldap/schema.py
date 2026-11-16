"""Como es el directorio, como datos: donde se busca, que clase es persona y cual grupo, y que atributo LDAP es cada campo de la entrada.

Es lo unico que cambia de un directorio a otro (OpenLDAP, Active Directory...): se pasa uno propio con las claves que cambien.
En las tablas de atributos el orden manda: si varios atributos dan el mismo campo, vale el primero que venga con valor.
"""

DEFAULT_SCHEMA = {
    "base": "dc=example,dc=test",
    # El id de una entrada: el primero de estos que tenga; sin ninguno, su DN
    "id_attributes": ["entryUUID", "objectGUID"],
    # Los campos que son una lista de `{value}`; el resto, un texto
    "list_fields": ["email", "telephone"],
    # Una cuenta esta desactivada si ese atributo tiene ese bit (AD: userAccountControl, 2)
    "disabled": {"attribute": "userAccountControl", "mask": 2},
    "people": {
        "filter": "(|(objectClass=inetOrgPerson)(objectClass=user))",
        "roles": ["person", "user"],
        "attributes": {
            "uid": "userName",
            "sAMAccountName": "userName",
            "cn": "name",
            "sn": "familyName",
            "mail": "email",
            "telephoneNumber": "telephone",
        },
    },
    "groups": {
        "filter": "(|(objectClass=groupOfNames)(objectClass=group))",
        "roles": ["organization"],
        "attributes": {"cn": "name"},
        # El atributo con los DN de sus miembros
        "members": "member",
    },
}


def attributes_to_read(schema, kind):
    """Lo que se pide al directorio para ese tipo (`people` o `groups`), sin repetir."""
    part = schema[kind]
    wanted = [*schema["id_attributes"], *part["attributes"], part.get("members"), schema["disabled"]["attribute"] if kind == "people" else None]
    return list(dict.fromkeys(name for name in wanted if name))
