/**
 * Corta updateKey repetido: o mesmo conteúdo para a mesma tecla do mesmo perfil não é reenviado. A RAM, o uso de IA e a
 * sala de voz repetem o mesmo valor várias vezes seguidas, e cada envio refaz o desenho da tecla nos tablets.
 * O servidor esquece tudo quando um cliente conecta (ele recebe o perfil inteiro), esquece um perfil quando o reenvia e
 * esquece uma tecla de fader quando um cliente a pinta com um valor que o último envio não mostra (clientPainted).
 */
class KeyUpdateCache {
    constructor() {
        this.last = new Map();
    }

    /** true se o conteúdo é novo para a tecla (e passa a ser o último enviado). */
    shouldSend(profileId, keyIndex, key) {
        let body;
        try { body = JSON.stringify(key); } catch (e) { return true; }
        const id = `${profileId}#${keyIndex}`;
        if (this.last.get(id) === body) return false;
        this.last.set(id, body);
        return true;
    }

    /**
     * Um cliente mudou o desenho da tecla por conta própria (o deck pinta o fader sob o dedo antes da resposta). Se o
     * último conteúdo enviado não mostra exatamente `shown`, a tecla é esquecida e o próximo updateKey dela sai mesmo
     * igual ao anterior: é essa resposta que corrige o cliente quando o servidor não aceita o valor pintado.
     */
    clientPainted(profileId, keyIndex, shown) {
        const id = `${profileId}#${keyIndex}`;
        const body = this.last.get(id);
        if (body === undefined) return;
        let last = null;
        try { last = JSON.parse(body); } catch (e) { /* ilegível: esquece */ }
        const same = !!last && typeof last === 'object' && Object.keys(shown).every((f) => last[f] === shown[f]);
        if (!same) this.last.delete(id);
    }

    /** Esquece um perfil (reenviado inteiro) ou, sem argumento, tudo (cliente novo). */
    reset(profileId) {
        if (profileId === undefined) { this.last.clear(); return; }
        const prefix = `${profileId}#`;
        for (const id of [...this.last.keys()]) if (id.startsWith(prefix)) this.last.delete(id);
    }
}

module.exports = { KeyUpdateCache };
