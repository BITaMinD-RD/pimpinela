"""Lo que se sabe de una entrada (OrganizationsEntry.js) y hace falta para buscar."""


def is_active(entry):
    """Sin decir nada, puede entrar: es el unico sitio de ese valor por defecto."""
    return entry.get("active") is not False


def account_key(user_name):
    """Con lo que se compara un nombre de usuario: sin espacios a los lados y sin mayusculas."""
    return "" if user_name is None else str(user_name).strip().lower()
