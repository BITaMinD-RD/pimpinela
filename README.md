# contacts-rosetta

El contrato de contactos, organizaciones y directorio (usuarios y grupos), y los
plugins que lo cumplen fuera de JavaScript.

Rosetta es casi solo un contrato: los verbos de un almacen (`get`, `query`,
`set`, `changes`, con la forma de JMAP), el modelo de la entrada (JSContact) y
los casos de cumplimiento como datos. Quien pasa los casos es un plugin valido,
este escrito en lo que este escrito.

## Donde esta cada cosa

- El contrato escrito, los casos de cumplimiento y el plugin de referencia en
  JavaScript viven hoy en el repositorio de la aplicacion del calendario:
  `main/lib/contacts/` (`ROSETTA.md`, `compliance/cases.json`).
- Aqui va lo que no es de esa aplicacion: el lector del contrato en Python y
  los adaptadores (LDAP el primero).

## Reglas

- Nada de datos, credenciales ni codigo de ninguna empresa. Los datos de prueba
  son inventados.
- Las contrasenas no son de Rosetta: no se guardan en la entrada ni pasan por
  registros ni estados. Solo cruzan por el puerto de contrasenas hacia quien
  las comprueba o las cambia.
- Sin proveedores que pidan clave.

## Adaptador LDAP (`rosetta/ldap/`)

Un directorio LDAP visto con el contrato, de solo lectura: dos almacenes,
`entries` y `memberships`, que contestan `get` y `query` con las mismas
condiciones y orden de siempre (`memberDeep`, `userName`, `active`...), y un
puerto de contrasenas. Son dos puertos pequenos los que tocan el directorio:

- El lector: `search(base, filter, attributes)` devuelve una lista de
  `{"dn", "attributes"}`. Las pruebas usan uno falso sobre un arbol inventado
  (`dc=example,dc=test`).
- El bind: `bind(dn, password) -> bool`, que pone quien llama. El puerto
  `PasswordCheck.check(user_id, password)` lo usa con el DN del usuario; con
  contrasena vacia devuelve falso sin llamar a bind (LDAP lo daria por bueno
  como acceso anonimo). La contrasena no se guarda ni se registra.

Como se lee el directorio es una tabla (`schema.py`): bases, filtros, roles y
que atributo es cada campo (`uid`/`sAMAccountName` a `userName`, `cn` a `name`,
`mail` a `email`...). Un grupo es una entrada con rol `organization` y sus
`member` son pertenencias `{id, member, memberOf}`; un grupo dentro de otro da la
jerarquia. El id es `entryUUID` u `objectGUID` y, sin ellos, el DN. `active` solo
sale, a `false`, si la cuenta esta desactivada (`userAccountControl`, bit 2).

Lee al construirse y en cada `refresh()`; entre medias no pregunta nada.

`rosetta/ldap/ldap3_io.py` es el lector y el bind reales sobre `ldap3`
(importado al usarlo, no hace falta para el resto). **No esta probado aqui**: no
hay `ldap3` ni servidor; es minimo a proposito y hay que probarlo contra un
directorio real.

## Estado

Solo lectura: `get` y `query` en Python (solo biblioteca estandar) sobre una lista
en memoria, con las condiciones y los campos ordenables de entradas y de
pertenencias como datos (`rosetta/conditions.py`). `set` y `changes` no estan
todavia: el lector de casos (`rosetta/compliance.py`) saca de los propios pasos
de cada caso los verbos que usa, y los que necesitan uno que el almacen no tiene
salen como saltados y contados, no como pasados.

Pasa los 53 casos de lectura de los 95; los otros 42 usan `set` o `changes`.

## Pruebas

    python3 -m unittest

Incluye las pruebas del adaptador LDAP (`tests/test_ldap.py`), sin red ni servidor.

Los casos se buscan en `../main/lib/contacts/compliance/cases.json`, o donde diga
la variable de entorno `ROSETTA_CASES`. Si el fichero no esta, las pruebas fallan
diciendolo.
