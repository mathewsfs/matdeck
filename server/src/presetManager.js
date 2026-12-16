const fs = require('fs');
const path = require('path');
const { dataDir } = require('./paths');
const EventEmitter = require('events');
const icons = require('./icons.json');
const { normalizeKeyExtras, normalizeAjuste, normalizeFora } = require('./docModel');

const LIMITS = { minRows: 1, maxRows: 5, minCols: 1, maxCols: 8 };
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,40}$/;

class PresetManager extends EventEmitter {
    constructor(dataPath, reservedIds = []) {
        super();
        this.dataPath = dataPath || path.join(dataDir(), 'presets.json');
        this.reservedIds = new Set(reservedIds); // ids dos perfis embutidos (obs, discord...)
        this.presets = new Map();
        // Lápides: id excluído -> rev da exclusão. Ficam num arquivo ao lado, porque a V1 lê cada chave do presets.json como perfil
        this.revsPath = this.dataPath.replace(/(\.json)?$/, '.revs.json');
        this.deletedRevs = new Map();
        this.init();
    }

    init() {
        fs.mkdirSync(path.dirname(this.dataPath), { recursive: true });
        this.loadDeletedRevs();

        if (fs.existsSync(this.dataPath)) {
            try {
                const data = JSON.parse(fs.readFileSync(this.dataPath, 'utf8'));
                for (const key of Object.keys(data)) {
                    if (!this.acceptsStoredId(key)) continue; // lixo salvo por versões antigas (ou id que o arquivo não aceita)
                    this.presets.set(key, this.normalize(key, data[key]));
                }
            } catch (e) {
                // Não regravar por cima: o arquivo ilegível fica guardado para recuperação manual
                const backup = `${this.dataPath}.corrompido-${Date.now()}`;
                try { fs.renameSync(this.dataPath, backup); } catch (e2) { /* segue sem backup */ }
                console.error(`[PresetManager] ${path.basename(this.dataPath)} ilegível (${e.message}); guardado em ${backup}. Iniciando sem presets salvos.`);
                this.presets.clear();
                return;
            }
        }
        this.save();
    }

    /** Gancho do init(): id lido do arquivo que vira documento. Nos presets, tudo menos os embutidos; o FaceManager aceita
     *  só as faces. Roda dentro do construtor, então não pode depender de campo posto no construtor da subclasse. */
    acceptsStoredId(id) {
        return !this.reservedIds.has(id);
    }

    isReserved(id) {
        return this.reservedIds.has(id);
    }

    static isValidId(id) {
        return typeof id === 'string' && ID_PATTERN.test(id);
    }

    /** previous: o preset gravado, para a tecla que chega sem uid herdar o do mesmo índice (docModel.normalizeKeyExtras) */
    normalize(id, data, previous) {
        const preset = { ...(data || {}) };
        for (const f of ['builtin', 'editable', 'overridden', 'hidden']) delete preset[f]; // flags de leitura, não fazem parte do preset
        delete preset.baseRev; // baseRev (o rev que o gerenciador leu) é do pedido, não do preset: se fosse gravado, uma aba da V1 o ecoaria de volta
        preset.id = id;
        preset.name = typeof preset.name === 'string' && preset.name.trim() ? preset.name.trim().slice(0, 60) : id;
        preset.rows = Math.min(LIMITS.maxRows, Math.max(LIMITS.minRows, parseInt(preset.rows, 10) || 3));
        preset.cols = Math.min(LIMITS.maxCols, Math.max(LIMITS.minCols, parseInt(preset.cols, 10) || 5));
        preset.showHardwareHud = preset.showHardwareHud !== false;
        if (!Array.isArray(preset.keys)) preset.keys = [];
        // rev (número da gravação, dado pelo savePreset): só preserva inteiro >= 0; nunca cria o campo
        if ('rev' in preset && !(Number.isInteger(preset.rev) && preset.rev >= 0)) delete preset.rev;

        const totalKeys = preset.rows * preset.cols;
        const normalizedKeys = [];
        for (let i = 0; i < totalKeys; i++) {
            const existing = preset.keys.find(k => k && k.index === i);
            const key = existing ? { ...existing, index: i } : { index: i, title: '' };
            if (key.actionId != null && typeof key.actionId !== 'string') delete key.actionId;
            normalizedKeys.push(key);
        }
        preset.keys = normalizeKeyExtras(normalizedKeys, previous && previous.keys);
        if ('ajuste' in preset) {
            const ajuste = normalizeAjuste(preset.ajuste, preset.keys);
            if (ajuste === undefined) delete preset.ajuste;
            else preset.ajuste = ajuste;
        }
        if ('fora' in preset) {
            const fora = normalizeFora(preset.fora, preset.keys);
            if (fora === undefined) delete preset.fora;
            else preset.fora = fora;
        }
        return preset;
    }

    loadDeletedRevs() {
        if (!fs.existsSync(this.revsPath)) return;
        try {
            const data = JSON.parse(fs.readFileSync(this.revsPath, 'utf8'));
            if (!data || typeof data !== 'object' || Array.isArray(data)) return;
            for (const [id, rev] of Object.entries(data)) {
                if (PresetManager.isValidId(id) && Number.isInteger(rev) && rev > 0) this.deletedRevs.set(id, rev);
            }
        } catch (e) {
            // Ilegível: segue sem lápides (a próxima exclusão regrava o arquivo); os presets não dependem dele
            console.error(`[PresetManager] ${path.basename(this.revsPath)} ilegível (${e.message}); seguindo sem as lápides.`);
        }
    }

    saveDeletedRevs() {
        try {
            const tmp = `${this.revsPath}.tmp`;
            fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.deletedRevs), null, 2), 'utf8');
            fs.renameSync(tmp, this.revsPath);
        } catch (e) {
            console.error('[PresetManager] Erro ao gravar as lápides de rev:', e.message);
        }
    }

    /** rev atual do id: o do preset (0 se ele não tem); sem preset, o da exclusão (lápide), ou 0 se nunca foi gravado. */
    revOf(id) {
        const preset = this.presets.get(id);
        if (preset) return Number.isInteger(preset.rev) ? preset.rev : 0;
        return this.deletedRevs.get(id) || 0;
    }

    getAll() {
        const obj = {};
        for (const [id, preset] of this.presets.entries()) obj[id] = preset;
        return obj;
    }

    get(id) {
        return this.presets.get(id);
    }

    /**
     * Grava o preset com o rev seguinte ao atual (revOf: preset nunca gravado começa em 1; excluído continua da lápide).
     * Só o gerenciador da V2 manda baseRev (o rev que leu); baseRev inteiro menor que o atual = leu uma versão que já
     * mudou em outro lugar: recusa sem gravar, com o documento atual (null se o preset foi excluído) e o rev atual
     * (conflict). Sem baseRev, ou baseRev que não seja inteiro: aceito, como na V1. O rev do corpo é só eco do documento
     * lido (a aba da V1 o devolve como leu) e nunca conta.
     * @returns {{ ok: boolean, error?: string, conflict?: boolean, rev?: number, preset?: object|null }}
     */
    savePreset(id, presetData) {
        if (!PresetManager.isValidId(id)) {
            return { ok: false, error: 'ID inválido: use letras minúsculas, números, "-" ou "_"' };
        }
        if (this.isReserved(id)) {
            return { ok: false, error: `"${id}" é um perfil embutido. Duplique-o para editar.` };
        }
        const current = this.presets.get(id);
        const currentRev = this.revOf(id);
        if (presetData && Number.isInteger(presetData.baseRev) && presetData.baseRev < currentRev) {
            return { ok: false, conflict: true, error: 'Este perfil mudou em outro lugar.', rev: currentRev, preset: current || null };
        }
        const preset = this.normalize(id, presetData, current);
        preset.rev = currentRev + 1;
        this.presets.set(id, preset);
        this.save();
        if (this.deletedRevs.delete(id)) this.saveDeletedRevs(); // o preset voltou e o rev dele já continua da lápide
        this.emit('change', { type: 'save', id });
        return { ok: true, preset };
    }

    deletePreset(id) {
        if (this.isReserved(id)) {
            return { ok: false, error: `"${id}" é um perfil embutido e não pode ser excluído.` };
        }
        const rev = this.revOf(id);
        const deleted = this.presets.delete(id);
        if (deleted) {
            // Excluir (ou restaurar o layout padrão) conta como gravação: a cópia lida antes fica velha e quem gravar de
            // novo esse id continua daqui, em vez de voltar a 1. A lápide vai antes do presets.json (queda no meio = sobra
            // lápide de um preset que ainda existe, e ela é ignorada enquanto ele existir)
            this.deletedRevs.set(id, rev + 1);
            this.saveDeletedRevs();
            this.save();
            this.emit('change', { type: 'delete', id });
        }
        return { ok: deleted, error: deleted ? undefined : 'Preset não encontrado' };
    }

    save() {
        try {
            // Arquivo temporário + rename: queda no meio da gravação não deixa o presets.json pela metade
            const tmp = `${this.dataPath}.tmp`;
            fs.writeFileSync(tmp, JSON.stringify(this.getAll(), null, 2), 'utf8');
            fs.renameSync(tmp, this.dataPath);
        } catch (e) {
            console.error('[PresetManager] Erro ao gravar presets.json:', e.message);
        }
    }
}

PresetManager.LIMITS = LIMITS; // o FaceManager prende a grade da larga aos mesmos limites

module.exports = PresetManager;
