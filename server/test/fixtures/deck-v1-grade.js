// Cópia congelada de server/web/app.js (7ea1c49): não editar; é a referência do deck-v1-literal.test.js
// (isSliderKey, spanOf, coveredIndexes, placeKey e renderGrid da V1; o teste roda este arquivo em vm com NO_GRID)

function isSliderKey(cfg) {
    return !!(cfg.isSlider || (cfg.actionId && (cfg.actionId.startsWith('vol_slider:') || cfg.actionId === 'spotify:mixer')));
}

function spanOf(cfg, cols = gridCols, rows = gridRows) {
    if (!cfg) return { cols: 1, rows: 1 };
    let c = Math.max(1, parseInt(cfg.colSpan, 10) || 1);
    let r = Math.max(1, parseInt(cfg.rowSpan, 10) || (cfg.tall && isSliderKey(cfg) ? 2 : 1));
    const col = cfg.index % cols;
    const row = Math.floor(cfg.index / cols);
    c = Math.min(c, cols - col);
    r = Math.min(r, rows - row);
    return { cols: c, rows: r };
}

function coveredIndexes() {
    const covered = new Set();
    for (const k of keysData) {
        const sp = spanOf(k);
        if (sp.cols === 1 && sp.rows === 1) continue;
        const col = k.index % gridCols, row = Math.floor(k.index / gridCols);
        for (let r = 0; r < sp.rows; r++) for (let c = 0; c < sp.cols; c++) {
            if (r || c) covered.add((row + r) * gridCols + col + c);
        }
    }
    return covered;
}

function placeKey(el, index, sp, cols, rows, gap) {
    const col = index % cols;
    const row = Math.floor(index / cols);
    if (!NO_GRID) {
        el.style.gridColumn = `${col + 1} / span ${sp.cols}`;
        el.style.gridRow = `${row + 1} / span ${sp.rows}`;
        return;
    }
    const cw = `(100% - ${(cols - 1) * gap}px) / ${cols}`; // largura de uma célula
    const rh = `(100% - ${(rows - 1) * gap}px) / ${rows}`;
    el.style.left = `calc(${cw} * ${col} + ${col * gap}px)`;
    el.style.top = `calc(${rh} * ${row} + ${row * gap}px)`;
    el.style.width = `calc(${cw} * ${sp.cols} + ${(sp.cols - 1) * gap}px)`;
    el.style.height = `calc(${rh} * ${sp.rows} + ${(sp.rows - 1) * gap}px)`;
}

function renderGrid(rows = 3, cols = 5) {
    cancelAllDrags();
    gridEl.innerHTML = '';
    gridRows = rows;
    gridCols = cols;
    const total = rows * cols;
    const covered = coveredIndexes();
    const gap = gridGapPx();
    for (let i = 0; i < total; i++) {
        if (covered.has(i)) continue;
        const keyConfig = keysData.find(k => k.index === i) || { index: i, title: '' };
        const el = createKeyElement(keyConfig);
        // Posição explícita: teclas maiores ocupam várias células sem deslocar as demais
        const sp = spanOf(keyConfig);
        placeKey(el, i, sp, cols, rows, gap);
        if (sp.cols > 1 || sp.rows > 1) el.classList.add('key-span');
        gridEl.appendChild(el);
    }
    requestAnimationFrame(fitAllIcons);
}
