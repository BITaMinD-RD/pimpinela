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

Recien creado. Lo primero: `get` y `query` en Python sobre una lista, pasando
los casos de lectura.
