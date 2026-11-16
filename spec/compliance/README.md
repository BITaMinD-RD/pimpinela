# Pruebas de cumplimiento del contrato

`cases.json` son datos, sin codigo: preguntas a un almacen y lo que tiene que contestar. Cualquier plugin, en el lenguaje que sea, cumple el contrato
(`ListStore.js`: `get`, `query`, `set`, `changes`, de JMAP, RFC 8620) si un lector de este fichero le pasa todos los casos y salen bien.
`Compliance.js` es el lector en JavaScript; otro lenguaje escribe el suyo con lo que sigue.

## El fichero

```
{ "looseRoles": [...], "datasets": { "entries": [...], "memberships": [...] },
  "cases": [ { "name", "conditions", "items", "steps": [...] } ] }
```

- `looseRoles`: los `roleName` de las pertenencias que solo dicen en que participa algo y no donde esta (`Membership.isLoose`). El almacen que prueba tiene
  que tratarlos asi: las condiciones `memberDeep` y `memberOfDeep` ni las devuelven ni siguen la cadena por ellas.
- `name`: lo que prueba el caso (en ingles). Sale en el informe.
- `optional` (opcional): el nombre de algo que un almacen puede no saber hacer, y que este caso necesita. Hoy solo `clientId`: aceptar el `id` que
  trae un objeto en `create`. El lector recibe la lista de lo opcional que sabe el almacen; si no la recibe, pasa todos los casos. Un caso con `optional`
  que el almacen no sabe no se pasa (ni cuenta como fallo).
- `conditions`: `entries` o `memberships`. Es el nombre de la tabla de condiciones de filtro que tiene que saber el almacen: las de `Conditions.js`
  (`ENTRY_CONDITIONS` o `MEMBERSHIP_CONDITIONS`). Cada plugin las implementa a su manera.
- `items`: con que objetos empieza el almacen, en ese orden: o una lista, o el nombre de un conjunto de `datasets`. Cada caso empieza con un almacen nuevo.
- `steps`: se hacen en orden; si uno falla, el caso falla.

## Un paso

```
{ "verb": "query", "args": { ... }, "expect": { ... }, "capture": { ... } }
```

- `verb`: `get`, `query`, `set` o `changes`; `args`: sus argumentos, tal cual (el objeto de JMAP, con `null` donde diga `null`).
- `expect` es una de estas tres:
  - `{ "response": X }`: la respuesta es exactamente X (objetos con las mismas claves, listas con los mismos elementos en el mismo orden).
  - `{ "contains": X }`: como `response`, pero en un objeto solo cuentan las claves que X dice; lo demas se ignora. Un `{}` quiere decir vacio.
    Las listas se comparan siempre enteras, y los objetos de dentro de una lista tambien.
  - `{ "error": "tipo" }`: el verbo falla con ese `type` (`stateMismatch`, `unsupportedFilter`, `anchorNotFound`...). Sin `error`, que falle es un fallo.
- Los errores de un objeto dentro de `set` no son esto: vuelven en la respuesta (`notCreated`, `notUpdated`, `notDestroyed`) y se miran con `contains`.

## Lo que el almacen inventa

Los estados (`state`, `newState`...) y los ids de lo que se crea sin id no se pueden escribir en el fichero. Hay tres piezas:

1. **Capturar**: `"capture": { "s0": "state" }` en un paso guarda, despues de comprobarlo, lo que hay en ese camino de la respuesta con ese nombre. El
   camino son claves separadas por puntos (`created.a.id`, `ids.0`). Si no hay nada ahi, el paso falla.
2. **Usar lo capturado**: `{ "$ref": "s0" }`, en cualquier sitio donde vaya un valor (en `args` o en `expect`, no en una clave), vale lo capturado.
3. **Distinto de lo capturado**: `{ "$differs": "s0" }`, solo en `expect`, vale cualquier texto que no sea lo capturado. Asi se dice que un estado ha cambiado.

Un nombre solo se puede usar en los pasos de despues de capturarlo, dentro del mismo caso.

## Lo que hay que respetar

- Sin `sort`, los ids salen en el orden en que estan guardados (el de `items`).
- En `changes`, los ids salen en el orden en que pasaron; con `maxChanges` se cuentan ids, no sucesos.
- Lo que no tiene el campo por el que se ordena va detras, en las dos direcciones.
- Un almacen PUEDE aceptar el `id` que trae un objeto en `create` (el de listas lo hace); el que pone los ids su motor (Odoo, LDAP) puede ignorarlo o
  rechazarlo. Quien crea usa siempre el id que vuelve en `created`: los casos que no son de `clientId` lo capturan y no cuentan con el que mandaron.
- Ordenar por un campo que el almacen no sabe ordenar es `unsupportedSort` (RFC 8620, 5.5): cual sabe es cosa suya (`Conditions.js`, `ENTRY_SORTS` y
  `MEMBERSHIP_SORTS`).
- Un id en `update` y en `destroy` del mismo `set`: el cambio no se hace y vuelve en `notUpdated` con `willDestroy`; el borrado se hace (RFC 8620, 5.3).
- Los errores de `set` que traen `description` (`invalidPatch`) se comparan solo por el `type`.
- `userName` se compara entero, sin mayusculas y sin espacios a los lados; `active` es booleano y una entrada que no lo dice cuenta como activa (`active: true` la encuentra). Las dos son de un usuario (`role: user`): para no mezclarlas con quien no lo es, se juntan con ese rol.
