# Rosetta: el contrato de contactos frente a JMAP y JSContact

Nota de diseño, del 2026-11-15. Compara el contrato que queremos para `contacts-rosetta` (el módulo de contactos que hoy es
`js/contacts`, pensado para tener debajo ficheros, SQL, CardDAV, LDAP, Odoo o Microsoft 365) con los estándares que ya existen:

- **JMAP for Contacts**, RFC 9610 (diciembre de 2024), sobre **JMAP**, RFC 8620: el protocolo, es decir, cómo se pregunta.
- **JSContact**, RFC 9553 (mayo de 2024), y su conversión con vCard, RFC 9555: el modelo, es decir, qué es una ficha.
- **JMAP Sharing**, RFC 9670: quién pregunta y qué puede hacer.

No cambia nada del código. Sirve para decidir antes de escribirlo.

## En una frase

El **contrato** (cómo se pregunta) ya está inventado y encaja casi punto por punto: conviene copiar la forma de JMAP en vez de
inventar otra. El **modelo** (qué es una ficha) encaja solo a medias: JSContact vale como formato de intercambio, pero le falta
justo lo que hace distinto a `js/contacts`, que son las pertenencias con rol, las fuentes y ser varias cosas a la vez.

## 1. El contrato, punto por punto

Los siete puntos son los que salieron al hablarlo. «Encaja» quiere decir que JMAP ya lo define y no hay nada que inventar.

| # | Lo que queremos | Lo que hay en JMAP | Veredicto |
|---|---|---|---|
| 1 | Leer una entrada por id | `ContactCard/get` con `ids`; `properties` elige qué campos vienen; lo que no existe vuelve en `notFound` | Encaja |
| 2 | Buscar por tipo, texto y relación, con límite | `ContactCard/query`: filtros `kind`, `text`, `name`, `email`, `phone`, `address`, `organization`, `note`, `hasMember`, fechas; se combinan con `AND`/`OR`/`NOT`; `limit`, `position`, `anchor`; devuelve ids | Encaja, con huecos (abajo) |
| 3 | Crear (el id lo puede poner el servidor), cambiar con versión, quitar | `ContactCard/set`: `create` con un id provisional que el servidor cambia por el suyo, `update` como parche por campo, `destroy`; `ifInState` rechaza si algo cambió | Encaja, con un matiz en la versión (abajo) |
| 4 | Relaciones como consulta; lo que un motor no sepa, declarado | `hasMember` da «a qué grupos pertenece X»; los miembros de un grupo se leen de su ficha. Lo no soportado se declara: errores `unsupportedFilter` y `unsupportedSort`, y un objeto de capacidades por cuenta | El mecanismo encaja; las relaciones con rol no existen |
| 5 | Avisar de lo cambiado, por id | `ContactCard/changes` desde un estado: `created`, `updated`, `destroyed`; si el servidor no sabe calcularlo, `cannotCalculateChanges` y el cliente relee todo | Encaja: es lo mismo que da `ChangeFeed` (`added`, `changed`, `removed`) |
| 6 | No dar por hecha una transacción de varias entradas | «Cada creación, modificación o borrado de un objeto es una unidad atómica»: unas pueden entrar y otras no, y ninguna queda a medias. No hay transacción de la petición entera | Encaja exactamente |
| 7 | Permisos: saber quién pregunta, y distinguir «no existe» de «no te dejan» | `Principal` es quien pregunta. Los derechos son por libreta: `mayRead`, `mayWrite`, `mayShare`, `mayDelete`. Al escribir, `notFound` y `forbidden` son errores distintos | Encaja a medias (abajo) |

### Los huecos del punto 2 (buscar)

JMAP no tiene filtro para tres cosas que hoy hacemos en memoria:

- **Por id en otro sistema** («la entrada cuyo id en Odoo es 373»). Hoy es `Sources.refsOf`. Es la consulta que más usa un
  sincronizador, y no existe.
- **Por rol dentro de un grupo** («los jefes de proyecto de este equipo»). No hay rol que filtrar.
- **Por cercanía** («sedes a menos de 500 m»). No hay nada geográfico.

Además `kind` es un solo valor, y una entrada nuestra puede ser persona y sede a la vez (`roles`).

### El matiz del punto 3 (versión)

En JMAP la versión es **de toda la colección**, no de cada ficha: `ifInState` falla si cambió *cualquier* contacto. Lo compensa
que un cambio es un parche por campo, así que dos personas que tocan campos distintos de la misma ficha no se pisan.

Los otros motores lo hacen al revés: CardDAV da una versión por ficha (ETag) y Odoo una fecha por registro (`write_date`), pero
escriben la ficha entera. El contrato tiene que admitir las dos formas: el adaptador dice qué granularidad tiene.

### El punto 7 (permisos), con más detalle

- Los derechos son **por libreta** (`AddressBook`), no por ficha ni por campo. Lo que apuntamos («por entrada y quizá por campo»)
  va más allá del estándar.
- Compartir es un mapa de la libreta: a quién y con qué derechos (`shareWith`). Nadie puede dar un derecho que no tiene.
- Al **leer**, los RFC no dicen qué pasa con una ficha que existe y no te dejan ver: ni si va a `notFound` ni si es un error. Es
  justo la distinción que pedimos, y está sin definir. Lo normal en seguridad es contestar «no existe» para no revelar que está.

## 2. El modelo: una entrada nuestra frente a una ficha de JSContact

| Lo nuestro (`OrganizationsEntry`) | JSContact (`Card`) | Veredicto |
|---|---|---|
| `id` | `uid` (el mismo en todos los sistemas) y, en JMAP, además un `id` del servidor | Encaja: el nuestro es el `uid`, y el de cada servidor va en `sources` |
| `roles`: persona, organización, equipo, sede, y varias a la vez | `kind`: `individual`, `org`, `group`, `location`, `device`, `application`; uno solo | No encaja del todo: varias a la vez no existe |
| `name` + `familyName` | `name` con componentes (`given`, `surname`...) o `full` | Encaja |
| `telephone`, `email`, `url`: listas de `{value, type}`, el primero es el principal | `phones`, `emails`, `links`: mapas con `contexts` (`work`, `private`) y `pref` (1 = preferido) | Encaja; cambia la forma (lista con orden frente a mapa con preferencia) |
| `address` con las partes de schema.org | `addresses` con componentes (`locality`, `postcode`, `region`...) o `full` | Encaja |
| `lat`, `lon` (números) | `addresses[].coordinates`, un texto `geo:41.5,2.1` | Encaja; las coordenadas son de una dirección, no de la ficha |
| `additionalProperty`: campo = valor; `keywords` | `keywords` existe; lo demás, propiedades de fabricante | A medias |
| `color` | No existe | Propiedad de fabricante |
| `sources`: lo que dijo cada proveedor, con su id allí | No existe. Lo más cercano es `directories` (una dirección dentro de un directorio) | **No encaja**: es lo más nuestro |
| `Membership`: miembro, grupo, `roleName`, `position` | `members` (solo en fichas `group`: una lista de `uid`, sin rol ni orden); `organizations` y `titles` (el nombre de la empresa y del cargo, como texto, no como referencia); `relatedTo` (amigo, hijo, colega...; no hay «miembro de») | **No encaja**: no hay forma estándar de decir «X es miembro de Y con rol Z» |
| Herencia hacia arriba (`valueUp`: el teléfono de Ventas es el de la empresa) | No existe | Es comportamiento, no dato: se queda en nuestro lado |
| Fechas de alta y de cambio | `created`, `updated` | No las llevamos; convendría |
| Idiomas | `localizations`: parches por idioma | No lo llevamos; no hace falta ahora |

### Cómo se extiende JSContact

Lo que no está en el estándar se nombra con un dominio propio delante: `ejemplo.com:sources`. Quien no lo entienda **tiene que
conservarlo**, no borrarlo ni rechazarlo. Con vCard pasa algo parecido: lo que no tiene sitio viaja en `vCardProps`. Así que
`sources`, `color` y los roles pueden ir dentro de una ficha estándar sin romper a nadie.

Hace falta un dominio que controles tú para ese prefijo. Es una decisión pendiente.

## 3. Lo que tiene el estándar y nosotros no

- **Libretas** (`AddressBook`): una ficha está en una o varias. Hoy tenemos una sola colección. Es donde cuelgan los permisos,
  así que para la app de servidor hacen falta.
- **Parches por campo** al cambiar. Hoy `updateMaster` recibe una función que cambia la lista entera.
- **Paginación** de las búsquedas (`position`, `anchor`, `limit`, `total`). Hoy se trae el maestro entero: 61 llamadas a
  `getMaster` en el código propio, 11 de ellas con `find` o `filter` en la misma línea.
- **Estado** de la colección como texto, para preguntar «qué cambió desde entonces». `ChangeFeed` avisa en vivo, pero no sabe
  contestar a quien estuvo desconectado.
- **Límites y capacidades declarados** por cuenta.

## 4. Lo que tenemos nosotros y el estándar no

- **Pertenencias con rol y posición**, guardadas una vez y leídas en los dos sentidos.
- **Fuentes**: de dónde salió cada dato y con qué id. Es la base para sincronizar sin duplicar.
- **Una entrada con varios roles.**
- **Referencias con borrado en cascada y chincheta** (`References`).

Las dos primeras son justo lo que necesita un sincronizador entre Thunderbird, Odoo y Microsoft 365. Es el valor propio del módulo.

## 5. Propuesta

1. **Copiar los verbos de JMAP** como contrato: `get`, `query`, `set`, `changes`, con sus mismos nombres de argumentos y de
   errores (`notFound`, `forbidden`, `stateMismatch`, `unsupportedFilter`, `cannotCalculateChanges`). No hace falta hablar JMAP
   por la red: es la forma de la interfaz en JavaScript y en Python. El día que haya un servidor JMAP, su adaptador es casi vacío.
2. **Las pertenencias, como un tipo más** con esos mismos cuatro verbos (`Membership/get`, `Membership/query`...). JMAP está
   pensado para añadir tipos; no hay que forzarlas dentro de la ficha.
3. **JSContact como formato de intercambio**, no como forma de guardar. La entrada sigue siendo la nuestra por dentro; hay una
   traducción a JSContact y otra desde él, igual que hoy la hay con vCard. Lo propio viaja con prefijo de fabricante.
4. **Tres filtros propios** que el estándar no tiene: por id en otro sistema, por rol y por cercanía. Un adaptador que no sepa
   hacer uno contesta `unsupportedFilter` y el núcleo lo hace en memoria, o lo dice.
5. **Permisos por libreta primero**, como el estándar. Por ficha y por campo, después y solo si hace falta de verdad.
6. **Leer lo que no te dejan ver contesta «no existe»**, y el contrato lo dice por escrito, porque el estándar no lo dice.

### Orden de trabajo que sale de aquí

1. Escribir la interfaz (los cuatro verbos, para entradas y para pertenencias) y el adaptador de ficheros debajo, sin migrar
   nada guardado.
2. Pasar las 61 llamadas a `getMaster` a consultas, empezando por las 11 que ya filtran.
3. Traducción entrada ↔ JSContact, con pruebas de ida y vuelta.
4. Segundo adaptador (el que más enseñe: CardDAV o Odoo), con las mismas pruebas de contrato que el de ficheros.

## 6. Decisiones que son tuyas

1. ~~¿Verbos de JMAP tal cual, o solo inspirados?~~ **Resuelto (2026-11-15): tal cual.** «Si ya está inventado, mejor
   aprovecharlo». Hecho el primer paso: `ListStore` (los cuatro verbos sobre una lista), `Filter`, `Patch`, `Conditions` y
   `StoreError`. Segundo paso, hecho: `Repository.storeOf('entries')` da ese almacén sobre el mismo fichero y la misma cola, y
   preguntan por él las llamadas de la aplicación que traían un maestro entero para buscar una cosa. Las de las libs,
   también (cuarto paso): su repositorio tiene `storeOf(kind)`, una clase de entradas es una parte del almacén (`ViewStore`) y
   cualquier repositorio lo cumple con una línea (`MasterStore.of`). Lo que trabaja sobre un maestro entero sigue leyéndolo entero. Tercer paso, hecho: `JSContact`
   traduce una entrada a una ficha y al revés sin perder nada en ningún sentido (lo que la ficha no sabe decir viaja con el
   prefijo; lo que la entrada no sabe decir se queda guardado en ella y vuelve).
2. ~~¿Un id o dos?~~ **Resuelto: ya está en `Sources`.** JSContact separa el `uid` (el mismo en todas partes) del `id` de cada
   servidor. Aquí el `id` de la entrada hace de `uid`, y el id que le da cada sistema es una fuente: `{ provider: 'odoo', ref: '373' }`.
   Cada adaptador es un proveedor más. Sirve para cualquier número de sistemas a la vez, que es más de lo que da el estándar.
3. ~~¿Qué es un equipo en JSContact?~~ **Resuelto (2026-11-15): un equipo es un `group` y la organización de la que cuelga, la `org`.** Una persona es
   `individual` y una sede, `location` (`KIND_OF_ROLE`, en `Conditions.js`).
4. **El dominio del prefijo de fabricante.** Sigue abierta, pero ya no estorba: `JSContact` lo recibe al crearse (`vendor`) y
   no lleva ninguno puesto. Hará falta el día que una ficha salga de casa.
5. **¿Libretas ya, o cuando llegue la app de servidor?** Una aplicación que solo lee no las necesita.

## 6b. Qué es Rosetta (hablado el 2026-11-15)

**Rosetta es casi solo un contrato.** Tres cosas pequeñas, y lo demás son plugins que viven fuera:

1. **El contrato**: los cuatro verbos, sus respuestas y sus errores.
2. **El modelo de una entrada** y el formato en que viaja (JSContact, con las fuentes para los ids de fuera).
3. **Las pruebas de cumplimiento**: lo que se le pasa a un plugin para saber si cumple.

Más un plugin de referencia (el de listas: memoria o ficheros), para probar sin nada instalado.

**El contrato no es de un lenguaje.** Es la interfaz y el intercambio de datos; que debajo haya JavaScript o Python da igual.
Por eso las pruebas de cumplimiento tienen que ser datos (pregunta y respuesta esperada), no código de un lenguaje.

**El id de un `create` (decidido el 2026-11-15, una diferencia consciente con RFC 8620).** En JMAP la clave de `create` es un id provisional
que el servidor cambia por el suyo, y un objeto no trae `id`. Aquí un almacén PUEDE aceptar el `id` que trae el objeto (el de listas lo hace, y lo
creado sin `id` recibe uno); el que tiene los ids de su motor (Odoo, LDAP) puede ignorarlo o rechazarlo. Nadie puede contar con él: quien crea usa
siempre el id que vuelve en `created`. Las pruebas de cumplimiento que necesitan aceptarlo van marcadas `optional: clientId`.

Las pruebas ya existen: `spec/compliance/cases.json` (los casos, como datos), `spec/compliance/README.md` (como se leen, para escribir otro lector en otro lenguaje) y `Compliance.js` (el lector en JavaScript, en `js/contacts/compliance/`, que `js/contacts/test/Compliance.test.js` pasa a `ListStore`, `MasterStore` y `ViewStore`).

**El usuario (2026-11-15).** Una persona que puede entrar en algún sitio es una entrada con un rol más, `user` (la clase `users`), y dos campos con el nombre de SCIM (RFC 7643): `userName` (obligatorio, único entre los usuarios sin contar mayúsculas ni espacios) y `active` (sin decirlo, activo). Siempre es también `person`, y sin el rol `user` la entrada no guarda ninguno de los dos. No hay contraseña ni nada secreto en la entrada, ni se exporta a vCard; en JSContact viajan con el prefijo del que lo use, que el estándar no tiene una propiedad para la cuenta de este sistema (`onlineServices` es para las de otros).

**El editor de usuarios (2026-11-15).** Existe en la pantalla de usuarios de quien use la libreria, y no es un editor nuevo: junta el `EntryEditor` de la clase `users`, los grupos de `MembersView` y una línea con los grupos de verdad (`memberDeep`). La contraseña no es de este modelo: la pantalla solo ofrece cambiarla si la aplicación le da un puerto `passwords.set(userId, password)`, y la contraseña es un argumento de esa llamada, sin pasar por ningún editor ni almacén.

**Los grupos son jerárquicos (2026-11-15).** Ana está en Ventas y Ventas en Tomates SA; las pertenencias lo dicen una vez cada una, del miembro a su grupo. El contrato lo pregunta en UNA consulta, por toda la cadena, para que un plugin con motor (LDAP, SQL) conteste con el suyo y el de listas lo haga recorriendo la lista: `memberDeep: id` (las de `id` y las de cada grupo en el que está, subiendo todos los niveles: «¿en qué grupos está Ana, pasando por todos?») y `memberOfDeep: id` (las que entran en `id` y en todo lo que cuelga de él: «todo lo de la empresa»). No siguen las pertenencias que solo dicen en qué participa algo (`isLoose`), un círculo no las repite, y `MembershipEditor` no deja cerrar uno. Son condiciones que miran la lista entera (`Filter.Whole`); el recorrido está en `Membership.reach`.

**Duplicados (2026-11-17).** Buscar entradas repetidas es un plugin (`Duplicates`, en `js/contacts/`): lee entradas y pertenencias y propone grupos; fundirlos es el `merge` del editor que ya existía, y el contrato no cambia. Solo se funden solas dos cosas: la misma fuente (`provider` y `ref` iguales) y lo idéntico en todo, pertenencias incluidas (como conjuntos de grupo y rol, sin contar ids, `pref` ni `position`). Todo lo demás (mismo nombre, mismo teléfono o correo) se propone y lo decide una persona: un mismo nombre nunca basta. Sin versión Python por ahora.

**Tres caras de las mismas entradas:**

| Cara | Qué pide | Estado |
|---|---|---|
| La ficha (vCard, contactos de correo) | El modelo y los traductores | Hecho |
| La estructura (grupos, organizaciones, quién está dónde) | Las pertenencias, preguntables | Hecho en el modelo; por el contrato, a medias |
| El directorio (LDAP: usuarios, grupos, permisos) | Cuentas, grupos y permisos | Sin empezar |

**Tres tipos de plugin**, que no se fuerzan a una sola interfaz:

- los que **guardan** (ficheros, SQL, CardDAV, LDAP, Odoo, 365): cumplen el contrato entero;
- los que **traducen** una ficha (vCard, JSContact): solo convierten;
- los que **traen** datos (motores deportivos, la extensión): leen de fuera y escriben por el contrato.

**El directorio ya tiene quien lo pida: una aplicación de servidor** (Python y React). Hoy resuelve sola usuarios y permisos, con
tres modos (sin usuarios, tabla propia, LDAP) y una escala de papeles. El reparto:

- **Comprobar la contraseña** no es de Rosetta: lo hace el LDAP o quien lleve el inicio de sesión. Rosetta no guarda ni ve contraseñas.
- **Qué usuarios hay y en qué grupos están** sí: un usuario es una persona con cuenta y un grupo es un grupo con sus pertenencias.
- **Qué puede hacer cada grupo** es de cada aplicación (su escala de papeles); Rosetta dice quién está en qué grupo.
- **Quién puede ver o cambiar una libreta de contactos** sí es de Rosetta: la parte de compartir de JMAP (sección 1, punto 7).

El editor de usuarios, con sus papeles y permisos, es una pieza de JavaScript que se acopla a cualquier aplicación, como el
de entradas y el de pertenencias.

Con esto la decisión 5 cambia: el directorio no es para más adelante.

## 7. Lo que se ha leído y lo que no

Leído entero: RFC 9610, RFC 9670 y RFC 9555. De RFC 8620, las secciones de los métodos (`get`, `set`, `changes`, `query`,
`copy`) y los errores; **no** la sección 7 (avisos en vivo), que aquí va de resumen. De RFC 9553, hasta la sección 3.5.2; no
los registros de IANA ni la sección de seguridad.

No se ha comprobado qué servidores implementan JMAP for Contacts hoy (los RFC no nombran ninguno), ni cómo se comporta cada
motor real (CardDAV, LDAP, Odoo, Microsoft Graph) frente a estos cuatro verbos: eso es el paso siguiente, y habrá que leer la
documentación de cada uno antes de escribir su adaptador.
