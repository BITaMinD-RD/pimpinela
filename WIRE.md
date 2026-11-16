# El cable de Rosetta (JMAP sobre HTTP)

Un almacen de Rosetta contesta cuatro verbos: `get`, `query`, `set` y `changes`, con la forma de JMAP (RFC 8620).
Este fichero dice como viajan por HTTP, en JSON, para que un cliente (en el navegador, en JavaScript) y un servidor
(`rosetta/wire.py`, en Python) hablen sin mas papeles. Lo que significa cada verbo y cada campo (condiciones, orden,
errores de cada verbo) es el contrato de `main/lib/contacts/ROSETTA.md`; aqui solo el sobre.

## Lo que pone la aplicacion y no Rosetta

- **La direccion** (por ejemplo `POST /admin/directory`) y como se autentica quien llama.
- **El nombre de la capacidad** (`using`): una cadena que la aplicacion declara una vez y acepta; Rosetta no la fija.
  En los ejemplos, `urn:example:rosetta`.
- **Los tipos** (`entries`, `memberships`, o los que la aplicacion sirva): el nombre con que pasa cada almacen.
- **Las reglas** de quien puede tocar que (`guard`): ver "Vetar una llamada".

## HTTP

- Un solo punto: `POST <direccion>`, cuerpo `application/json`, UTF-8, un pedido.
- Contesta **200** con `application/json` y `{"methodResponses": [...]}`. Un fallo de una llamada tambien es 200
  (va dentro, en su `error`). Que el cliente no tenga permiso es del HTTP de la aplicacion (401, 403), antes del sobre.
- Un fallo de todo el pedido es **400** con `application/problem+json` (RFC 7807): ver "Fallos del pedido".
- Un fallo que no es de Rosetta ni del permiso (un error del servidor) es un 500 normal; el cliente lo trata como fallo de red.

## El pedido

```json
{
  "using": ["urn:example:rosetta"],
  "methodCalls": [
    ["entries/query", {"filter": {"userName": "ana"}}, "c1"],
    ["entries/get", {"ids": ["u1"], "properties": ["userName"]}, "c2"]
  ]
}
```

- `using`: lista no vacia de textos; cada uno tiene que ser una capacidad que la aplicacion acepta.
- `methodCalls`: lista (puede ir vacia) de llamadas `[nombre, argumentos, idDeLlamada]`:
  - `nombre`: `"<tipo>/<verbo>"`, el verbo uno de `get`, `query`, `set`, `changes`.
  - `argumentos`: un objeto (`{}` si no hay).
  - `idDeLlamada`: un texto que elige el cliente; la respuesta lo devuelve para casarlas (no hace falta que sea unico).
- Las llamadas se ejecutan **en orden**, cada una con lo que dejaron las anteriores (un `set` y luego un `get` ven el cambio).
  No hay transaccion entre llamadas: lo que una hizo no se deshace si falla la siguiente.

## La respuesta

```json
{
  "methodResponses": [
    ["entries/query", {"queryState": "2e46d73b:0", "canCalculateChanges": false, "position": 0, "ids": ["u1"]}, "c1"],
    ["entries/get", {"state": "2e46d73b:0", "list": [{"id": "u1", "userName": "ana"}], "notFound": []}, "c2"]
  ]
}
```

Una respuesta por llamada, **en el mismo orden**, con el mismo `idDeLlamada`. O es `["<tipo>/<verbo>", resultado, id]` o es
un error de esa llamada: `["error", {"type": "..."}, id]`. El resto de llamadas se ejecutan igual. No hay `sessionState`.

## Los cuatro verbos

El resultado es el del verbo (contrato). Ejemplos con un almacen `entries` inventado.

### `get`

```json
["entries/get", {"ids": ["u1", "zz"], "properties": ["userName"]}, "c1"]
```
```json
["entries/get", {"state": "2e46d73b:0", "list": [{"id": "u1", "userName": "ana"}], "notFound": ["zz"]}, "c1"]
```
Sin `ids`, todas. Sin `properties`, enteras (`id` siempre va).

### `query`

```json
["entries/query", {"filter": {"userName": "ana"}, "sort": [{"property": "userName", "isAscending": true}], "limit": 10, "calculateTotal": true}, "c1"]
```
```json
["entries/query", {"queryState": "2e46d73b:0", "canCalculateChanges": false, "position": 0, "ids": ["u1"], "total": 1}, "c1"]
```
Solo ids; se piden las entradas con un `get`. Tambien `position`, `anchor`, `anchorOffset`.

### `set`

```json
["entries/set", {
  "ifInState": "2e46d73b:0",
  "create": {"k1": {"roles": ["user"], "userName": "bo"}},
  "update": {"u1": {"name/full": "Ana B", "email": null}},
  "destroy": ["u9"]
}, "c1"]
```
```json
["entries/set", {
  "oldState": "2e46d73b:0",
  "created": {"k1": {"id": "f840cdd9-6d37-45e8-a2e2-4568a61bb697"}},
  "updated": {"u1": null},
  "destroyed": [],
  "notCreated": {},
  "notUpdated": {},
  "notDestroyed": {"u9": {"type": "notFound"}},
  "newState": "2e46d73b:2"
}, "c1"]
```
- `create`: `{claveDelCliente: objeto}`; en `created` la misma clave da el `id` que se uso: quien crea usa **ese**.
- `update`: `{id: parche}`; el parche es un `PatchObject` (clave = camino con `/`, valor = lo que queda, `null` quita el campo).
- `destroy`: lista de ids.
- Cada objeto va por su cuenta: el que no puede vuelve en `notCreated`, `notUpdated` o `notDestroyed` con `{"type": ..., "properties"?: [...], "description"?: "..."}`
  (`invalidProperties`, `notFound`, `invalidPatch`, `willDestroy`, `forbidden`...) y los demas entran. Es 200 y no un `error`.
- `ifInState` distinto del estado actual: la llamada falla entera con `["error", {"type": "stateMismatch"}, id]`.

### `changes`

```json
["entries/changes", {"sinceState": "2e46d73b:0", "maxChanges": 50}, "c1"]
```
```json
["entries/changes", {"oldState": "2e46d73b:0", "newState": "2e46d73b:2", "hasMoreChanges": false, "created": ["f840cdd9-..."], "updated": ["u1"], "destroyed": []}, "c1"]
```
Un `sinceState` que el almacen no puede calcular (de otra vez, por ejemplo) es `["error", {"type": "cannotCalculateChanges"}, id]`.

## Errores

### De una llamada (200, dentro de `methodResponses`)

`["error", {"type": "<tipo>"}, "<idDeLlamada>"]`. Los tipos son los de JMAP y los del contrato:

| `type` | cuando |
|---|---|
| `unknownMethod` | el tipo no existe, el verbo no es uno de los cuatro, el nombre no es `tipo/verbo`, o ese almacen no tiene ese verbo (uno de solo lectura no tiene `set` ni `changes`) |
| `invalidArguments` | la llamada no es `[texto, objeto, texto]` (se contesta con el `idDeLlamada` si se puede leer y, si no, con `""`), o un argumento esta mal (`limit`...) |
| `forbidden` | la aplicacion veto la llamada (`guard`) |
| `stateMismatch`, `unsupportedFilter`, `unsupportedSort`, `anchorNotFound`, `cannotCalculateChanges`... | los del almacen |

Un fallo **de un objeto** dentro de un `set` no es esto: va en `notCreated`/`notUpdated`/`notDestroyed`.
`description` no se manda en los `error`: solo `type`.

Ejemplos:

```json
{"methodResponses": [
  ["error", {"type": "unsupportedFilter"}, "c1"],
  ["entries/get", {"state": "2e46d73b:0", "list": [], "notFound": []}, "c2"]
]}
```
```json
{"methodResponses": [["error", {"type": "unknownMethod"}, "c1"]]}
```

### Del pedido (400, `application/problem+json`)

Si el pedido entero no vale, no se ejecuta ninguna llamada y el cuerpo es un objeto de detalles del problema (RFC 7807) con el `type` de JMAP,
`status` 400 y, a veces, `detail` (texto para personas; no se depende de el):

| `type` | cuando |
|---|---|
| `urn:ietf:params:jmap:error:notJSON` | el cuerpo no es JSON valido (ni UTF-8) |
| `urn:ietf:params:jmap:error:notRequest` | es JSON pero no un pedido: no es un objeto, o `using` no es una lista no vacia de textos, o `methodCalls` no es una lista |
| `urn:ietf:params:jmap:error:unknownCapability` | algun texto de `using` no es una capacidad que la aplicacion acepta |

```json
{"type": "urn:ietf:params:jmap:error:unknownCapability", "status": 400, "detail": "not accepted: urn:other"}
```

## Vetar una llamada (`guard`)

La aplicacion puede dar `guard(tipo, verbo, argumentos) -> argumentos`. Se llama antes de cada llamada ya entendida (no para un metodo desconocido), con los
argumentos sin `accountId`. Puede devolverlos cambiados o lanzar `StoreError("forbidden")` (u otro tipo): esa llamada vuelve como error y las demas siguen.
Que reglas hay (no tocar a uno mismo, grupos fijos...) es de la aplicacion; Rosetta no sabe de ellas.

## Limites a proposito

- **Sin referencias a resultados** (`#ids`, `resultOf`): un argumento que empiece por `#` no se interpreta. Para encadenar, el cliente manda otro pedido.
- **Sin `accountId`**: si viene en los argumentos se ignora y no llega al almacen. La respuesta no lo lleva.
- **Sin `createdIds`**, ni `sessionState`, ni objeto de sesion (`/.well-known/jmap`), ni subida, bajada, `Foo/copy`, `queryChanges`, push ni eventos.
- Los valores que cruzan son JSON: nada mas.
- Contrasenas: **no pasan por aqui**. Ni en un objeto, ni en un parche, ni en un estado; las cambia quien tiene el puerto de contrasenas.

## Lado cliente en Python (pruebas)

`WireStore(send, tipo, capacidad)` (`rosetta/wire.py`) es un almacen que habla por el cable: `get`, `query`, `set` y `changes` arman un pedido de una
llamada con `idDeLlamada` `"0"`, lo mandan con `send(pedido) -> respuesta` y devuelven el resultado; un `error` es `StoreError(type)`. Los 95 casos de
cumplimiento pasan por el (almacen, `handle`, `WireStore`, con JSON de ida y vuelta). Un cliente de JavaScript hace lo mismo con `fetch`: igual
resultado, y `throw` de un error con `type` para un `error`; un 400 es un error de todo el pedido (con su `type` del cuerpo).

## Lado servidor en Python

    from rosetta import wire
    try:
        body = wire.handle(wire.loads(raw_body), {"entries": entries, "memberships": memberships}, {"urn:example:rosetta"}, guard)
    except wire.RequestError as error:
        status, body = 400, wire.problem_details(error)

`handle` es una funcion pura sobre JSON ya leido; `loads` pone el `notJSON`. Un error que no sea `StoreError` (un fallo de la aplicacion) sale tal cual de
`handle`: la capa HTTP lo vuelve en un 500.
