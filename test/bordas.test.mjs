// Casos de borda da segunda revisão adversarial (v0.2.2).
// Cada teste reproduz um caminho que a v0.2.1 aceitava indevidamente.
import assert from 'node:assert/strict';
import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { assinarPiloto, construirPiloto, executar, passou } from '../exemplos/piloto-sintetico.mjs';
import { verificarFormato } from '../src/formatos.mjs';
import { canonico, selo } from '../src/io.mjs';
import { autoriza, carregarConfianca } from '../src/autoridade.mjs';
import { avaliarProducao } from '../src/producao.mjs';

const ler = async (p) => JSON.parse(await readFile(p, 'utf8'));
const tem = (r, codigo, id) => r.achados.some((v) => v.codigo === codigo && (id === undefined || v.id === id));
const registroDe = (root) => path.join(root, '.engenharia/producao/registro.json');

async function pasta(t) {
  const d = await mkdtemp(path.join(tmpdir(), 'kit-borda-'));
  t.after(() => rm(d, { recursive: true, force: true }));
  return d;
}

// Acrescenta ao registro um evento assinado fora da CLI, como faria um portador de chave válida.
async function forjar(f, ator, campos) {
  const reg = registroDe(f.root);
  const eventos = await ler(reg);
  const conf = await ler(f.confianca);
  const politica = selo(conf);
  const corpo = {
    versao: 1, seq: eventos.length + 1, anterior: eventos.at(-1)?.hash ?? null, ator, dados: {}, politica,
    quando: new Date().toISOString(), ...campos,
  };
  const chave = createPrivateKey(await readFile(f.chaves[ator]));
  const payload = { ...corpo, assinatura: sign(null, Buffer.from(canonico(corpo)), chave).toString('base64') };
  const evento = { ...payload, hash: selo(payload) };
  await writeFile(reg, JSON.stringify([...eventos, evento], null, 2) + '\n');
  return evento;
}

async function restringir(f, ator, trilhas) {
  const conf = await ler(f.confianca);
  conf.atores.find((a) => a.id === ator).trilhas = trilhas;
  await writeFile(f.confianca, JSON.stringify(conf, null, 2));
}

test('B01 · autoria assinada com trilhas parciais não vale para peça de outra trilha', async (t) => {
  const f = await construirPiloto(await pasta(t));
  // Um autor habilitado só em estruturas.
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const conf = await ler(f.confianca);
  conf.atores.push({ id: 'autor-est', papeis: ['autor'], trilhas: ['estruturas'], credencial: 'Autor restrito fictício',
    desde: '2000-01-01', ate: '2099-01-01', chavePublica: publicKey.export({ type: 'spki', format: 'pem' }) });
  await writeFile(f.confianca, JSON.stringify(conf, null, 2));
  const chave = path.join(f.autoridades, 'autor-est.pem');
  await writeFile(chave, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  f.chaves['autor-est'] = chave;
  passou(f.assinar('escopo', 'contrato'));
  for (const tr of f.plano.escopo.trilhas) passou(f.assinar('inicio', 'autor', tr));
  // A CLI recusa, mas um evento forjado com trilhas=['estruturas'] para BIM-MATRIZ tem assinatura válida.
  assert.equal(f.assinar('autor', 'autor-est', 'BIM-MATRIZ').status, 1);
  const antes = (await avaliarProducao(f.root, { confianca: f.confianca }));
  const alvo = antes.alvosAutor.get('BIM-MATRIZ');
  assert.ok(alvo);
  await forjar(f, 'autor-est', { tipo: 'autor', objeto: 'BIM-MATRIZ', alvo, trilhas: ['estruturas'] });
  const r = (await avaliarProducao(f.root, { confianca: f.confianca })).relatorio;
  assert.equal(r.pecas.find((v) => v.id === 'BIM-MATRIZ').autoria, null, 'autoria fora da trilha aceita');
  assert.ok(tem(r, 'AUTORIA_NAO_CONFIRMADA', 'BIM-MATRIZ'));
});

test('B02 · emissor restrito a uma trilha não autoriza pacote com peças de outra', async (t) => {
  const f = await construirPiloto(await pasta(t));
  // Restringe antes de qualquer assinatura: mudar o registro muda a política e invalida eventos anteriores.
  await restringir(f, 'emissor', ['estruturas']);
  assinarPiloto(f, { liberar: false });
  const k = await avaliarProducao(f.root, { confianca: f.confianca });
  assert.ok(k.manifesto);
  assert.equal(f.assinar('liberar', 'emissor').status, 1);
  await forjar(f, 'emissor', {
    tipo: 'liberar', objeto: k.manifesto.lote, alvo: selo(k.manifesto), trilhas: ['estruturas'],
    dados: { manifesto: k.manifesto, revisoes: {} },
  });
  const r = (await avaliarProducao(f.root, { confianca: f.confianca })).relatorio;
  assert.equal(r.aptoNoEnsaio, false, 'liberação parcial aceita no check');
  assert.equal(f.pr('pacote', '--ensaio', '--json').status, 1);
});

test('B03 · verificador independente rejeita autorização cujas trilhas não cobrem as peças', async (t) => {
  const f = await construirPiloto(await pasta(t));
  assinarPiloto(f);
  const m = JSON.parse(passou(f.pr('pacote', '--ensaio', '--json')).stdout);
  passou(f.pr('verificar', m.destino));
  // Mesmo pacote, autorização reassinada por emissor restrito com trilhas parciais.
  const copia = path.join(path.dirname(f.root), 'copia-forjada');
  await cp(m.destino, copia, { recursive: true });
  await restringir(f, 'emissor', ['estruturas']);
  const doc = await ler(path.join(copia, 'manifesto.json'));
  const { assinatura, hash, ...corpo } = doc.autorizacao;
  corpo.trilhas = ['estruturas'];
  corpo.politica = selo(await ler(f.confianca));
  doc.manifesto.politica = corpo.politica;
  corpo.alvo = selo(doc.manifesto);
  corpo.dados = { ...corpo.dados, manifesto: doc.manifesto };
  const chave = createPrivateKey(await readFile(f.chaves.emissor));
  const payload = { ...corpo, assinatura: sign(null, Buffer.from(canonico(corpo)), chave).toString('base64') };
  doc.autorizacao = { ...payload, hash: selo(payload) };
  await writeFile(path.join(copia, 'manifesto.json'), JSON.stringify(doc, null, 2) + '\n');
  const r = executar(f.root, 'producao', 'verificar', copia, '--confianca', f.confianca, '--json');
  assert.equal(r.status, 1, 'autorização parcial aceita pelo verificador: ' + r.stdout);
});

test('B04 · confirmação de início anterior ao início declarado da responsabilidade é recusada', async (t) => {
  const f = await construirPiloto(await pasta(t));
  const futuro = new Date(Date.now() + 3 * 86400000).toISOString();
  for (const tr of f.plano.escopo.trilhas) f.plano.responsabilidades[tr].inicioEm = futuro;
  await f.gravar();
  passou(f.assinar('escopo', 'contrato'));
  const r = f.assinar('inicio', 'autor', 'estruturas');
  assert.equal(r.status, 1, 'início confirmado antes da data declarada: ' + r.stdout);
  const k = await avaliarProducao(f.root, { confianca: f.confianca });
  const alvo = k.alvosInicio.get('estruturas');
  await forjar(f, 'autor', { tipo: 'inicio', objeto: 'estruturas', alvo, trilhas: ['estruturas'] });
  const rel = (await avaliarProducao(f.root, { confianca: f.confianca })).relatorio;
  assert.ok(tem(rel, 'INICIO_NAO_CONFIRMADO', 'estruturas'));
});

test('B05 · revisão independente compara a pessoa (credencial), não só o identificador do ator', async (t) => {
  const f = await construirPiloto(await pasta(t));
  // O mesmo profissional cadastrado com um segundo ID e outra chave.
  const conf = await ler(f.confianca);
  const credAutor = conf.atores.find((a) => a.id === 'autor').credencial;
  conf.atores.find((a) => a.id === 'revisor').credencial = ' ' + credAutor.toUpperCase() + ' ';
  await writeFile(f.confianca, JSON.stringify(conf, null, 2));
  passou(f.assinar('escopo', 'contrato'));
  for (const tr of f.plano.escopo.trilhas) passou(f.assinar('inicio', 'autor', tr));
  passou(f.assinar('autor', 'autor', 'EST-MEM'));
  const r = f.assinar('revisao', 'revisor', 'EST-MEM', 'Autorrevisão por outro ID');
  assert.equal(r.status, 1, 'autorrevisão aceita com segundo ID: ' + r.stdout);
});

test('B06 · vigência do ator respeita o fuso declarado no registro de confiança', async () => {
  const { publicKey } = generateKeyPairSync('ed25519');
  const dir = await mkdtemp(path.join(tmpdir(), 'kit-fuso-'));
  try {
    const arq = path.join(dir, 'conf.json');
    const doc = { versao: 1, ambiente: 'ensaio', organizacao: 'Teste', perfis: [], fuso: '-03:00', atores: [{
      id: 'a', papeis: ['autor'], trilhas: ['*'], credencial: 'X', desde: '2027-01-01', ate: '2027-01-31',
      chavePublica: publicKey.export({ type: 'spki', format: 'pem' }) }] };
    await writeFile(arq, JSON.stringify(doc));
    const conf = await carregarConfianca(arq);
    // 31/12 21h em Brasília já é 01/01 em UTC: ainda não começou.
    assert.equal(autoriza(conf, 'a', 'autor', ['x'], '2027-01-01T00:30:00.000Z'), false);
    assert.equal(autoriza(conf, 'a', 'autor', ['x'], '2027-01-01T03:00:00.000Z'), true);
    // 31/01 22h em Brasília é 01/02 em UTC: ainda vigente.
    assert.equal(autoriza(conf, 'a', 'autor', ['x'], '2027-02-01T01:00:00.000Z'), true);
    assert.equal(autoriza(conf, 'a', 'autor', ['x'], '2027-02-01T03:00:00.000Z'), false);
    doc.fuso = '-3';
    await writeFile(arq, JSON.stringify(doc));
    await assert.rejects(carregarConfianca(arq), /fuso/u);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('B07 · pacote interno não escapa da checagem do aviso ao remover "tipo"', async (t) => {
  const pai = await pasta(t);
  passou(executar(pai, 'init', 'obra', '--trilhas', 'inspecao', '--finalidade', 'Teste isolado'));
  const root = path.join(pai, 'obra');
  await writeFile(path.join(root, 'insumos', 'base.txt'), 'INSUMO\n');
  for (const id of ['VST-OBJETO', 'VST-CAMPO']) {
    passou(executar(root, 'registrar-insumo', id, '--origem', 'QA', '--rev', 'R00', '--referencia', 'insumos/base.txt'));
  }
  await writeFile(path.join(root, 'entregaveis', 'teste.md'), 'PEÇA\n');
  const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  passou(executar(root, 'registrar-revisao', 'VST-REL', '--arquivo', 'entregaveis/teste.md', '--rev', 'R00',
    '--responsavel', 'A', '--revisor', 'B', '--data', ontem));
  passou(executar(root, 'pacote', 'P01'));
  const dir = path.join(root, 'pacotes', 'P01');
  const m = await ler(path.join(dir, 'manifesto.json'));
  delete m.tipo;
  delete m.autorizadoParaEmissao;
  await writeFile(path.join(dir, 'manifesto.json'), JSON.stringify(m, null, 2) + '\n');
  await writeFile(path.join(dir, 'README.md'), '# Pacote · P01\n\n**Autorizado para emissão.**\n');
  const r = executar(root, 'verificar-pacote', 'P01', '--json');
  assert.equal(r.status, 1, 'aviso trocado e aceito como legado: ' + r.stdout);
});

test('B08 · formatos textuais conferem o arquivo inteiro, não só os primeiros 64 KiB', async (t) => {
  const d = await pasta(t);
  const cabeca = Buffer.from('# Memória\n' + 'texto válido\n'.repeat(6000));
  assert.ok(cabeca.length > 65536);
  for (const tipo of ['md', 'txt', 'csv', 'dxf']) {
    const inicio = tipo === 'csv' ? 'a;b\n' : tipo === 'dxf' ? '0\nSECTION\n' : '';
    const ok = path.join(d, 'ok.' + tipo);
    await writeFile(ok, Buffer.concat([Buffer.from(inicio), cabeca]));
    assert.equal(await verificarFormato(ok, tipo), true, tipo + ' válido recusado');
    const binario = path.join(d, 'bin.' + tipo);
    await writeFile(binario, Buffer.concat([Buffer.from(inicio), cabeca, Buffer.from([0, 0xff, 0xfe, 0])]));
    assert.equal(await verificarFormato(binario, tipo), false, tipo + ' com cauda binária aceito');
    const utf8Quebrado = path.join(d, 'utf.' + tipo);
    await writeFile(utf8Quebrado, Buffer.concat([Buffer.from(inicio), cabeca, Buffer.from([0xc3])]));
    assert.equal(await verificarFormato(utf8Quebrado, tipo), false, tipo + ' com UTF-8 truncado aceito');
  }
  // Caractere multibyte cortado exatamente na fronteira do bloco continua válido.
  const fronteira = path.join(d, 'fronteira.md');
  await writeFile(fronteira, Buffer.concat([Buffer.alloc(65535, 0x61), Buffer.from('ção\n')]));
  assert.equal(await verificarFormato(fronteira, 'md'), true);
});

test('B09 · insumo local citado como ./insumos/ continua fixado por SHA-256; grafias ambíguas são recusadas', async (t) => {
  const pai = await pasta(t);
  passou(executar(pai, 'init', 'obra', '--trilhas', 'inspecao', '--finalidade', 'Teste isolado'));
  const root = path.join(pai, 'obra');
  await writeFile(path.join(root, 'insumos', 'base.txt'), 'INSUMO v1\n');
  await writeFile(path.join(root, 'entregaveis', 'p.md'), 'PEÇA\n');
  for (const ref of ['Insumos/base.txt', 'insumos\\base.txt', './insumos/ausente.txt']) {
    assert.equal(executar(root, 'registrar-insumo', 'VST-OBJETO', '--origem', 'QA', '--rev', 'R00', '--referencia', ref).status, 1, ref);
  }
  for (const id of ['VST-OBJETO', 'VST-CAMPO']) {
    passou(executar(root, 'registrar-insumo', id, '--origem', 'QA', '--rev', 'R00', '--referencia', './insumos/base.txt'));
  }
  const m = await ler(path.join(root, 'engenharia.json'));
  assert.equal(m.insumos[0].referencia, 'insumos/base.txt');
  const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  passou(executar(root, 'registrar-revisao', 'VST-REL', '--arquivo', 'entregaveis/p.md', '--rev', 'R00',
    '--responsavel', 'A', '--revisor', 'B', '--data', ontem));
  passou(executar(root, 'check'));
  await writeFile(path.join(root, 'insumos', 'base.txt'), 'INSUMO v2 alterado\n');
  assert.equal(executar(root, 'check').status, 1, 'insumo alterado após a conferência passou no check');
  // Manifesto editado à mão com a grafia antiga também é fixado.
  m.insumos.forEach((v) => { v.referencia = './insumos/base.txt'; });
  await writeFile(path.join(root, 'engenharia.json'), JSON.stringify(m, null, 2) + '\n');
  assert.equal(executar(root, 'check').status, 1);
});
