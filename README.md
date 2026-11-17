# contacts-rosetta

Rosetta es un contrato para hablar de contactos, organizaciones y directorio (usuarios y grupos) sin atarse a donde se guardan.
Tiene tres piezas:

- **El contrato**: los cuatro verbos de un almacen (`get`, `query`, `set`, `changes`, con la forma de JMAP, RFC 8620) y el
  modelo de la entrada (JSContact, RFC 9553, con pertenencias con rol y fuentes).
- **El modelo de intercambio**: como viaja eso por HTTP (el sobre de JMAP, los errores, los limites).
- **Los casos de cumplimiento**: preguntas y respuestas como datos, sin codigo. Quien los pasa todos cumple el contrato, este
  escrito en lo que este escrito.

Alrededor hay plugins que cumplen el contrato: unos **guardan** (ficheros, SQLite), otros **traducen** de otro sistema (LDAP,
despues CardDAV, Odoo, 365) y otros **traen** datos de fuera. Una aplicacion habla con el almacen y no sabe cual hay debajo.

El modelo completo (datos, contrato, editores, reparto de responsabilidades y lo que falta) esta explicado, en ingles, en [`spec/MODEL.md`](spec/MODEL.md).

## Los modulos

| carpeta | que es | lenguaje |
|---|---|---|
| [`spec/`](spec/) | el contrato escrito ([`ROSETTA.md`](spec/ROSETTA.md)), el cable ([`WIRE.md`](spec/WIRE.md)) y los casos ([`compliance/`](spec/compliance/): `cases.json` y como se leen). Es la fuente; no depende de ningun lenguaje | ninguno |
| [`python/`](python/) | el paquete `rosetta`: almacenes en lista y en SQLite, el cable, el inicio de sesion y el adaptador LDAP. Solo biblioteca estandar | Python >= 3.10 |
| [`js/contacts/`](js/contacts/) | el nucleo en JavaScript: almacenes, editores sin pantalla, el cable, JSContact y el lector de casos. Sin dependencias | ES modules |

## Pruebas

Cada modulo se prueba solo y lee los casos de `spec/compliance/cases.json` (o del fichero que diga `ROSETTA_CASES`).

    cd python && python3 -m unittest          # Python
    cd js/contacts && node --test test/*.test.js     # JavaScript

(`npm test` en `js/contacts/` hace lo mismo.) No hace falta red.

## Como lo trae una aplicacion

- **Python**: se instala desde su carpeta, sin bajar nada: `pip install /ruta/a/contacts-rosetta/python` (con `-e` sigue los
  cambios; sin red, anadir `--no-build-isolation`).
- **JavaScript**: la aplicacion lleva una **copia generada** del nucleo, no la edita. Un script de la aplicacion copia solo los
  fuentes de `js/contacts/` (sin pruebas ni casos) y escribe un `MANIFEST.json` con el commit del que sale y la huella de cada
  fichero; una prueba de la aplicacion falla si alguien toca la copia a mano. El script se niega a copiar de un repositorio con
  cambios sin guardar. El ejemplo es el script de una aplicacion que lo usa (`tools/vendor-rosetta.mjs`, que se comparte, no es parte de
  este repositorio todavia).

Se cambia aqui, se guarda aqui, y se vuelve a generar la copia.

## Reglas

- **Solo datos inventados.** Nada de datos, credenciales ni codigo de ninguna empresa en las pruebas, los casos ni los ejemplos.
- **Las contrasenas no son de Rosetta**: no se guardan en la entrada ni pasan por registros ni estados. Solo cruzan por el puerto
  de contrasenas hacia quien las comprueba o las cambia.
- Sin proveedores que pidan clave.
- Lo que cambia el contrato se cambia en `spec/` y en los dos modulos a la vez; los casos son la prueba de que siguen de acuerdo.

## Lo que todavia no esta

- **La pantalla**: el editor de usuarios y las vistas de contactos (necesitan librerias generales de interfaz que no estan aqui).
- **Los plugins de vCard y de mapa** (importar y exportar vCard, lugares de OpenStreetMap).
- **Una pagina de ejemplo** que junte las piezas.
- Los adaptadores de CardDAV, Odoo y Microsoft 365: solo se han pensado (ver `spec/ROSETTA.md`).

## Decisiones pendientes

- **El nombre de la capacidad del cable** (la cadena que va en `using`) lo declara cada aplicacion; el nombre propio de Rosetta
  (un URN de fabricante) es provisional y no hay dominio decidido.
- **No hay remoto todavia**: el repositorio es solo local; la direccion, el nombre publico y quien lo mantiene estan por decidir.
- Las del apartado 6 de [`spec/ROSETTA.md`](spec/ROSETTA.md).

## Licencia

GPL-3.0-or-later; el texto esta en [`LICENSE`](LICENSE).
