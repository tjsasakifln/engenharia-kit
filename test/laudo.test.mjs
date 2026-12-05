import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { numeroCnjValido, verificarLaudo } from '../src/conformidade.mjs';

// Caso sintético: pessoas, processo e fatos fictícios. Serve para exercitar o modelo, não como laudo.
const cli = fileURLToPath(new URL('../bin/engenharia-kit.mjs', import.meta.url));
const PDF = '%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n';

function registro() {
  return {
    versao: 1,
    modelo: 'laudo-pericial-judicial',
    papel: 'perito-do-juizo',
    processo: {
      numero: '0001234-94.2026.8.24.0023',
      juizo: '1ª Vara Cível fictícia',
      nomeacao: { data: '2026-03-02', folha: 'fl. 210' },
      objetoDesignado: 'Verificar a existência de infiltrações na unidade e sua origem técnica.',
    },
    perito: {
      nome: 'Perita Fictícia da Silva', titulo: 'Engenheira Civil', conselho: 'CREA', registro: '000000-0', uf: 'SC',
      responsabilidade: { tipo: 'ART', numero: 'ART-FICTICIA-1' },
    },
    imparcialidade: { impedimento: 'nenhum', suspeicao: 'nenhuma', verificadoEm: '2026-03-03',
      fundamento: 'Conferidos os arts. 144 e 145 frente às partes, advogados e empresas citadas.' },
    assistentes: [{ parte: 'autor', nome: 'Assistente fictício', indicacao: 'fl. 230' }],
    prazo: { dataLimite: '2026-05-04', fixacao: 'fl. 210', prorrogacao: null, entrega: '2026-04-28', audiencia: '2026-06-15' },
    diligencias: [{ data: '2026-03-20', local: 'Unidade fictícia', localizador: 'seção 3, p. 4',
      comunicacao: { data: '2026-03-10', comprovacao: 'fl. 240' } }],
    quesitosNosAutos: { autor: { fonte: 'fls. 231/232', quantidade: 2 }, reu: { fonte: 'fls. 235/236', quantidade: 1 } },
    quesitos: [
      { id: 'A-01', origem: 'autor', fonte: 'fl. 231', texto: 'Há infiltração?', resposta: { tipo: 'conclusiva', localizador: 'seção 8, p. 12' } },
      { id: 'A-02', origem: 'autor', fonte: 'fl. 231', texto: 'Se houver, qual a origem?', resposta: { tipo: 'conclusiva', localizador: 'seção 8, p. 12' } },
      { id: 'R-01', origem: 'reu', fonte: 'fl. 235', texto: 'Se não houver, há outro dano?', resposta: { tipo: 'prejudicado', por: 'A-01', localizador: 'seção 8, p. 13' } },
    ],
    secoes: { objeto: 'seção 2, p. 3', analise: 'seção 6, p. 7', conclusao: 'seção 7, p. 11' },
    metodo: {
      localizador: 'seção 5, p. 6',
      descricao: 'Inspeção visual sistemática com mapeamento de umidade e ensaio de estanqueidade.',
      aceitacao: 'Procedimento descrito na norma de desempenho e de uso corrente em perícias de edificações.',
      fundamentos: [{ referencia: 'NBR 15575-1:2025', item: 'item fictício X' }],
    },
    normas: [
      { referencia: 'NBR 15575-1:2025', decisao: 'aplicavel', justificativa: 'Edificação habitacional; estanqueidade em discussão.', itens: ['item fictício X'] },
      { referencia: 'NBR 5419-1:2026', decisao: 'nao-aplicavel', justificativa: 'O objeto não envolve proteção contra descargas atmosféricas.' },
    ],
    anexos: [{ id: 'Anexo 1', descricao: 'Relatório fotográfico', citadoEm: 'seção 6, p. 8' }],
    revisao: { revisor: 'Revisor Fictício', data: '2026-04-27', nota: 'Conferidos método, análise e respostas.',
      linguagemSimplesECoerente: true, dentroDaDesignacao: true, semOpiniaoPessoal: true, conclusoesDecorremDaAnalise: true },
    laudo: { arquivo: 'entregaveis/laudo.pdf' },
  };
}

async function caso(t, alterar = () => {}) {
  const base = await mkdtemp(path.join(tmpdir(), 'kit-laudo-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'trabalho');
  const acervo = path.join(base, 'normas');
  await mkdir(path.join(root, 'pericia'), { recursive: true });
  await mkdir(path.join(root, 'entregaveis'), { recursive: true });
  await mkdir(acervo);
  await writeFile(path.join(acervo, 'NBR 15575-1 2025 Edificações habitacionais Desempenho.pdf'), 'exemplar A');
  await writeFile(path.join(acervo, 'NBR 5419-1 2026 Proteção contra descargas atmosféricas.pdf'), 'exemplar B');
  await writeFile(path.join(root, 'entregaveis', 'laudo.pdf'), PDF);
  const r = registro();
  await alterar(r, { root, acervo });
  await writeFile(path.join(root, 'pericia', 'laudo.json'), JSON.stringify(r));
  return { root, acervo };
}

const req = (v, id) => v.requisitos.find((x) => x.id === id);
const tem = (v, id, trecho) => req(v, id).achados.some((a) => a.mensagem.includes(trecho));

test('L01 caso sintético completo é conforme e vincula o laudo examinado', async (t) => {
  const { root, acervo } = await caso(t);
  const v = await verificarLaudo(root, { acervo });
  assert.equal(v.conforme, true, JSON.stringify(v.requisitos.filter((x) => x.situacao !== 'atende'), null, 1));
  assert.match(v.laudo.sha256, /^[a-f0-9]{64}$/u);
  assert.equal(v.acervo.normas, 2);
});

test('L02 número CNJ confere o dígito verificador', () => {
  assert.equal(numeroCnjValido('0001234-94.2026.8.24.0023'), true);
  assert.equal(numeroCnjValido('0001234-95.2026.8.24.0023'), false);
  assert.equal(numeroCnjValido('1234-94.2026.8.24.0023'), false);
});

test('L03 quesito omitido, indeferido pelo perito ou prejudicado sem base não passam', async (t) => {
  const a = await verificarLaudo((await caso(t, (r) => r.quesitos.pop())).root);
  assert.equal(req(a, 'LPJ-06').situacao, 'nao-atende');
  assert.ok(tem(a, 'LPJ-06', '1 quesitos nos autos e 0'));
  const b = await verificarLaudo((await caso(t, (r) => { r.quesitos[1].resposta = { tipo: 'indeferido' }; })).root);
  assert.ok(tem(b, 'LPJ-06', 'só o juiz indefere'));
  const c = await verificarLaudo((await caso(t, (r) => { r.quesitos[2].resposta.por = 'R-01'; })).root);
  assert.ok(tem(c, 'LPJ-06', 'prejudicada'));
  const d = await verificarLaudo((await caso(t, (r) => { delete r.quesitos[0].resposta; })).root);
  assert.ok(tem(d, 'LPJ-06', 'sem resposta'));
});

test('L04 resposta não determinável exige motivo e o que faltou, e gera alerta', async (t) => {
  const sem = await verificarLaudo((await caso(t, (r) => { r.quesitos[1].resposta = { tipo: 'nao-determinavel', localizador: 'p. 12' }; })).root);
  assert.equal(req(sem, 'LPJ-06').situacao, 'nao-atende');
  const { root, acervo } = await caso(t, (r) => {
    r.quesitos[1].resposta = { tipo: 'nao-determinavel', localizador: 'p. 12', motivo: 'Área reformada antes da vistoria.', necessario: 'Registros anteriores à reforma.' };
  });
  const com = await verificarLaudo(root, { acervo });
  assert.equal(req(com, 'LPJ-06').situacao, 'atende');
  assert.ok(req(com, 'LPJ-06').achados.some((x) => x.nivel === 'alerta'));
});

test('L05 mesma folha para quesitos de origens diferentes é apontada', async (t) => {
  const v = await verificarLaudo((await caso(t, (r) => { r.quesitosNosAutos.reu.fonte = 'fls. 231/232'; })).root);
  assert.ok(tem(v, 'LPJ-06', 'citam a mesma folha'));
});

test('L06 diligência comunicada com menos de 5 dias não passa; 5 corridos com fim de semana geram alerta', async (t) => {
  const v = await verificarLaudo((await caso(t, (r) => { r.diligencias[0].comunicacao.data = '2026-03-16'; })).root);
  assert.equal(req(v, 'LPJ-09').situacao, 'nao-atende');
  const { root, acervo } = await caso(t, (r) => { r.diligencias[0].comunicacao.data = '2026-03-15'; });
  const w = await verificarLaudo(root, { acervo });
  assert.equal(req(w, 'LPJ-09').situacao, 'atende');
  assert.ok(tem(w, 'LPJ-09', 'dias úteis'));
  const sem = await verificarLaudo((await caso(t, (r) => { delete r.diligencias[0].comunicacao.comprovacao; })).root);
  assert.equal(req(sem, 'LPJ-09').situacao, 'pendente');
});

test('L07 prazo: entrega tardia, duas prorrogações e audiência a menos de 20 dias', async (t) => {
  const a = await verificarLaudo((await caso(t, (r) => { r.prazo.entrega = '2026-05-05'; })).root);
  assert.ok(tem(a, 'LPJ-10', 'depois do prazo'));
  const b = await verificarLaudo((await caso(t, (r) => { r.prazo.prorrogacao = [{}, {}]; })).root);
  assert.ok(tem(b, 'LPJ-10', 'única prorrogação'));
  const c = await verificarLaudo((await caso(t, (r) => { r.prazo.audiencia = '2026-05-10'; })).root);
  assert.ok(tem(c, 'LPJ-10', 'mínimo é 20'));
  const d = await verificarLaudo((await caso(t, (r) => {
    r.prazo.entrega = '2026-05-20';
    r.prazo.prorrogacao = { dataLimite: '2026-05-25', folha: 'fl. 300' };
    r.prazo.audiencia = null;
  })).root);
  assert.equal(req(d, 'LPJ-10').situacao, 'atende');
});

test('L08 método sem demonstração de aceitação ou com norma fora do acervo não passa', async (t) => {
  const a = await verificarLaudo((await caso(t, (r) => { r.metodo.aceitacao = ''; })).root);
  assert.equal(req(a, 'LPJ-05').situacao, 'pendente');
  const { root, acervo } = await caso(t, (r) => { r.metodo.fundamentos.push({ referencia: 'NBR 13752:2024', item: 'item fictício' }); });
  const b = await verificarLaudo(root, { acervo });
  assert.equal(req(b, 'LPJ-05').situacao, 'nao-atende');
  assert.ok(tem(b, 'LPJ-05', 'não está no acervo'));
  const c = await caso(t, (r) => { r.metodo.fundamentos[0].referencia = 'NBR 15575-1:2013'; });
  assert.equal(req(await verificarLaudo(c.root, { acervo: c.acervo }), 'LPJ-05').situacao, 'nao-atende');
});

test('L09 toda norma do acervo precisa de decisão de aplicabilidade', async (t) => {
  const { root, acervo } = await caso(t, (r) => { r.normas.pop(); });
  const v = await verificarLaudo(root, { acervo });
  assert.ok(tem(v, 'LPJ-14', 'NBR 5419-1: sem decisão'));
  await writeFile(path.join(acervo, '6118.pdf'), 'exemplar sem edição');
  const w = await verificarLaudo(root, { acervo });
  assert.ok(tem(w, 'LPJ-14', 'edição não identificada'));
  const sem = await verificarLaudo(root);
  assert.ok(tem(sem, 'LPJ-14', '--acervo'));
  // "INCLUI A ERRATA" é a norma; "2020 Errata 1 2021" é errata avulsa e não cria edição.
  await writeFile(path.join(acervo, 'NBR 6120 2019 Ações INCLUI A ERRATA.pdf'), 'exemplar C');
  await writeFile(path.join(acervo, 'NBR 15575-1 2025 Errata 1 2026.pdf'), 'errata');
  const x = await verificarLaudo(root, { acervo });
  assert.ok(tem(x, 'LPJ-14', 'NBR 6120: sem decisão'));
  assert.ok(!tem(x, 'LPJ-14', 'NBR 6120: edição não identificada'));
  assert.ok(!tem(x, 'LPJ-14', 'NBR 15575-1: o acervo tem mais de uma edição'));
});

test('L10 assinatura, ART ou RRT e processo', async (t) => {
  const a = await verificarLaudo((await caso(t, (r) => { r.perito.conselho = 'CAU'; })).root);
  assert.ok(tem(a, 'LPJ-13', 'RRT'));
  const b = await verificarLaudo((await caso(t, (r) => { delete r.perito.responsabilidade; })).root);
  assert.equal(req(b, 'LPJ-13').situacao, 'pendente');
  const c = await verificarLaudo((await caso(t, (r) => { r.processo.numero = '0001234-11.2026.8.24.0023'; })).root);
  assert.equal(req(c, 'LPJ-01').situacao, 'nao-atende');
  const d = await verificarLaudo((await caso(t, async (_, { root }) => { await writeFile(path.join(root, 'entregaveis', 'laudo.pdf'), 'texto'); })).root);
  assert.equal(req(d, 'LPJ-12').situacao, 'nao-atende');
});

test('L11 imparcialidade e revisão independente', async (t) => {
  const a = await verificarLaudo((await caso(t, (r) => { r.imparcialidade.suspeicao = 'amizade íntima com o autor'; })).root);
  assert.equal(req(a, 'LPJ-02').situacao, 'nao-atende');
  const b = await verificarLaudo((await caso(t, (r) => { r.revisao.revisor = '  PERITA ficticia da silva '; })).root);
  assert.ok(tem(b, 'LPJ-15', 'distinto do perito'));
  const c = await verificarLaudo((await caso(t, (r) => { r.revisao.dentroDaDesignacao = false; })).root);
  assert.equal(req(c, 'LPJ-08').situacao, 'pendente');
});

test('L12 padrão de falhas de um laudo real é detectado', async (t) => {
  // Reproduz, com dados fictícios, falhas observadas na calibração: sem método nem norma,
  // sem folha da comunicação da vistoria, sem ART e a mesma folha para os quesitos das duas partes.
  const { root, acervo } = await caso(t, (r) => {
    r.metodo = undefined;
    delete r.diligencias[0].comunicacao.comprovacao;
    delete r.perito.responsabilidade;
    r.quesitosNosAutos.reu.fonte = r.quesitosNosAutos.autor.fonte;
    r.normas = [];
  });
  const v = await verificarLaudo(root, { acervo });
  assert.equal(v.conforme, false);
  for (const id of ['LPJ-05', 'LPJ-06', 'LPJ-09', 'LPJ-13', 'LPJ-14']) assert.notEqual(req(v, id).situacao, 'atende', id);
});

test('L13 CLI: modelo novo fica pendente e o parecer é gravado', async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), 'kit-laudo-cli-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const run = (...a) => spawnSync(process.execPath, [cli, 'laudo', ...a], { cwd: base, encoding: 'utf8', timeout: 15_000 });
  assert.equal(run('modelo').status, 0);
  assert.notEqual(run('modelo').status, 0, 'não sobrescreve o registro');
  const r = run('verificar', '--parecer');
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /LPJ-06 \[PENDENTE\]/u);
  assert.match(await readFile(path.join(base, 'pericia', 'conformidade.md'), 'utf8'), /Parecer de conformidade/u);
  const j = JSON.parse(run('verificar', '--json').stdout);
  assert.equal(j.conforme, false);
  assert.equal(j.resumo.atende + j.resumo.pendente + j.resumo.naoAtende, j.resumo.total);
});
