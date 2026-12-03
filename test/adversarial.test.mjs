import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { assinarPiloto, construirPiloto, executar, passou } from '../exemplos/piloto-sintetico.mjs';
import { verificarFormato } from '../src/formatos.mjs';
import { canonico, hoje, selo } from '../src/io.mjs';

const ler = async (p) => JSON.parse(await readFile(p, 'utf8'));
const falhou = (r, trecho) => {
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, /TypeError|\n\s+at /u);
  if (trecho) assert.match(r.stdout + r.stderr, trecho);
  return r;
};
const ONTEM = () => new Date(Date.now() - 86400000).toISOString().slice(0, 10);

async function pasta(t) {
  const d = await mkdtemp(path.join(tmpdir(), 'kit-adv-'));
  t.after(() => rm(d, { recursive: true, force: true }));
  return d;
}

async function inspecao(t) {
  const pai = await pasta(t);
  passou(executar(pai, 'init', 'obra', '--trilhas', 'inspecao', '--finalidade', 'Teste isolado'));
  const root = path.join(pai, 'obra');
  await mkdir(path.join(root, 'insumos', 'arquivos'));
  await writeFile(path.join(root, 'insumos', 'arquivos', 'base.txt'), 'INSUMO FICTÍCIO\n');
  const arquivo = path.join(root, 'entregaveis', 'teste.md');
  await writeFile(arquivo, 'PEÇA FICTÍCIA v1\n');
  for (const id of ['VST-OBJETO', 'VST-CAMPO']) {
    passou(executar(root, 'registrar-insumo', id, '--origem', 'QA', '--rev', 'R00', '--referencia', 'insumos/arquivos/base.txt'));
  }
  const revisar = (rev, responsavel = 'Pessoa fictícia', revisor = 'Outra pessoa fictícia') => executar(root, 'registrar-revisao', 'VST-REL',
    '--arquivo', 'entregaveis/teste.md', '--rev', rev, '--responsavel', responsavel, '--revisor', revisor, '--data', ONTEM());
  return { root, arquivo, revisar };
}

test('o selo canônico coincide com o JSON gravado e recusa valores sem representação', () => {
  assert.equal(canonico({ b: 1, a: undefined }), '{"b":1}');
  assert.equal(selo({ b: 1, a: undefined }), selo(JSON.parse(JSON.stringify({ b: 1, a: undefined }))));
  for (const v of [undefined, Number.NaN, Infinity, () => 1, [undefined], { a: [1n] }]) {
    assert.throws(() => canonico(v), /representação canônica/u);
  }
  assert.match(hoje(), /^\d{4}-\d\d-\d\d$/u);
  assert.ok(hoje() >= new Date().toISOString().slice(0, 10));
});

test('um código de revisão nunca passa a identificar outros bytes da mesma peça', async (t) => {
  const f = await inspecao(t);
  passou(f.revisar('R00'));
  await writeFile(f.arquivo, 'PEÇA FICTÍCIA v2\n');
  falhou(f.revisar('R00'), /novo código de revisão/u);
  falhou(f.revisar('r00'), /novo código de revisão/u);
  passou(f.revisar('R01'));
  await writeFile(f.arquivo, 'PEÇA FICTÍCIA v3\n');
  falhou(f.revisar('R00'), /já identificou outro conteúdo/u);
  falhou(f.revisar('R01'), /novo código de revisão/u);
  // A dispensa e a retomada da peça não apagam o histórico.
  passou(executar(f.root, 'dispensar', 'VST-REL', '--motivo', 'Fora do escopo por ora'));
  falhou(f.revisar('R01'), /novo código de revisão/u);
  passou(f.revisar('R02'));
  // Voltar aos bytes de uma revisão anterior com o código dela continua permitido.
  await writeFile(f.arquivo, 'PEÇA FICTÍCIA v1\n');
  passou(f.revisar('R00'));
  const m = await ler(path.join(f.root, 'engenharia.json'));
  assert.deepEqual(m.entregaveis[0].revisoes.map((r) => r.revisao), ['R00', 'R01', 'R02']);
  m.entregaveis[0].revisoes = [{ revisao: 'R00', sha256: 'x' }];
  await writeFile(path.join(f.root, 'engenharia.json'), JSON.stringify(m));
  falhou(executar(f.root, 'check'), /histórico de revisões inválido/u);
});

test('conferência feita pelo próprio responsável aparece como aviso no check e no pacote', async (t) => {
  const f = await inspecao(t);
  passou(f.revisar('R00', 'Fulana de Tal', ' fulana de tal '));
  const r = JSON.parse(passou(executar(f.root, 'check', '--json')).stdout);
  assert.equal(r.pronto, true);
  assert.ok(r.achados.some((a) => a.nivel === 'aviso' && a.id === 'VST-REL' && /mesma pessoa/u.test(a.mensagem)));
  passou(executar(f.root, 'pacote', 'P01'));
  const m = await ler(path.join(f.root, 'pacotes', 'P01', 'manifesto.json'));
  assert.ok(m.avisos.some((a) => /mesma pessoa/u.test(a.mensagem)));
});

test('pacote interno adulterado ou com código ambíguo não é aceito', async (t) => {
  const f = await inspecao(t);
  passou(f.revisar('R00'));
  passou(executar(f.root, 'pacote', 'P01'));
  falhou(executar(f.root, 'pacote', 'p01'), /Já existe um pacote/u);
  passou(executar(f.root, 'verificar-pacote', 'P01'));
  const leiame = path.join(f.root, 'pacotes', 'P01', 'README.md');
  const original = await readFile(leiame, 'utf8');
  await appendFile(leiame, '\n**AUTORIZADO PARA EMISSÃO.**\n');
  falhou(executar(f.root, 'verificar-pacote', 'P01'), /README do pacote foi alterado/u);
  await writeFile(leiame, original);
  passou(executar(f.root, 'verificar-pacote', 'P01'));
  const arquivo = path.join(f.root, 'pacotes', 'P01', 'manifesto.json');
  const m = await ler(arquivo);
  await writeFile(arquivo, JSON.stringify({ ...m, autorizadoParaEmissao: true }));
  const r = JSON.parse(falhou(executar(f.root, 'verificar-pacote', 'P01', '--json')).stdout);
  assert.equal(r.integro, false);
});

test('JSON é verificado por inteiro, sem limite de 64 KiB', async (t) => {
  const d = await pasta(t);
  const grande = path.join(d, 'grande.json');
  await writeFile(grande, JSON.stringify({ dados: 'ç'.repeat(70000) }));
  assert.equal(await verificarFormato(grande, 'json'), true);
  const truncado = path.join(d, 'truncado.json');
  await writeFile(truncado, JSON.stringify({ dados: 'x'.repeat(70000) }).slice(0, -1));
  assert.equal(await verificarFormato(truncado, 'json'), false);
  const binario = path.join(d, 'binario.json');
  await writeFile(binario, Buffer.concat([Buffer.from('{"a":"'), Buffer.alloc(70000), Buffer.from('"}')]));
  assert.equal(await verificarFormato(binario, 'json'), false);
  const vazio = path.join(d, 'vazio.json');
  await writeFile(vazio, '   \n');
  assert.equal(await verificarFormato(vazio, 'json'), false);
});

test('pacote autorizado não aceita conteúdo fora da assinatura nem derruba o verificador', async (t) => {
  const f = await construirPiloto(await pasta(t));
  assinarPiloto(f);
  const pk = JSON.parse(passou(f.pr('pacote', '--ensaio', '--json')).stdout);
  passou(f.pr('verificar', pk.destino, '--hash', pk.hash));
  const arquivo = path.join(pk.destino, 'manifesto.json');
  const original = await ler(arquivo);
  const tentativas = [
    { ...original, observacao: 'Aprovado para execução' },
    { ...original, autorizacao: { ...original.autorizacao, dados: null } },
    { ...original, autorizacao: null },
    { manifesto: original.manifesto },
    [original],
  ];
  for (const doc of tentativas) {
    await writeFile(arquivo, JSON.stringify(doc));
    falhou(f.pr('verificar', pk.destino, '--hash', pk.hash), /não verificável/u);
    const r = JSON.parse(falhou(f.pr('verificar', pk.destino, '--json')).stdout);
    assert.equal(r.aptoEmissao, false);
  }
  await writeFile(arquivo, JSON.stringify(original, null, 2) + '\n');
  passou(f.pr('verificar', pk.destino, '--hash', pk.hash));
});

test('trilha com nome herdado de Object é tratada como desconhecida, sem erro interno', async (t) => {
  const f = await construirPiloto(await pasta(t));
  const arquivo = path.join(f.root, 'engenharia.json');
  const m = await ler(arquivo);
  m.trilhas = ['constructor'];
  await writeFile(arquivo, JSON.stringify(m));
  const r = JSON.parse(falhou(f.pr('check', '--ensaio', '--json')).stdout);
  assert.ok(r.achados.some((a) => a.codigo === 'PERFIL_NAO_AUTORIZADO' && a.id === 'constructor'), JSON.stringify(r.achados));
  falhou(executar(f.root, 'check'), /Trilha não reconhecida/u);
});
