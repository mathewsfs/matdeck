// rev dos presets (defeito 4 c): o servidor numera cada gravação e recusa quem grava por cima de uma versão mais nova.
// Só o PresetManager, sem subir o servidor (a rota 409 é conferida no darwin-server.test.js). Uso: node preset-rev.test.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const PresetManager = require('../../src/presetManager');

let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'matdeck-rev-'));
const file = path.join(tmp, 'presets.json');
const onDisk = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const doc = (extra) => ({ name: 'Teste', rows: 2, cols: 3, keys: [{ index: 0, title: 'A' }], ...extra });

fs.writeFileSync(file, JSON.stringify({ velho: doc(), torto: doc({ rev: 'x' }), negativo: doc({ rev: -1 }), ok: doc({ rev: 7 }) }));
const pm = new PresetManager(file, ['obs']);
const changes = [];
pm.on('change', (e) => changes.push(e.id));
check('preset da V1 continua sem rev depois da partida (init regrava sem carimbar)', !('rev' in pm.get('velho')) && !('rev' in onDisk().velho));
check('rev inválido some no normalize; rev válido é preservado', !('rev' in pm.get('torto')) && !('rev' in pm.get('negativo')) && pm.get('ok').rev === 7 && onDisk().ok.rev === 7);
// O gerenciador da V2 diz o rev que leu em baseRev; o rev que vem no corpo é só eco do documento lido e não conta
let r = pm.savePreset('velho', doc({ baseRev: 0 }));
check('gravar com o rev lido (baseRev 0 = ainda sem rev) é aceito e o servidor dá rev 1', r.ok && r.preset.rev === 1 && onDisk().velho.rev === 1, r);
r = pm.savePreset('velho', doc({ baseRev: 1, keys: [{ index: 0, title: 'B' }] }));
check('baseRev igual ao atual é aceito e sobe para 2', r.ok && r.preset.rev === 2);
const before = changes.length;
r = pm.savePreset('velho', doc({ baseRev: 1, keys: [{ index: 0, title: 'velha' }] }));
check('baseRev menor que o atual: recusa com conflict e o documento atual; nada é gravado nem anunciado', !r.ok && r.conflict === true && r.preset.rev === 2 && r.preset.keys[0].title === 'B' && pm.get('velho').keys[0].title === 'B' && onDisk().velho.rev === 2 && changes.length === before, r);
r = pm.savePreset('velho', doc({ baseRev: 99 }));
check('baseRev maior que o atual é aceito, mas o número é do servidor (3, não 100)', r.ok && r.preset.rev === 3);
r = pm.savePreset('velho', doc({ rev: 1, keys: [{ index: 0, title: 'aba V1' }] }));
check('corpo do gerenciador da V1 (documento lido, com o rev velho ecoado e sem baseRev): aceito como na V1 e sobe para 4', r.ok && r.preset.rev === 4 && pm.get('velho').keys[0].title === 'aba V1', r);
r = pm.savePreset('velho', doc());
check('sem rev nem baseRev (outro cliente): aceito como na V1 e sobe para 5', r.ok && r.preset.rev === 5);
r = pm.savePreset('velho', doc({ baseRev: '1' }));
check('baseRev que não é inteiro conta como ausente (aceito, 6)', r.ok && r.preset.rev === 6);
check('baseRev não é gravado nem devolvido (uma aba da V1 o ecoaria de volta)', !('baseRev' in r.preset) && !('baseRev' in pm.get('velho')) && !('baseRev' in onDisk().velho), r.preset);
r = pm.savePreset('novo', doc({ rev: 5 }));
check('preset novo com o rev de outro perfil (duplicar): aceito com rev 1', r.ok && r.preset.rev === 1);
const pm2 = new PresetManager(file, ['obs']);
check('o rev sobrevive a reiniciar o servidor', pm2.get('velho').rev === 6 && pm2.get('novo').rev === 1);

// Lápide (excluir um perfil ou "Restaurar layout padrão"): a exclusão conta como gravação e o rev do id não volta a 1
const dir2 = path.join(tmp, 'lapide');
const file2 = path.join(dir2, 'presets.json');
const revs2 = path.join(dir2, 'presets.revs.json');
const onDisk2 = () => JSON.parse(fs.readFileSync(file2, 'utf8'));
const revOf = (m, id) => (typeof m.revOf === 'function' ? m.revOf(id) : 'sem revOf');
fs.mkdirSync(dir2);
fs.writeFileSync(file2, JSON.stringify({ v1: doc() }));
const pm3 = new PresetManager(file2, ['obs']);
for (let i = 0; i < 5; i++) pm3.savePreset('default', doc({ baseRev: i, keys: [{ index: 0, title: 'meu ' + i }] }));
check('sem exclusão, o arquivo de lápides não é criado', pm3.get('default').rev === 5 && !fs.existsSync(revs2));
r = pm3.deletePreset('default'); // "Restaurar layout padrão" (DELETE /api/presets/default)
check('excluir conta como gravação: sem preset, o rev do id passa a 6 (lápide)', r.ok && !pm3.get('default') && revOf(pm3, 'default') === 6, revOf(pm3, 'default'));
r = pm3.savePreset('default', doc({ baseRev: 5, keys: [{ index: 0, title: 'cópia de antes da restauração' }] }));
check('a cópia lida antes da restauração (baseRev 5) recebe 409 com o rev da lápide; nada é gravado', !r.ok && r.conflict === true && r.rev === 6 && !pm3.get('default'), r);
r = pm3.savePreset('default', doc({ baseRev: 6, keys: [{ index: 0, title: 'novo 1' }] }));
const r2 = pm3.savePreset('default', doc({ baseRev: 7, keys: [{ index: 0, title: 'novo 2' }] }));
check('quem restaurou grava com o rev exposto (6) e segue: 7 e 8', r.ok && r.preset.rev === 7 && r2.ok && r2.preset.rev === 8, [r.preset && r.preset.rev, r2.preset && r2.preset.rev]);
r = pm3.savePreset('default', doc({ baseRev: 5, keys: [{ index: 0, title: 'cópia velha' }] }));
check('depois da restauração e de duas edições, a cópia velha (baseRev 5) recebe 409 e não grava por cima', !r.ok && r.conflict === true && r.preset.rev === 8 && pm3.get('default').keys[0].title === 'novo 2', r);
pm3.deletePreset('v1');
r = pm3.savePreset('v1', doc({ baseRev: 0 }));
check('excluir um perfil da V1 (sem rev) também conta: a cópia com baseRev 0 recebe 409', !r.ok && r.conflict === true && r.rev === 1, r);
r = pm3.savePreset('v1', doc());
check('criar de novo sem baseRev (Novo, Duplicar) é aceito e continua da lápide (2)', r.ok && r.preset.rev === 2 && revOf(pm3, 'v1') === 2, r);
pm3.deletePreset('default');
check('as lápides ficam no arquivo ao lado; o presets.json não ganha chave nova', JSON.stringify(Object.keys(onDisk2())) === '["v1"]' && fs.existsSync(revs2), onDisk2());
const pm4 = new PresetManager(file2, ['obs']);
check('a lápide sobrevive a reiniciar o servidor', revOf(pm4, 'default') === 9 && !pm4.get('default') && revOf(pm4, 'v1') === 2, [revOf(pm4, 'default'), revOf(pm4, 'v1')]);
fs.writeFileSync(revs2, '{ ilegível');
const pm5 = new PresetManager(file2, ['obs']);
check('arquivo de lápides ilegível conta como vazio: o servidor sobe e o presets.json fica intacto', revOf(pm5, 'default') === 0 && pm5.get('v1').rev === 2);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `\n${fails} check(s) falharam` : '\nTodos os checks passaram');
process.exitCode = fails ? 1 : 0;
