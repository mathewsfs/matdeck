// Teclas que piscam por causa do servidor:
//  F6  cor de alerta com histerese: a RAM em 85-86% (ou a temperatura em 74-75 °C) virava de cor a cada segundo; agora
//      liga no limite e só desliga alguns pontos abaixo; o realce por uso (stats:cpu, stats:gpu, "> 80%") também, para o
//      anel de destaque não piscar com o uso parado em 80-81%
//  F2 updateKey idêntico ao último enviado para a mesma tecla não é reenviado (cada envio refaz o desenho no tablet);
//      o cache é esquecido quando um cliente conecta e quando o perfil inteiro é reenviado
// Uso: node stat-hysteresis.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const SRC = path.join(__dirname, '..', '..', 'src');
const src = fs.readFileSync(path.join(SRC, 'index.js'), 'utf8');
const grabMethod = (sig) => { const i = src.indexOf(sig); if (i < 0) return null; let depth = 0; for (let k = src.indexOf('{', i); k < src.length; k++) { if (src[k] === '{') depth++; else if (src[k] === '}') { depth--; if (!depth) return src.slice(i, k + 1); } } return null; };

// --- F6: histerese pura
const hotSrc = grabMethod('static hotFlags(');
check('MatDeckServer.hotFlags existe', !!hotSrc);
if (hotSrc) {
    const Srv = vm.runInNewContext(`class MatDeckServer {\n${hotSrc}\n}\nMatDeckServer`, {});
    const seq = (field, values) => { let prev = null; return values.map((v) => { const st = field === 'ram' ? { ram: { percent: v } } : { [field]: { temp: v } }; prev = Srv.hotFlags(prev, st); return prev[field]; }); };
    const ram = seq('ram', [80, 86, 85, 84, 83, 86, 82, 85, 86]);
    check('RAM: liga em 86%, segue ligada em 85-83%, desliga em 82%, só volta em 86%', JSON.stringify(ram) === JSON.stringify([false, true, true, true, true, true, false, false, true]), ram);
    const flip = seq('ram', [86, 85, 86, 85, 86, 85, 86, 85]);
    check('RAM oscilando entre 85 e 86%: a cor vira uma vez só', flip.filter((v, i) => i && v !== flip[i - 1]).length === 0 && flip[0] === true, flip);
    const cpu = seq('cpu', [70, 75, 74, 73, 72, 74, 75]);
    check('CPU: liga em 75 °C, segue até 73 °C, desliga em 72 °C, volta em 75 °C', JSON.stringify(cpu) === JSON.stringify([false, true, true, true, false, false, true]), cpu);
    const gpu = seq('gpu', [null, 80, null]);
    check('GPU sem temperatura: não fica quente', gpu[0] === false && gpu[1] === true && gpu[2] === false, gpu);

    // Realce por uso (stats:cpu, stats:gpu): a regra crua era "uso > 80%" (liga em 81%, o uso é inteiro); com a histerese
    // liga nos mesmos 81% e só desliga em 77%
    const useq = (field, values) => { let prev = null; return values.map((v) => { prev = Srv.hotFlags(prev, { [field]: { usage: v } }); return prev[`${field}Usage`]; }); };
    const cpuUse = useq('cpu', [70, 80, 81, 80, 79, 78, 77, 80, 81]);
    check('uso de CPU: liga em 81% (como "> 80"), segue ligado em 80-78%, desliga em 77%, só volta em 81%', JSON.stringify(cpuUse) === JSON.stringify([false, false, true, true, true, true, false, false, true]), cpuUse);
    const useFlip = useq('cpu', [81, 80, 81, 80, 81, 80, 81, 80]);
    check('uso de CPU oscilando entre 80 e 81%: o realce liga uma vez só', useFlip.every((v) => v === true), useFlip);
    const gpuUse = useq('gpu', [null, 85, 78, 77, null]);
    check('uso de GPU: mesma faixa (81/77); sem uso exposto (null) não realça', JSON.stringify(gpuUse) === JSON.stringify([false, true, true, false, false]), gpuUse);
}

// --- F6: statUpdateFor usa as marcas com histerese quando o servidor as calculou
{
    const parts = ['static fmtTemp(', 'static fmtRate(', 'static isHot(', 'statUpdateFor(actionId, stats, forFace = false) {'].map(grabMethod);
    const Srv = vm.runInNewContext(`class MatDeckServer {\n${parts.join('\n')}\n}\nMatDeckServer`, {});
    const srv = new Srv();
    const base = { cpu: { usage: 10, temp: 73, cores: [] }, gpu: { available: true, usage: 20, temp: 73 }, ram: { percent: 84, usedGB: '26.0', totalGB: '31.0', freeGB: '5.0' }, history: {} };
    const RED = '#EF4444';
    let k = srv.statUpdateFor('stats:ram', { ...base, hot: { cpu: false, gpu: false, ram: true } });
    check('RAM em 84% ainda quente pela histerese: vermelha e com realce', k.statColor === RED && k.active === true, k);
    k = srv.statUpdateFor('stats:ram', { ...base, ram: { ...base.ram, percent: 86 }, hot: { cpu: false, gpu: false, ram: false } });
    check('marca de histerese manda mais que o valor cru (86% ainda não marcado = roxa)', k.statColor !== RED && k.active === false, k);
    k = srv.statUpdateFor('stats:cpu', { ...base, hot: { cpu: true, gpu: false, ram: false } });
    check('CPU em 73 °C ainda quente pela histerese: vermelha', k.statColor === RED, k);
    k = srv.statUpdateFor('stats:gpu_temp', { ...base, hot: { cpu: false, gpu: true, ram: false } });
    check('GPU em 73 °C ainda quente pela histerese: vermelha e com realce', k.statColor === RED && k.active === true, k);
    k = srv.statUpdateFor('stats:ram', { ...base, ram: { ...base.ram, percent: 90 } });
    check('sem marcas (cliente antigo, teste): regra antiga (> 85% = vermelha)', k.statColor === RED, k);
    const busy = { cpu: false, gpu: false, ram: false };
    k = srv.statUpdateFor('stats:cpu', { ...base, cpu: { ...base.cpu, usage: 79 }, hot: { ...busy, cpuUsage: true, gpuUsage: false } });
    check('CPU em 79% de uso ainda realçada pela histerese', k.active === true, k);
    k = srv.statUpdateFor('stats:cpu', { ...base, cpu: { ...base.cpu, usage: 81 }, hot: { ...busy, cpuUsage: false, gpuUsage: false } });
    check('realce de uso da CPU segue a marca, não o valor cru (81% ainda não marcado)', k.active === false, k);
    k = srv.statUpdateFor('stats:gpu', { ...base, gpu: { ...base.gpu, usage: 79 }, hot: { ...busy, cpuUsage: false, gpuUsage: true } });
    check('GPU em 79% de uso ainda realçada pela histerese', k.active === true, k);
    k = srv.statUpdateFor('stats:gpu', { ...base, gpu: { ...base.gpu, usage: 81 }, hot: { ...busy, cpuUsage: false, gpuUsage: false } });
    check('realce de uso da GPU segue a marca, não o valor cru (81% ainda não marcado)', k.active === false, k);
    const raw = (id, field, usage) => srv.statUpdateFor(id, { ...base, [field]: { ...base[field], usage } }).active;
    check('sem marcas de uso (servidor antigo, teste): regra antiga (> 80%)', raw('stats:cpu', 'cpu', 81) === true && raw('stats:cpu', 'cpu', 80) === false && raw('stats:gpu', 'gpu', 81) === true && raw('stats:gpu', 'gpu', 80) === false);
    check('GPU sem uso exposto (null) e sem marcas: sem realce', raw('stats:gpu', 'gpu', null) === false);
    const tele = grabMethod('setupHardwareTelemetry() {') || '';
    check('a telemetria calcula as marcas com histerese antes de montar as teclas', /hotFlags\(/.test(tele) && /\.hot\s*=/.test(tele));
}

// --- F2 (servidor): updateKey repetido não é reenviado
{
    let KeyUpdateCache = null;
    try { ({ KeyUpdateCache } = require(path.join(SRC, 'keyUpdateCache.js'))); } catch (e) { check('server/src/keyUpdateCache.js existe', false, e.message); }
    if (KeyUpdateCache) {
        const c = new KeyUpdateCache();
        check('primeiro envio de uma tecla passa', c.shouldSend('default', 4, { statBig: '20 GB' }) === true);
        check('mesmo conteúdo de novo não passa', c.shouldSend('default', 4, { statBig: '20 GB' }) === false);
        check('conteúdo novo passa', c.shouldSend('default', 4, { statBig: '21 GB' }) === true);
        check('outra tecla com o mesmo conteúdo passa', c.shouldSend('default', 5, { statBig: '21 GB' }) === true);
        check('outro perfil com o mesmo conteúdo passa', c.shouldSend('main', 4, { statBig: '21 GB' }) === true);
        c.reset('default');
        check('depois de reenviar o perfil, o mesmo conteúdo passa de novo', c.shouldSend('default', 4, { statBig: '21 GB' }) === true && c.shouldSend('main', 4, { statBig: '21 GB' }) === false);
        c.reset();
        check('depois de um cliente conectar, tudo passa de novo', c.shouldSend('main', 4, { statBig: '21 GB' }) === true);
        const nested = { statRows: [{ k: 'a', v: 1 }] };
        c.shouldSend('default', 7, nested);
        nested.statRows[0].v = 2;
        check('objeto alterado depois de enviado é comparado pelo conteúdo', c.shouldSend('default', 7, nested) === true);
    }
    const sends = src.match(/event: 'updateKey'/g) || [];
    const helper = grabMethod('broadcastKeyUpdate(profileId, keyIndex, key) {') || '';
    check("todo updateKey sai por broadcastKeyUpdate (um único 'updateKey' no index.js, dentro dele)", sends.length === 1 && /event: 'updateKey'/.test(helper) && /shouldSend\(/.test(helper), sends.length);
    const conn = src.slice(src.indexOf("this.wss.on('connection'"), src.indexOf("ws.on('message'"));
    check('cliente novo zera o cache (ele recebe o perfil inteiro)', /keyUpdates\.reset\(\)/.test(conn));
    const lp = src.indexOf("this.broadcast({ event: 'loadProfile'");
    const bcast = src.slice(Math.max(0, lp - 600), lp + 80);
    check('perfil reenviado a todos zera o cache', /keyUpdates\.reset\(/.test(bcast));
}

console.log(fails ? `\n${fails} falha(s)` : '\nTudo OK');
process.exit(fails ? 1 : 0);
