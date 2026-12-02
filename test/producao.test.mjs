import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { access, mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { assinarPiloto, cli, construirPiloto, executar, passou } from '../exemplos/piloto-sintetico.mjs';
import { avaliarProducao } from '../src/producao.mjs';
import { selo, sha256 } from '../src/io.mjs';

const ler = async (p) => JSON.parse(await readFile(p, 'utf8'));
const rc1 = (r) => assert.equal(r.status, 1, r.stdout + r.stderr);
const jaExiste = async (p) => access(p).then(() => true, () => false);
const manifesto = (root) => path.join(root, 'engenharia.json');
const registro = (root) => path.join(root, '.engenharia/producao/registro.json');
const DIA = () => new Date(Date.now() - 86400000).toISOString().slice(0, 10);
const hoje = () => new Date().toISOString().slice(0, 10);
const lote = (root, id = 'DEMO-01') => path.join(root, 'emissoes', id);
const jsonOk = (r) => JSON.parse(passou(r).stdout);

async function pasta(t) {
  const d = await mkdtemp(path.join(tmpdir(), 'kit-v02-'));
  t.after(() => rm(d, { recursive: true, force: true }));
  return d;
}

const all = 'estruturas,instalacoes,infraestrutura,revisao-tecnica,compatibilizacao,orcamento,inspecao,pericia,avaliacao-imoveis,seguranca-trabalho,obras-publicas';
const check = async (f) => (await avaliarProducao(f.root, { confianca: f.confianca })).relatorio;
const tem = (r, codigo, id) => r.achados.some((v) => v.codigo === codigo && (id === undefined || v.id === id));

async function inspecao(t) {
  const pai = await pasta(t);
  passou(executar(pai, 'init', 'obra', '--trilhas', 'inspecao', '--finalidade', 'Teste isolado'));
  const root = path.join(pai, 'obra');
  const dir = path.join(root, 'insumos', 'arquivos');
  await mkdir(dir);
  const arquivo = path.join(root, 'entregaveis', 'teste.md');
  const insumo = path.join(dir, 'base.txt');
  await writeFile(arquivo, 'PEÇA FICTÍCIA\n');
  await writeFile(insumo, 'INSUMO FICTÍCIO\n');
  const local = 'insumos/arquivos/base.txt';
  for (const id of ['VST-OBJETO', 'VST-CAMPO']) passou(executar(root, 'registrar-insumo', id, '--origem', 'QA', '--rev', 'R00', '--referencia', local));
  const revisar = (rev = 'R00', data = DIA()) => executar(root, 'registrar-revisao', 'VST-REL', '--arquivo', 'entregaveis/teste.md',
    '--rev', rev, '--responsavel', 'Pessoa fictícia', '--revisor', 'Outra pessoa fictícia', '--data', data);
  passou(revisar());
  return { root, pai, arquivo, insumo, revisar };
}

test('os 32 cenários por peça da auditoria têm bloqueio específico com dados estruturados', async (t) => {
  const f = await construirPiloto(await pasta(t), { trilhas: all });
  const inicial = await check(f);
  assert.equal(inicial.estados.prontoDocumental, true, JSON.stringify(inicial.achados));
  assert.equal(inicial.aptoEmissao, false);
  const ausencias = structuredClone(f.plano);
  const contradicoes = structuredClone(f.plano);
  for (const [id, perfil] of Object.entries(f.c.pecas)) {
    ausencias.execucao.pecas[id].fatos = {};
    ausencias.execucao.pecas[id].comprovacoes = {};
    const fatos = contradicoes.execucao.pecas[id].fatos;
    const par = perfil.iguais?.[0] ?? perfil.subconjuntos?.[0];
    if (par) {
      const k = par[0];
      fatos[k] = perfil.campos[k] === 'data' ? '2001-01-01' : Array.isArray(fatos[k]) ? ['Cobertura não verificada'] : 'Versão divergente';
    } else {
      assert.equal(id, 'AVA-LAUDO');
      fatos.amostraIds = ['Amostra duplicada', 'Amostra duplicada'];
    }
  }
  await f.gravar(ausencias);
  const vazio = await check(f);
  await f.gravar(contradicoes);
  const contraditorio = await check(f);
  for (const id of Object.keys(f.c.pecas)) {
    await t.test('T-' + id + '-1 · fatos e comprovação faltantes', () => {
      assert.equal(vazio.aptoEmissao, false);
      assert.ok(tem(vazio, 'FATO_AUSENTE_OU_INVALIDO', id));
      assert.ok(tem(vazio, 'REQUISITO_SEM_EVIDENCIA', id));
    });
    await t.test('T-' + id + '-2 · contradição ou duplicidade rastreada', () => {
      assert.equal(contraditorio.aptoNoEnsaio, false);
      assert.ok(tem(contraditorio, id === 'AVA-LAUDO' ? 'FATO_AUSENTE_OU_INVALIDO' : 'CONTRADICAO', id));
    });
  }
});

test('as seis dependências do catálogo não aceitam peça-base substituída', async (t) => {
  const f = await construirPiloto(await pasta(t), { trilhas: all });
  const pares = [
    ['EST-MEM', 'EST-PRANCHAS'], ['INS-MEM', 'INS-PRANCHAS'], ['INF-MEM', 'INF-PRANCHAS'],
    ['BIM-MATRIZ', 'BIM-REL'], ['ORC-QTD', 'ORC-PLAN'], ['EST-PRANCHAS', 'BIM-MATRIZ'],
  ];
  for (const [i, [base, nova]] of pares.entries()) {
    await t.test('D0' + (i + 1) + ' · ' + base + ' → ' + nova, async () => {
      const p = structuredClone(f.plano);
      p.execucao.pecas[base].revisao = 'R01';
      await f.gravar(p);
      const r = await check(f);
      assert.ok(tem(r, 'REVISAO_BASE_DIVERGENTE', nova));
      assert.equal(r.pecas.find((v) => v.id === nova).verificavel, false);
    });
  }
});

test('fluxo assinado distingue autoria, revisão, autorização, dossiê e remessa de ensaio', async (t) => {
  const f = await construirPiloto(await pasta(t));
  rc1(f.assinar('liberar', 'emissor'));
  rc1(f.assinar('escopo', 'autor'));
  passou(f.assinar('escopo', 'contrato'));
  passou(f.assinar('inicio', 'autor', 'estruturas'));
  passou(f.assinar('autor', 'autor', 'EST-MEM'));
  rc1(f.assinar('revisao', 'autor', 'EST-MEM', 'Tentativa de autorrevisão'));
  assinarPiloto(f);
  const noModoOperacional = f.pr('check', '--json');
  rc1(noModoOperacional);
  assert.equal(JSON.parse(noModoOperacional.stdout).aptoNoEnsaio, true);
  assert.equal(JSON.parse(noModoOperacional.stdout).aptoEmissao, false);
  rc1(f.pr('pacote', '--json'));
  const a = jsonOk(f.pr('pacote', '--ensaio', '--json'));
  assert.equal(a.ambiente, 'ensaio');
  assert.equal(jsonOk(f.pr('pacote', '--ensaio', '--json')).repetido, true);
  const v = jsonOk(f.pr('verificar', a.destino, '--hash', a.hash, '--json'));
  assert.equal(v.integro, true);
  assert.equal(v.situacao, 'historico-nao-consultado');
  rc1(f.pr('verificar', a.destino, '--hash', 'a'.repeat(64), '--json'));
  const raw = await readFile(path.join(a.destino, 'manifesto.json'), 'utf8');
  assert.ok(!/FONTES|fixo-sintetico|evidencia-privada|ART-FICTICIA|memoria-interna/u.test(raw));
  assert.equal(v.manifesto.arquivos.length, 4);
  const d = jsonOk(f.pr('auditar', 'DEMO-01', '--json'));
  assert.equal(d.integro, true);
  assert.equal(d.dossie.pecas.length, 4);
  assert.ok(d.objetos > v.manifesto.arquivos.length);
  const remessa = jsonOk(f.evento('remessa', 'DEMO-01', 'PROTOCOLO FICTÍCIO'));
  assert.equal(jsonOk(f.evento('remessa', 'DEMO-01', 'PROTOCOLO FICTÍCIO')).repetido, true);
  assert.equal(jsonOk(f.pr('historico', '--cabeca', remessa.cabeca, '--json')).lotes[0].estado, 'remessa-registrada');
  passou(f.evento('revogacao', 'DEMO-01', 'RETIRADA FICTÍCIA'));
  rc1(f.pr('historico', '--cabeca', remessa.cabeca, '--json'));
  assert.equal(jsonOk(f.pr('historico', '--json')).lotes[0].estado, 'revogacao');
  rc1(f.pr('pacote', '--ensaio', '--json'));
  assert.equal(jsonOk(f.pr('verificar', a.destino, '--json')).situacao, 'historico-nao-consultado');
  const ficheiro = path.join(a.destino, v.manifesto.arquivos[0].arquivo);
  await writeFile(ficheiro, 'Bytes alterados depois da montagem.');
  rc1(f.pr('verificar', a.destino, '--json'));
  assert.equal(jsonOk(f.pr('auditar', 'DEMO-01', '--json')).integro, true);
});

test('mudança de bytes, revisão e assinatura externa exige nova conferência e não reescreve histórico', async (t) => {
  const f = await construirPiloto(await pasta(t), { trilhas: 'inspecao' });
  const e = f.plano.execucao.pecas['VST-REL'];
  const a = path.join(f.root, e.arquivos.principal);
  const res = await readFile(a);
  f.plano.pecas['VST-REL'].artefatos[0].validacoesExigidas = ['assinatura'];
  await f.gravar();
  assert.ok(tem(await check(f), 'VALIDACAO_EXTERNA_AUSENTE', 'VST-REL'));
  const prova = f.plano.matriz[0].prova;
  const validacao = { ferramenta: 'Verificador fictício', versao: '1', cobertura: 'Bytes de ensaio', resultado: 'atendido',
    sha256Artefato: sha256(res), evidencia: prova };
  e.validacoes = { principal: { assinatura: validacao } };
  await f.gravar();
  assinarPiloto(f);
  const antigo = jsonOk(f.pr('pacote', '--ensaio', '--json'));
  await writeFile(a, 'Novo conteúdo simula alteração dos bytes assinados.\n');
  assert.ok(tem(await check(f), 'VALIDACAO_EXTERNA_AUSENTE', 'VST-REL'));
  rc1(f.pr('pacote', '--ensaio', '--json'));
  validacao.sha256Artefato = sha256(await readFile(a));
  f.plano.execucao.lote = 'DEMO-02';
  await f.gravar();
  assinarPiloto(f, { escopo: false, liberar: false });
  rc1(f.assinar('liberar', 'emissor'));
  e.revisao = 'R01';
  await f.gravar();
  assinarPiloto(f, { escopo: false });
  const novo = jsonOk(f.pr('pacote', '--ensaio', '--json'));
  passou(f.evento('substituicao', 'DEMO-01', 'Substituição fictícia', '--substituto', 'DEMO-02'));
  assert.notEqual(antigo.hash, novo.hash);
  assert.equal(jsonOk(f.pr('auditar', 'DEMO-01', '--json')).estado, 'substituicao');
  assert.equal(jsonOk(f.pr('auditar', 'DEMO-02', '--json')).estado, 'autorizado');
});

test('a confiança independente rejeita chave divergente, alteração de decisão e política embutida no trabalho', async (t) => {
  const f = await construirPiloto(await pasta(t), { trilhas: 'inspecao' });
  rc1(f.pr('assinar', 'escopo', '--ator', 'contrato', '--chave', f.chaves.autor));
  const embutido = path.join(f.root, 'gestao', 'politica.json');
  await writeFile(embutido, await readFile(f.confianca));
  const r = executar(f.root, 'producao', 'check', '--confianca', embutido, '--json');
  rc1(r);
  assert.equal(JSON.parse(r.stdout).codigo, 'CONFIANCA_INVALIDA');
  passou(f.assinar('escopo', 'contrato'));
  const log = await ler(registro(f.root));
  log[0].dados = { falsificado: 'valor sintético de teste' };
  await writeFile(registro(f.root), JSON.stringify(log));
  const c = f.pr('check', '--json');
  rc1(c);
  assert.equal(JSON.parse(c.stdout).codigo, 'REGISTRO_INVALIDO');
});

test('data, aplicabilidade, responsabilidade e mudanças contratuais não são completadas silenciosamente', async (t) => {
  const f = await construirPiloto(await pasta(t));
  const p = structuredClone(f.plano);
  p.responsabilidades.estruturas.registradoEm = new Date(Date.now() + 1000).toISOString();
  p.matriz[0].vigenteAte = '2000-01-02';
  p.matriz.push({ ...p.matriz[0], id: 'REQ-02', aplicabilidade: 'conflito' });
  p.pecas['EST-PRANCHAS'].dependencias = [];
  p.perfis.compatibilizacao = 'nao-previsto';
  p.pecas['BIM-REL'].estado = 'dispensada';
  await f.gravar(p);
  const r = await check(f);
  for (const codigo of ['RESPONSABILIDADE_DATA', 'VIGENCIA_DIVERGENTE', 'APLICABILIDADE_INDEFINIDA', 'VINCULO_REMOVIDO',
    'PERFIL_NAO_AUTORIZADO', 'DISPENSA_SEM_FUNDAMENTO', 'PROVA_ESCOPO']) assert.ok(tem(r, codigo), codigo);
  rc1(f.assinar('escopo', 'contrato'));
  await f.gravar();
  passou(f.assinar('escopo', 'contrato'));
  f.plano.escopo.contrato.revisao = 'R01';
  await f.gravar();
  assert.equal((await check(f)).estados.escopoAprovado, false);
});

test('metadado externo sem bytes, formato falso e falso encerramento bloqueiam produção', async (t) => {
  const f = await construirPiloto(await pasta(t), { trilhas: 'inspecao' });
  const p = f.plano;
  p.execucao.insumos['VST-OBJETO'].arquivo = '';
  const e = p.execucao.pecas['VST-REL'];
  p.pecas['VST-REL'].artefatos[0].formato = 'pdf';
  e.arquivos.principal = 'entregaveis/arquivo.pdf';
  await writeFile(path.join(f.root, e.arquivos.principal), 'Não sou um PDF.');
  p.execucao.pendencias.push({
    id: 'QA-01', descricao: 'Não conferir por texto livre', responsavel: 'Equipe fictícia',
    bloqueante: true, estado: 'resolvida', evidencia: 'a confirmar',
  });
  await f.gravar();
  const r = await check(f);
  for (const codigo of ['INSUMO_APENAS_REFERENCIADO', 'ARTEFATO_INVALIDO', 'ENCERRAMENTO_SEM_EVIDENCIA']) assert.ok(tem(r, codigo), codigo);
});

test('reutilização de artefato e ciclo no grafo são bloqueados separadamente', async (t) => {
  const f = await construirPiloto(await pasta(t));
  const p = structuredClone(f.plano);
  p.execucao.pecas['EST-PRANCHAS'].arquivos.principal = p.execucao.pecas['EST-MEM'].arquivos.principal;
  await f.gravar(p);
  const duplicado = await check(f);
  assert.ok(tem(duplicado, 'ARTEFATO_INVALIDO', 'EST-PRANCHAS'));
  const ciclo = structuredClone(f.plano);
  ciclo.pecas['BIM-MATRIZ'].dependencias.push('BIM-REL');
  ciclo.execucao.pecas['BIM-MATRIZ'].bases['BIM-REL'] = 'R00';
  await f.gravar(ciclo);
  assert.ok(tem(await check(f), 'DEPENDENCIA_CICLICA'));
});

test('dispensa fundamentada e transição comprovada integram a versão do escopo aprovado', async (t) => {
  const f = await construirPiloto(await pasta(t), { trilhas: 'estruturas' });
  const p = f.plano;
  const prova = p.matriz[0].prova;
  Object.assign(p.pecas['EST-PRANCHAS'], { estado: 'dispensada', fundamento: 'Fora do recorte da simulação', dispensa: prova });
  p.matriz[0].vigenteAte = '2001-01-01';
  p.matriz[0].transicao = { fundamento: 'Decisão de transição exclusivamente sintética', comprovante: prova };
  await f.gravar();
  const r = await check(f);
  assert.ok(r.estados.prontoDocumental, JSON.stringify(r.achados));
  passou(f.assinar('escopo', 'contrato'));
  assert.ok((await check(f)).estados.escopoAprovado);
  p.pecas['EST-PRANCHAS'].fundamento = 'Outro recorte';
  await f.gravar();
  assert.equal((await check(f)).estados.escopoAprovado, false);
});

test('gravações paralelas preservam todas as confirmações em um manifesto único', async (t) => {
  const pai = await pasta(t);
  passou(executar(pai, 'init', 'paralelo', '--trilhas', all));
  const root = path.join(pai, 'paralelo');
  const antes = await ler(manifesto(root));
  const respostas = await Promise.all(antes.insumos.map(({ id }) => new Promise((resolve) => {
    const args = ['registrar-insumo', id, '--origem', 'QA', '--rev', 'R00', '--referencia', 'fixo:' + id];
    execFile(process.execPath, [cli, ...args], { cwd: root, timeout: 25_000 }, (error) => resolve({ id, error }));
  })));
  const depois = await ler(manifesto(root));
  const preservados = depois.insumos.filter((v) => v.estado === 'registrado').map((v) => v.id).sort();
  for (const a of respostas) assert.ifError(a.error);
  assert.equal(preservados.length, 29);
  assert.deepEqual(preservados, respostas.map((v) => v.id).sort());
});

test('interromper a montagem deixa só área intermediária e permite retomar o mesmo ID', { skip: process.platform !== 'linux' }, async (t) => {
  const f = await inspecao(t);
  const fhandle = await open(f.arquivo, 'w');
  try { await fhandle.truncate(48 * 1024 * 1024); } finally { await fhandle.close(); }
  passou(f.revisar('R01'));
  const dir = path.join(f.root, 'pacotes');
  await mkdir(dir);
  const filho = spawn(process.execPath, [cli, 'pacote', 'RETOMAR'], { cwd: f.root, stdio: 'ignore' });
  const watcher = watch(dir, (_tipo, nome) => { if (nome?.startsWith('.montagem-RETOMAR--')) filho.kill('SIGKILL'); });
  let sinal;
  try {
    sinal = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { filho.kill('SIGKILL'); reject(new Error('Não apareceu o estágio de montagem.')); }, 15_000);
      filho.once('error', (err) => { clearTimeout(timer); reject(err); });
      filho.once('exit', (_code, sig) => { clearTimeout(timer); resolve(sig); });
    });
  } finally { watcher.close(); }
  assert.equal(sinal, 'SIGKILL');
  assert.equal(await jaExiste(path.join(dir, 'RETOMAR')), false);
  passou(executar(f.root, 'pacote', 'RETOMAR'));
  assert.equal(jsonOk(executar(f.root, 'verificar-pacote', 'RETOMAR', '--json')).integro, true);
});

test('regressões documentais de troca de objeto, sinalização, revisão e integridade', async (t) => {
  const f = await inspecao(t);
  rc1(f.revisar('R99', '2099-02-01'));
  const c = jsonOk(executar(f.root, 'check', '--json'));
  assert.equal(c.prontoDocumental, true);
  assert.equal(c.aptoEmissao, false);
  const inicio = await ler(manifesto(f.root));
  const divergente = structuredClone(inicio);
  divergente.trilhas.push('estruturas');
  await writeFile(manifesto(f.root), JSON.stringify(divergente));
  rc1(executar(f.root, 'check'));
  divergente.trilhas.pop();
  divergente.trabalho.id = 'objeto-diferente';
  await writeFile(manifesto(f.root), JSON.stringify(divergente));
  rc1(executar(f.root, 'check'));
  await writeFile(manifesto(f.root), JSON.stringify(inicio));
  await writeFile(f.insumo, 'Bases alteradas mantendo o mesmo rótulo.\n');
  rc1(executar(f.root, 'check'));
  await writeFile(f.arquivo, 'Nova peça mantém rótulo indevidamente.\n');
  rc1(f.revisar());
  passou(f.revisar('R01'));
  inicio.insumos.push({
    id: 'QA-01', titulo: 'Metadado não usado', estado: 'registrado', origem: 'QA', referencia: 'CONFIDENCIAL-TESTE', revisao: 'R00', motivo: '',
  });
  inicio.entregaveis = (await ler(manifesto(f.root))).entregaveis;
  await writeFile(manifesto(f.root), JSON.stringify(inicio));
  passou(executar(f.root, 'pacote', 'R01'));
  const p = path.join(f.root, 'pacotes', 'R01', 'manifesto.json');
  const m = await ler(p);
  assert.equal(m.insumos.some((k) => k.id === 'QA-01'), false);
  assert.equal(m.autorizadoParaEmissao, false);
  assert.equal(jsonOk(executar(f.root, 'verificar-pacote', 'R01', '--hash', selo(m), '--json')).integro, true);
  await writeFile(path.join(path.dirname(p), m.arquivos[0].arquivo), 'Modificada na pasta de destino');
  rc1(executar(f.root, 'verificar-pacote', 'R01', '--json'));
  const r = executar(f.root, 'check', '--dir', path.join(f.root, 'ausente'), '--json');
  rc1(r);
  assert.equal(JSON.parse(r.stdout).codigo, 'PASTA_INDISPONIVEL');
});

test('arquivos gerados com dados de caso não ficam versionáveis por padrão', async (t) => {
  const f = await inspecao(t);
  const git = (...args) => new Promise((resolve) => execFile('git', args, { cwd: f.root }, (error) => resolve(error)));
  assert.ifError(await git('init', '-q'));
  for (const p of ['engenharia.json', 'gestao/escopo.md', 'entregaveis/teste.md', 'insumos/arquivos/base.txt', '.engenharia/coordenacao.sqlite']) {
    assert.ifError(await git('check-ignore', '-q', p));
  }
  assert.equal((await git('check-ignore', '-q', 'AGENTS.md'))?.code, 1);
});

test('sem aprovação de nova matriz, não se pode importar uma conferência legada como autorização', async (t) => {
  const f = await construirPiloto(await pasta(t), { trilhas: 'inspecao' });
  const original = await readFile(manifesto(f.root));
  rc1(executar(f.root, 'producao', 'iniciar'));
  assert.deepEqual(await readFile(manifesto(f.root)), original);
  const r = await check(f);
  assert.equal(r.estados.prontoDocumental, true);
  assert.equal(r.estados.escopoAprovado, false);
  assert.ok(tem(r, 'SEM_AUTORIZACAO'));
  assert.equal(await jaExiste(lote(f.root)), false);
  assert.equal(hoje().length, 10);
});
