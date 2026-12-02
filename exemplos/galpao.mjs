import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/engenharia-kit.mjs', import.meta.url));
const pai = process.argv[2] ? path.resolve(process.argv[2]) : mkdtempSync(path.join(tmpdir(), 'engenharia-demo-'));
const id = 'galpao-demonstrativo';
const root = path.join(pai, id);
const run = (args, dir = root) => {
  const res = spawnSync(process.execPath, [cli, ...args, '--dir', dir], { stdio: 'inherit' });
  if (res.error) throw res.error;
  if (res.status !== 0) process.exit(res.status ?? 1);
};
run([
  'init', id, '--trilhas', 'estruturas,compatibilizacao', '--nome', 'Galpão demonstrativo',
  '--fase', 'teste', '--finalidade', 'Demonstrar rastreio documental com dados fictícios',
], pai);
run(['status']);
const manifesto = JSON.parse(readFileSync(path.join(root, 'engenharia.json'), 'utf8'));
for (const v of manifesto.insumos) {
  run(['registrar-insumo', v.id, '--origem', 'Exemplo sintético', '--rev', 'DEMO-01', '--referencia', 'fixture:' + v.id]);
}
for (const v of manifesto.entregaveis) {
  const arquivo = 'entregaveis/' + v.id + '.md';
  writeFileSync(path.join(root, arquivo), '# ' + v.id + ' · Peça fictícia\n\nDemonstração de registro e pacote. Sem conteúdo técnico.\n');
  run([
    'registrar-revisao', v.id, '--arquivo', arquivo, '--rev', 'DEMO-01',
    '--responsavel', 'Autor fictício', '--revisor', 'Revisor fictício', '--data', '2026-01-01',
  ]);
}
run(['check']);
run(['pacote', 'DEMO-01']);
