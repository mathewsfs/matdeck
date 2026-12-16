// Cópia congelada do normalize da V1 (main f6d05f6): não editar; referência do faces-server.test.js
'use strict';
const LIMITS = { minRows: 1, maxRows: 5, minCols: 1, maxCols: 8 };

function normalize(id, data) {
        const preset = { ...(data || {}) };
        for (const f of ['builtin', 'editable', 'overridden', 'hidden']) delete preset[f]; // flags de leitura, não fazem parte do preset
        preset.id = id;
        preset.name = typeof preset.name === 'string' && preset.name.trim() ? preset.name.trim().slice(0, 60) : id;
        preset.rows = Math.min(LIMITS.maxRows, Math.max(LIMITS.minRows, parseInt(preset.rows, 10) || 3));
        preset.cols = Math.min(LIMITS.maxCols, Math.max(LIMITS.minCols, parseInt(preset.cols, 10) || 5));
        preset.showHardwareHud = preset.showHardwareHud !== false;
        if (!Array.isArray(preset.keys)) preset.keys = [];

        const totalKeys = preset.rows * preset.cols;
        const normalizedKeys = [];
        for (let i = 0; i < totalKeys; i++) {
            const existing = preset.keys.find(k => k && k.index === i);
            const key = existing ? { ...existing, index: i } : { index: i, title: '' };
            if (key.actionId != null && typeof key.actionId !== 'string') delete key.actionId;
            normalizedKeys.push(key);
        }
        preset.keys = normalizedKeys;
        return preset;
}

module.exports = { normalize, LIMITS };
