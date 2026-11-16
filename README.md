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

Los casos se buscan en `../main/lib/contacts/compliance/cases.json`, o donde diga
la variable de entorno `ROSETTA_CASES`. Si el fichero no esta, las pruebas fallan
diciendolo.
