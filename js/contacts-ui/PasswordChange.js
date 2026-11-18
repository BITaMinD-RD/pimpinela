// @ts-check

// Cambiar la contraseña de un usuario: comprueba lo que se escribe y se lo pasa a quien la guarda (el puerto `passwords`, de la aplicacion). La contraseña
// solo existe como argumento de estas llamadas: no se guarda en ningun campo, ni se escribe en ningun registro, ni vuelve en lo que se contesta.

export class PasswordChange {
    /** Los textos de lo que puede ir mal antes de llamar al puerto */
    static MESSAGES = { empty: 'Escribe la contraseña nueva.', different: 'Las dos contraseñas no son iguales.', failed: 'No se ha podido cambiar la contraseña.' };

    /** @type {PasswordChange.Port} */
    #port;

    /** @param {PasswordChange.Port} port */
    constructor(port) {
        this.#port = port;
    }

    /**
     * @param {string} userId
     * @param {string} password
     * @param {string} again Lo mismo, repetido
     * @returns {Promise<string | null>} Lo que ha ido mal, o nada si se cambio: el mensaje del puerto si lo rechaza
     */
    async apply(userId, password, again) {
        if (!password) return PasswordChange.MESSAGES.empty;
        if (password !== again) return PasswordChange.MESSAGES.different;
        try {
            await this.#port.set(userId, password);
            return null;
        } catch (error) {
            return /** @type {Error} */ (error)?.message || PasswordChange.MESSAGES.failed;
        }
    }
}

/**
 * @typedef {object} PasswordChange.Port Quien guarda las contraseñas, que esta libreria no sabe donde ni como
 * @property {(userId: string, password: string) => Promise<void>} set Rechaza con un error si no puede; su mensaje es lo que se le dice a quien lo pide
 */
