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
- El cable: como viajan los cuatro verbos por HTTP (sobre de JMAP, errores, limites) esta en [`spec/WIRE.md`](spec/WIRE.md); `python/rosetta/wire.py` lo sirve (`handle`) y lo habla (`WireStore`, para pruebas).

## Reglas

- Nada de datos, credenciales ni codigo de ninguna empresa. Los datos de prueba
  son inventados.
- Las contrasenas no son de Rosetta: no se guardan en la entrada ni pasan por
  registros ni estados. Solo cruzan por el puerto de contrasenas hacia quien
  las comprueba o las cambia.
- Sin proveedores que pidan clave.

## Adaptador LDAP (`python/rosetta/ldap/`)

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

### Sin leerlo entero: `LdapLookup`

Una aplicacion que solo identifica usuarios no necesita la foto. `python/rosetta/ldap/lookup.py`
(`LdapLookup(reader, schema=None)`) da `entries` y `memberships` con la forma de
`ListStore` (`get` y `query`, las mismas respuestas y los mismos `StoreError`), pero
cada pregunta es una busqueda LDAP con el mismo lector:

- `entries.query({"filter": {"userName": x}})`: una busqueda en el bloque de personas, con
  un OR de los atributos que dan `userName`; el resultado se vuelve a comparar con
  `account_key`, asi que no depende de como compare el servidor. `entries.get` por ids
  (el del directorio o el DN).
- `memberships.query({"filter": {"member": id}})`: los grupos que listan ese DN;
  `memberDeep` sube por los grupos de los grupos, sin repetir (un circulo acaba) y con un
  tope de niveles declarado una vez (`MAX_DEPTH`). `memberships.get` da lo que contesto
  un `query` reciente: un id de pertenencia no dice de que DN viene.
- Lo demas (otro filtro, `AND`/`OR`/`NOT`, `sort`) es `unsupportedFilter` o
  `unsupportedSort`: lo que se sabe preguntar es una tabla (`ENTRY_FILTERS`,
  `MEMBERSHIP_FILTERS`). `position`, `limit` y `calculateTotal` son los de siempre
  (`python/rosetta/paging.py`, comun con `ListStore`).

Todo valor de fuera que entra en un filtro pasa por `escape.filter_value` (RFC 4515), y el
nombre que entra en un DN, por `escape.dn_value` (RFC 4514): un nombre como `x)(uid=*` es
solo un nombre. Las busquedas las arma `finder.py`; traducir un registro es lo mismo que
en la foto (`translate.py`).

### Entrar: `identify` y `open_as`

`python/rosetta/identify.py` es independiente de LDAP. `identify(directory, user_name, password)`
sobre cualquier cosa con `entries`, `memberships` y `passwords.check(user_id, password)`:
busca la entrada con rol `user` y ese `userName` (si hay mas de una, falla), mira que este
activa, comprueba la contrasena y saca sus grupos subiendo por la jerarquia
(`memberDeep`). Devuelve un `Identity` (`user`, `groups`, `reason`, `ok`); si no entra,
`reason` es `UNKNOWN_USER`, `INACTIVE` o `WRONG_PASSWORD`, para que quien llama lo anote:
aqui no se registra nada. Una contrasena o un nombre vacios no llegan al directorio. Las dos mitades que no piden contrasena son publicas: `user_named(entries, user_name)` (la entrada `user` de ese nombre, o `None`) y `groups_of(memberships, user_id)` (los grupos subiendo por la jerarquia), para quien administra usuarios y necesita leer su rol sin entrar. Que
puede hacer cada grupo no es de aqui, es de cada aplicacion.

Sin cuenta de servicio, `open_as(connect, dn_template, user_name, password, schema=None)`
(`python/rosetta/ldap/open_as.py`): arma el DN con la plantilla
(`uid={username},ou=people,dc=example,dc=test`, nombre escapado), y con
`connect(dn, password) -> lector o None` (de quien llama; `None` es bind rechazado) se
conecta como el propio usuario. Una contrasena vacia no llega a `connect`. Si entra,
devuelve un directorio para `identify` con un `LdapLookup` sobre esa conexion y un
`passwords.check` que solo da cierto para el id que resuelve al DN que se acaba de
verificar (guarda ese DN, nunca la contrasena); si no, `None`.

`python/rosetta/ldap/ldap3_io.py` es el lector, el bind y el `connect` (`make_connect`) reales sobre `ldap3`
(importado al usarlo, no hace falta para el resto). **No esta probado aqui**: no
hay `ldap3` ni servidor (ni `make_connect`, ni `close`); es minimo a proposito y hay que
probarlo contra un directorio real. Lo demas del adaptador, con un lector falso que
entiende de verdad los filtros (`python/tests/fake_ldap.py`).

## Estado

`get`, `query`, `set` y `changes` en Python (solo biblioteca estandar) sobre una lista
en memoria (o una base de datos), con las condiciones y los campos ordenables de entradas y de pertenencias como
datos (`python/rosetta/conditions.py`):

- `ListStore` (`python/rosetta/list_store.py`) lee: `get` y `query`. Es el que usa el adaptador LDAP,
  que es de solo lectura y no tiene `set` ni `changes`.
- `WritableListStore` (`python/rosetta/writable_list_store.py`) parte de el y escribe: `set` (crear,
  cambiar campo a campo con `python/rosetta/patch.py` donde `null` quita, quitar; `ifInState`; un error
  por objeto en `notCreated`, `notUpdated`, `notDestroyed`) y `changes` (`sinceState`,
  `maxChanges`). Lo que va cambiando lo lleva `python/rosetta/journal.py`, que da tambien el estado.
  Como el de JavaScript, no recuerda los cambios de antes de crearse: un `sinceState` de otra
  vez es `cannotCalculateChanges`. Copia al entrar y al salir; no toca lo que le pasan.

El lector de casos (`python/rosetta/compliance.py`) saca de los propios pasos de cada caso los verbos
que usa, y los que necesitan uno que el almacen no tiene salen como saltados y contados, no
como pasados.

`WritableListStore` pasa los 95 casos (con lo opcional `clientId`). Un almacen de solo lectura
pasa los 53 de lectura y salta 42; uno que ignora los ids del cliente pasa 89 y salta 6.

Los dos escriben sobre un puerto de almacenamiento (`python/rosetta/storage.py`: leer las cosas, y escribir
juntos lo que deja un `set` y su registro, dentro de una transaccion): la memoria (`MemoryStorage`) o
SQLite. La logica de `set`, el parche, el filtro, el orden y las paginas esta una sola vez.

### Sobre una base de datos: `SqlStore`

`SqlStore(connection, name, conditions, sorts)` (`python/rosetta/sql_store.py`) es un `WritableListStore` que
guarda en SQLite (biblioteca estandar) y sobrevive a un reinicio: las cosas, el registro de cambios y el
estado van a la base, asi que `changes` y `ifInState` siguen valiendo despues de reabrir el fichero y entre
dos almacenes sobre el mismo. Es para aplicaciones pequenas.

- La conexion `sqlite3` es de quien llama: la abre, la cierra y elige el fichero. `name` es el tipo que
  guarda (`entries`, `memberships` u otro: solo letras, cifras y `_`); varios comparten fichero y cada uno
  tiene sus filas y su estado. Todo valor va como parametro.
- Un esquema fijo, no uno por campo (`python/rosetta/sql_storage.py`): `things` (tipo, id y el JSON de la cosa),
  `journal` (el registro), `kinds` (el `token` de cada tipo) y `meta` (la version del esquema).
- Un `set` es una transaccion (`BEGIN IMMEDIATE`): el `ifInState`, las escrituras y el registro entran
  juntos o no entra nada. Lo que se lee, se lee de la base, no de la memoria.
- Filtrar, ordenar y paginar se hace en Python sobre las filas leidas, con la tabla de condiciones de
  siempre: no es para millones de filas. SQLite deja escribir a uno cada vez, y el registro solo crece.
- Sin contrasenas en ningun sitio: no hay columna ni tabla para ellas.

`SqlStore` tambien pasa los 95 casos. Falta `queryChanges` (`canCalculateChanges` es siempre `false`), poder
podar el registro y pasar el filtro a SQL.

## Instalar

Es un paquete de Python sin dependencias (`pyproject.toml`). Desde otra aplicacion, sin bajar nada
de la red, con la carpeta al lado: `pip install /ruta/a/contacts-rosetta/python` (o `-e` para que siga
los cambios de la carpeta; sin acceso a la red, anadir `--no-build-isolation`).

## Pruebas

    cd python && python3 -m unittest

Incluye las pruebas del adaptador LDAP (`python/tests/test_ldap.py`), sin red ni servidor.

Los casos se buscan en `../../main/lib/contacts/compliance/cases.json`, o donde diga
la variable de entorno `ROSETTA_CASES`. Si el fichero no esta, las pruebas fallan
diciendolo.
