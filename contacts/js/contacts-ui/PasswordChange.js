// @ts-check

// Changing a user's password: it checks what is typed and hands it to whoever stores it (the `passwords` port, from the application). The password
// only exists as an argument of these calls: it is not kept in any field, not written to any record, and does not come back in what is answered.

export class PasswordChange {
    /** The texts for what can go wrong before calling the port */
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
     * @param {string} again The same, repeated
     * @returns {Promise<string | null>} What went wrong, or nothing if it was changed: the port's message if it rejects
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
 * @typedef {object} PasswordChange.Port Whoever stores the passwords, which this library does not know where or how
 * @property {(userId: string, password: string) => Promise<void>} set Rejects with an error if it cannot; its message is what is told to whoever asks
 */
