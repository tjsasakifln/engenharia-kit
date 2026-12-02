import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/engenharia-kit.mjs', import.meta.url));
async function espaco(t) {
  const pasta = await mkdtemp(path.join(tmpdir(), 'kit-engenharia-'));
  t.after(() => rm(pasta, { recursive: true, force: true }));
  return pasta;
}
const run = (pasta, ...args) => spawnSync(process.execPath, [cli, ...args], {
  cwd: pasta, encoding: 'utf8', timeout: 15_000,
});
const rc = (r, codigo) => assert.equal(r.status, codigo, r.stderr + r.stdout + (r.error ?? ''));
const ler = async (root, file = 'engenharia.json') => JSON.parse(await readFile(path.join(root, file), 'utf8'));
const gravar = (root, value) => writeFile(path.join(root, 'engenharia.json'), JSON.stringify(value));
const arquivoFinal = 'entregaveis/relatório nº 1.md';
const skill = '.agents/skills/engenharia/SKILL.md';
const skillClaude = '.claude/skills/engenharia/SKILL.md';

function insumo(root, id, rev = 'R00') {
  return run(root, 'registrar-insumo', id, '--origem', 'Teste', '--referencia', 'fixture:' + id, '--rev', rev);
}

function revisao(root, file = arquivoFinal, rev = 'R00') {
  return run(root, 'registrar-revisao', 'VST-REL', '--arquivo', file, '--rev', rev,
    '--responsavel', 'Autoria fictícia', '--revisor', 'Conferência fictícia', '--data', '2026-03-01');
}

async function inspecao(t, { preparar = true, conferir = true } = {}) {
  const pai = await espaco(t);
  rc(run(pai, 'init', 'trabalho', '--trilhas', 'inspecao', '--finalidade', 'Exercitar a CLI'), 0);
  const root = path.join(pai, 'trabalho');
  if (preparar) {
    rc(insumo(root, 'VST-OBJETO'), 0);
    rc(insumo(root, 'VST-CAMPO'), 0);
    await writeFile(path.join(root, arquivoFinal), '# Relatório fictício\n\nApenas teste.\n');
    if (conferir) rc(revisao(root), 0);
  }
  return { pai, root };
}

test('todas as trilhas compõem um trabalho com vínculos e modelos distintos', async (t) => {
  const pai = await espaco(t);
  const res = run(pai, 'trilhas', '--json');
  rc(res, 0);
  const trilhas = JSON.parse(res.stdout);
  assert.equal(trilhas.length, 11);
  assert.ok(trilhas.some((v) => v.id === 'obras-publicas'));
  rc(run(pai, 'init', 'teste-completo', '--trilhas', trilhas.map((v) => v.id).join(','), '--nome', 'Portfólio de teste'), 0);
  const root = path.join(pai, 'teste-completo');
  const manifesto = await ler(root);
  const { insumos, entregaveis } = manifesto;
  assert.deepEqual(manifesto.trilhas, trilhas.map((v) => v.id));
  const ids = [...insumos, ...entregaveis].map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const v of entregaveis) {
    assert.equal(v.estado, 'rascunho');
    assert.ok(v.insumos.every((id) => insumos.some((i) => i.id === id)));
    assert.ok((await readFile(path.join(root, v.modelo), 'utf8')).startsWith('# ' + v.id + ' · '));
  }
  assert.deepEqual(await readFile(path.join(root, skill)), await readFile(path.join(root, skillClaude)));
  await access(path.join(root, 'AGENTS.md'));
  const status = run(root, 'status', '--json');
  rc(status, 0);
  const relatorio = JSON.parse(status.stdout);
  assert.equal(relatorio.pronto, false);
  assert.equal(relatorio.resumo.insumosResolvidos, 0);
  rc(run(root, 'check'), 1);
});

test('init não altera destinos existentes ou escreve a partir de argumentos inválidos', async (t) => {
  const pai = await espaco(t);
  rc(run(pai, 'init', '../fora', '--trilhas', 'inspecao'), 1);
  rc(run(pai, 'init', 'invalido', '--trilhas', 'inexistente'), 1);
  await assert.rejects(access(path.join(pai, 'invalido')), { code: 'ENOENT' });
  rc(run(pai, 'status', '--fora-do-contrato'), 1);
  rc(run(pai, 'init', 'existente', '--trilhas', 'inspecao'), 0);
  const manifesto = path.join(pai, 'existente', 'engenharia.json');
  await writeFile(manifesto, 'Preserve este conteúdo');
  rc(run(pai, 'init', 'existente', '--trilhas', 'estruturas'), 1);
  assert.equal(await readFile(manifesto, 'utf8'), 'Preserve este conteúdo');
});

test('pacote parte de uma conferência registrada e reflete os bytes e as revisões da fonte', async (t) => {
  const { root } = await inspecao(t, { conferir: false });
  rc(run(root, 'pacote', 'R00'), 1);
  await assert.rejects(access(path.join(root, 'pacotes')), { code: 'ENOENT' });
  rc(revisao(root), 0);
  rc(run(root, 'check'), 0);
  rc(run(root, 'pacote', 'R00'), 0);
  const pacote = path.join(root, 'pacotes', 'R00');
  const m = await ler(pacote, 'manifesto.json');
  const [peça] = m.arquivos;
  assert.equal(peça.id, 'VST-REL');
  assert.equal(peça.conferidoPor, 'Conferência fictícia');
  assert.equal(peça.insumos.length, 2);
  assert.deepEqual(m.insumos.map((v) => v.revisao), ['R00', 'R00']);
  const bytes = await readFile(path.join(pacote, ...peça.arquivo.split('/')));
  assert.equal(peça.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(peça.bytes, bytes.length);
  assert.deepEqual(bytes, await readFile(path.join(root, arquivoFinal)));
  rc(run(root, 'pacote', 'R00'), 1);
  assert.deepEqual(await ler(pacote, 'manifesto.json'), m);
});

test('mudanças no arquivo, nos insumos ou na finalidade exigem novo registro', async (t) => {
  const { root } = await inspecao(t);
  await writeFile(path.join(root, arquivoFinal), '# Peça alterada\n');
  rc(run(root, 'check'), 1);
  rc(revisao(root, arquivoFinal, 'R01'), 0);
  rc(run(root, 'check'), 0);
  rc(insumo(root, 'VST-CAMPO', 'R01'), 0);
  rc(run(root, 'pacote', 'R01'), 1);
  rc(revisao(root, arquivoFinal, 'R02'), 0);
  rc(run(root, 'check'), 0);
  const m = await ler(root);
  m.trabalho.finalidade = 'Outra finalidade';
  await gravar(root, m);
  const r = run(root, 'check', '--json');
  rc(r, 1);
  assert.equal(JSON.parse(r.stdout).resumo.entregaveisConferidos, 0);
});

test('dispensas ficam explícitas e as pendências só bloqueiam quando assim registradas', async (t) => {
  const { root } = await inspecao(t, { conferir: false });
  rc(run(root, 'dispensar', 'VST-CAMPO', '--motivo', 'Cenário sintético sem exame em campo'), 0);
  rc(revisao(root), 0);
  const m = await ler(root);
  m.pendencias.push({
    id: 'ACAO-1', descricao: 'Complementar vistoria', responsavel: 'Equipe', estado: 'aberta',
    bloqueante: true, evidencia: '',
  });
  await gravar(root, m);
  rc(run(root, 'check'), 1);
  m.pendencias[0].estado = 'resolvida';
  await gravar(root, m);
  rc(run(root, 'check'), 1);
  m.pendencias[0].evidencia = 'fixture:checagem';
  m.pendencias.push({ ...m.pendencias[0], id: 'ACAO-2', estado: 'aberta', bloqueante: false, evidencia: '' });
  await gravar(root, m);
  const r = run(root, 'check', '--json');
  rc(r, 0);
  assert.deepEqual(JSON.parse(r.stdout).achados.map((v) => [v.id, v.nivel]), [['ACAO-2', 'aviso']]);
  rc(run(root, 'pacote', 'R01'), 0);
  assert.equal((await ler(path.join(root, 'pacotes/R01'), 'manifesto.json')).insumos[1].estado, 'nao-aplicavel');
});

test('revisão exige insumos e peça própria, existente e não vazia', async (t) => {
  const { root } = await inspecao(t, { preparar: false });
  const file = path.join(root, arquivoFinal);
  await writeFile(file, 'Documento de teste');
  rc(revisao(root), 1);
  rc(insumo(root, 'VST-OBJETO'), 0);
  rc(insumo(root, 'VST-CAMPO'), 0);
  rc(revisao(root, 'modelos/inspecao/VST-REL.md'), 1);
  rc(revisao(root, 'entregaveis/../engenharia.json'), 1);
  await writeFile(file, '');
  rc(revisao(root), 1);
  assert.equal((await ler(root)).entregaveis[0].estado, 'rascunho');
});

test('links simbólicos não fazem o trabalho ou pacote atravessar limites locais', { skip: process.platform === 'win32' }, async (t) => {
  const { pai, root } = await inspecao(t);
  const externo = path.join(pai, 'outro.md');
  const arquivo = path.join(root, arquivoFinal);
  await writeFile(externo, await readFile(arquivo));
  await rm(arquivo);
  await symlink(externo, arquivo);
  rc(revisao(root), 1);
  rc(run(root, 'check'), 1);
  await rm(arquivo);
  await writeFile(arquivo, await readFile(externo));
  rc(run(root, 'check'), 0);
  await symlink(pai, path.join(root, 'pacotes'));
  rc(run(root, 'pacote', 'R00'), 1);
  await assert.rejects(access(path.join(pai, 'R00')), { code: 'ENOENT' });
});

test('check aponta manifesto inválido com relatório JSON e sem stack trace', async (t) => {
  const { root } = await inspecao(t);
  const m = await ler(root);
  m.insumos.push(m.insumos[0]);
  await gravar(root, m);
  let r = run(root, 'check', '--json');
  rc(r, 1);
  assert.equal(JSON.parse(r.stdout).valido, false);
  assert.equal(r.stderr, '');
  await writeFile(path.join(root, 'engenharia.json'), '{');
  r = run(root, 'check', '--json');
  rc(r, 1);
  assert.equal(JSON.parse(r.stdout).valido, false);
});

test('atualizar repara a skill gerenciada sem regravar o trabalho e preserva edições locais', async (t) => {
  const { root } = await inspecao(t);
  const antes = await readFile(path.join(root, 'engenharia.json'));
  const claude = path.join(root, skillClaude);
  const agentes = path.join(root, skill);
  const original = await readFile(agentes);
  await rm(claude);
  rc(run(root, 'atualizar'), 0);
  assert.deepEqual(await readFile(claude), original);
  assert.deepEqual(await readFile(path.join(root, 'engenharia.json')), antes);
  await writeFile(agentes, 'Edição local intencional\n');
  await rm(claude);
  rc(run(root, 'atualizar'), 1);
  assert.equal(await readFile(agentes, 'utf8'), 'Edição local intencional\n');
  await assert.rejects(access(claude), { code: 'ENOENT' });
  assert.deepEqual(await readFile(path.join(root, 'engenharia.json')), antes);
});
