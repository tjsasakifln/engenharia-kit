import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { copyFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { arquivoLocal, escreverAtomico, escreverNovo, info, json, lerJson, pastaLocal, resumoArquivo, selo, sincronizar } from './io.mjs';
import { carregarManifesto, digest, objeto, slug } from './manifesto.mjs';
import { anexarEvento, carregarConfianca, encontrarEvento, lerRegistro, mesmaPessoa, mesmasTrilhas, verificarEvento } from './autoridade.mjs';
import { codigoPacote, copiarConferido, publicarPasta, validarArquivosPacote } from './pacotes.mjs';
import { catalogosProducao, lerPlano, texto, validarEscopo } from './planejamento.mjs';
import { validarExecucao } from './evidencias.mjs';
import { serializar } from './transacao.mjs';

const ARQUIVO = 'manifesto.json';
const SAIDAS = 'emissoes';
const DOSSIES = '.engenharia/producao/dossies';
const OBJETOS = '.engenharia/producao/objetos';
const tiposAcao = new Set(['escopo', 'inicio', 'autor', 'revisao', 'coordenacao', 'liberar']);
const tiposRegistro = new Set(['remessa', 'revogacao', 'substituicao']);

async function carregar(codigo, fn) {
  try { return await fn(); }
  catch (error) { throw Object.assign(new Error(error.message, { cause: error }), { codigo }); }
}

function retirada(eventos, lote, digestLote) {
  return eventos.findLast((e) => ['revogacao', 'substituicao'].includes(e.tipo) &&
    e.objeto === lote && e.dados.manifesto === digestLote);
}

// A confirmação de início não pode anteceder o início declarado da responsabilidade técnica.
const inicioNoPrazo = (e, r) => Date.parse(e.quando) >= Date.parse(r?.inicioEm);

function projetarManifesto(d, ambiente) {
  const e = d.escopo.escopo;
  return {
    versao: 1, tipo: 'autorizacao-de-pacote', ambiente, politica: d.politica, dossie: selo(d),
    trabalho: e.trabalho.id, lote: d.lote, fase: e.trabalho.fase, uso: e.uso, destinatario: e.destinatario,
    arquivos: d.pecas.flatMap((v) => v.artefatos.filter((a) => a.visibilidade === 'externa').map((a) => ({
      id: v.id, revisao: v.revisao, papel: a.papel, arquivo: 'arquivos/' + v.id + '/' + a.papel + '.' + a.formato,
      sha256: a.sha256, bytes: a.bytes,
    }))),
  };
}

export async function avaliarProducao(root, opts) {
  const conf = await carregar('CONFIANCA_INVALIDA', () => carregarConfianca(opts.confianca, root, opts.hashConfianca));
  const evs = await carregar('REGISTRO_INVALIDO', () => lerRegistro(root, conf, opts.cabeca));
  const [m, p, c] = await Promise.all([carregar('MANIFESTO_INVALIDO', () => carregarManifesto(root)),
    carregar('PLANO_INDISPONIVEL', () => lerPlano(root)), catalogosProducao()]);
  const achados = [];
  const add = (etapa, codigo, id, mensagem, campo) => achados.push({
    nivel: 'bloqueio', etapa, codigo, id, mensagem, ...(campo ? { campo } : {}),
  });
  const esc = await validarEscopo(root, m, p, c, conf, add);
  const escopoValido = Boolean(esc && !achados.some((i) => i.etapa === 'escopo'));
  const exec = esc ? await validarExecucao(root, m, p, c, esc, add) : null;
  const documental = Boolean(escopoValido && exec?.pecas.size === esc.ativas.size &&
    !achados.some((i) => i.etapa === 'verificacao'));
  const escopo = escopoValido && encontrarEvento(evs, conf, 'escopo', m.trabalho.id, esc.hash, m.trilhas);
  if (!escopo) add('escopo', 'ESCOPO_NAO_APROVADO', null, 'A versão atual do escopo não tem aprovação verificável.');
  const inicios = new Map();
  const alvosInicio = new Map();
  for (const t of m.trilhas) {
    const alvo = escopo && selo({ escopo: escopo.hash, trilha: t });
    if (alvo) alvosInicio.set(t, alvo);
    const resp = p.responsabilidades[t];
    const a = alvo && encontrarEvento(evs, conf, 'inicio', t, alvo, [t], (r) => r.ator === resp.ator && inicioNoPrazo(r, resp));
    if (a) inicios.set(t, a);
    else add('inicio', 'INICIO_NAO_CONFIRMADO', t, 'Falta confirmação do responsável desta trilha no escopo atual.');
  }
  const autores = new Map();
  const revisores = new Map();
  const alvosAutor = new Map();
  const alvosRevisor = new Map();
  for (const [id, v] of esc?.ativas ?? []) {
    const prod = exec?.pecas.get(id);
    const comInicio = inicios.get(v.trilha);
    const alvo = prod && comInicio && selo({ peca: prod.hash, inicio: comInicio.hash });
    if (alvo) alvosAutor.set(id, alvo);
    const u = alvo && encontrarEvento(evs, conf, 'autor', id, alvo, [v.trilha]);
    if (u) autores.set(id, u);
    else add('autoria', 'AUTORIA_NAO_CONFIRMADA', id, 'Sem autoria assinada na base atual da peça.');
    const rv = u && selo({ peca: prod.hash, autoria: u.hash });
    if (rv) alvosRevisor.set(id, rv);
    const a = rv && encontrarEvento(evs, conf, 'revisao', id, rv, [v.trilha],
      (r) => (!p.escopo.revisaoIndependente || !mesmaPessoa(conf, r.ator, u.ator)) && texto(r.dados.nota));
    if (a) revisores.set(id, a);
    else add('revisao', 'REVISAO_NAO_CONFIRMADA', id, 'Falta decisão técnica assinada para a peça e a revisão atuais.');
  }
  const revisado = documental && revisores.size === esc.ativas.size && inicios.size === m.trilhas.length;
  const alvoCoord = revisado && selo({
    escopo: escopo.hash, inicios: [...inicios.values()].map((e) => e.hash),
    revisores: [...revisores.values()].map((e) => e.hash),
    pendencias: exec.pendencias,
  });
  const coord = alvoCoord && encontrarEvento(evs, conf, 'coordenacao', m.trabalho.id, alvoCoord, m.trilhas, (r) => texto(r.dados.nota));
  if (!coord) add('coordenacao', 'COORDENACAO_NAO_CONFIRMADA', null, 'O conjunto e o fechamento das pendências ainda precisam de coordenação assinada.');

  let dossie, manifesto, liberacao;
  if (coord) {
    dossie = {
      versao: 1, politica: conf.hash, lote: p.execucao.lote, escopo: esc.baseline, provasEscopo: esc.provas,
      pecas: [...exec.pecas.values()], pendencias: exec.pendencias,
      decisoes: [escopo, ...inicios.values(), ...autores.values(), ...revisores.values(), coord].map((e) => e.hash),
    };
    manifesto = projetarManifesto(dossie, conf.doc.ambiente);
    const alvo = selo(manifesto);
    liberacao = encontrarEvento(evs, conf, 'liberar', manifesto.lote, alvo, m.trilhas, (e) => selo(e.dados.manifesto) === alvo);
    if (retirada(evs, manifesto.lote, alvo)) {
      add('liberacao', 'LOTE_RETIRADO', manifesto.lote, 'Autorização retirada ou substituída. Use novo lote para outro conjunto.');
      liberacao = null;
    }
    for (const problema of conflitosHistoricos(evs, manifesto)) add('liberacao', problema.codigo, problema.id, problema.mensagem);
  }
  if (!liberacao) add('liberacao', 'SEM_AUTORIZACAO', null, 'O conjunto atual não tem autorização de emissão verificável.');
  const autorizado = Boolean(liberacao && !achados.some((v) => v.etapa === 'liberacao'));
  return {
    m, p, conf, evs, esc, exec, escopoValido, escopo, alvosInicio, alvosAutor, alvosRevisor, autores, alvoCoord, dossie, manifesto, liberacao,
    relatorio: {
      versao: 1, modo: 'producao', ambiente: conf.doc.ambiente,
      aptoEmissao: autorizado && conf.doc.ambiente === 'operacional',
      aptoNoEnsaio: autorizado && conf.doc.ambiente === 'ensaio',
      trabalho: m.trabalho.id, lote: p?.execucao?.lote ?? null, politica: conf.hash, cabeca: evs.at(-1)?.hash ?? null,
      estados: { escopoAprovado: Boolean(escopo), inicioConfirmado: inicios.size === m.trilhas.length,
        prontoDocumental: documental, revisadoTecnicamente: revisado, coordenado: Boolean(coord), autorizado },
      pecas: [...(esc?.ativas ?? [])].map(([id, v]) => ({ id, trilha: v.trilha, verificavel: exec?.pecas.has(id) ?? false,
        autoria: autores.get(id)?.hash ?? null, revisao: revisores.get(id)?.hash ?? null })),
      achados,
    },
  };
}

function conflitosHistoricos(eventos, atual) {
  const problemas = [];
  for (const e of eventos.filter((v) => v.tipo === 'liberar')) {
    const anterior = e.dados.manifesto;
    if (!anterior || anterior.trabalho !== atual.trabalho) continue;
    if (anterior.lote.toLowerCase() === atual.lote.toLowerCase() && e.alvo !== selo(atual)) {
      problemas.push({ codigo: 'LOTE_REUTILIZADO', id: atual.lote, mensagem: 'O código do lote já identifica outro conjunto autorizado.' });
    }
    // A impressão técnica inclui artefatos internos, bases e evidências privadas.
    const bases = e.dados.revisoes;
    if (!objeto(bases)) continue;
    for (const a of atual.arquivos) {
      const b = anterior.arquivos?.find((v) => v.id === a.id && v.revisao.toLowerCase() === a.revisao.toLowerCase() && v.papel === a.papel);
      if (b && b.sha256 !== a.sha256) problemas.push({
        codigo: 'REVISAO_REUTILIZADA', id: a.id, mensagem: 'Já houve autorização desta revisão e papel com bytes diferentes.',
      });
    }
  }
  return problemas;
}

function formatoRevisoes(ctx) {
  return Object.fromEntries([...ctx.exec.pecas].map(([id, v]) => [id, {
    revisao: v.revisao,
    sha256: selo(v.artefatos.map(({ papel, formato, sha256, bytes }) => ({ papel, formato, sha256, bytes }))),
  }]));
}

function revisoesIncompativeis(ctx) {
  const agora = formatoRevisoes(ctx);
  for (const e of ctx.evs) {
    if (e.tipo !== 'liberar' || e.dados.manifesto?.trabalho !== ctx.m.trabalho.id) continue;
    for (const [id, v] of Object.entries(agora)) {
      const anterior = e.dados.revisoes?.[id];
      if (anterior?.revisao.toLowerCase() === v.revisao.toLowerCase() && anterior.sha256 !== v.sha256) {
        throw new Error('A revisão de ' + id + ' já identificava um conjunto diferente de artefatos.');
      }
    }
  }
  return agora;
}

async function arquivarObjeto(root, a, origem) {
  const rel = OBJETOS + '/' + a.sha256;
  const antigo = await arquivoLocal(root, rel, { opcional: true });
  if (antigo) {
    const x = await resumoArquivo(antigo);
    if (x.sha256 !== a.sha256 || x.bytes !== a.bytes) throw new Error('Objeto histórico alterado. Restaure a cópia íntegra.');
    return;
  }
  const pai = await pastaLocal(root, OBJETOS);
  const tmp = path.join(pai, '.obj-' + randomUUID());
  try {
    await copyFile(await arquivoLocal(root, origem), tmp, constants.COPYFILE_EXCL);
    const x = await resumoArquivo(tmp);
    if (x.sha256 !== a.sha256 || x.bytes !== a.bytes) throw new Error('A evidência mudou durante o arquivamento.');
    await sincronizar(tmp);
    await rename(tmp, path.join(pai, a.sha256));
    await sincronizar(pai, true);
  } finally { await rm(tmp, { force: true }); }
}

async function arquivarDossie(root, ctx) {
  const d = ctx.dossie;
  await pastaLocal(root, '.engenharia/producao', 0o700);
  const guardados = new Set();
  for (const [a, origem] of relacaoObjetos(d)) {
    if (guardados.has(a.sha256)) continue;
    await arquivarObjeto(root, a, origem);
    guardados.add(a.sha256);
  }
  const rel = DOSSIES + '/' + ctx.manifesto.dossie + '.json';
  const anterior = await arquivoLocal(root, rel, { opcional: true });
  if (anterior) {
    if (selo(await lerJson(anterior, 'Dossiê')) !== ctx.manifesto.dossie) throw new Error('Dossiê histórico alterado.');
    return;
  }
  await escreverAtomico(root, rel, json(d));
}

function* relacaoObjetos(d) {
  for (const a of Object.values(d.provasEscopo)) yield [a, a.arquivo];
  for (const v of d.pecas) {
    for (const a of v.insumos) yield [a, a.arquivo];
    for (const a of v.artefatos) {
      yield [a, a.origem];
      for (const val of a.validacoes) yield [val.prova, val.prova.arquivo];
    }
  }
}

export async function assinarProducao(root, tipo, id, opts) {
  if (!tiposAcao.has(tipo)) throw new Error('Ato de produção desconhecido.');
  return await serializar(root, async () => {
    const k = await avaliarProducao(root, opts);
    const { ator, chave, nota } = opts;
    let alvo, trilhas = k.m.trilhas, dados = {}, antes;
    if (tipo === 'escopo') {
      if (id !== undefined) throw new Error('O ato de escopo não recebe ID.');
      id = k.m.trabalho.id;
      alvo = k.escopoValido && k.esc.hash;
    } else if (tipo === 'inicio') {
      alvo = k.alvosInicio.get(id);
      trilhas = [id];
      const resp = k.p.responsabilidades?.[id];
      if (resp?.ator !== ator) throw new Error('O início deve ser confirmado pelo responsável indicado no escopo.');
      if (Date.parse(resp.inicioEm) > Date.now()) {
        throw new Error('O início declarado da responsabilidade (' + resp.inicioEm + ') ainda não chegou.');
      }
    } else if (tipo === 'autor' || tipo === 'revisao') {
      alvo = (tipo === 'autor' ? k.alvosAutor : k.alvosRevisor).get(id);
      trilhas = [k.esc?.ativas.get(id)?.trilha];
      if (tipo === 'revisao') {
        if (!texto(nota)) throw new Error('Registre em --nota a decisão técnica e seus limites.');
        const autor = k.autores.get(id)?.ator;
        if (k.p.escopo?.revisaoIndependente && autor !== undefined && mesmaPessoa(k.conf, autor, ator)) {
          throw new Error('O escopo exige revisor distinto do autor, inclusive pela credencial.');
        }
        dados = { nota };
      }
    } else if (tipo === 'coordenacao') {
      if (id !== undefined) throw new Error('O ato de coordenação não recebe ID.');
      if (!texto(nota)) throw new Error('Registre em --nota o alcance da coordenação.');
      id = k.m.trabalho.id;
      alvo = k.alvoCoord;
      dados = { nota };
    } else {
      if (id !== undefined) throw new Error('A autorização usa o lote do plano, sem argumento posicional.');
      id = k.manifesto?.lote;
      if (k.relatorio.achados.some((v) => v.etapa === 'liberacao' && v.codigo !== 'SEM_AUTORIZACAO')) {
        throw new Error('O lote conflita com o histórico. Consulte "producao check".');
      }
      alvo = k.manifesto && selo(k.manifesto);
      if (alvo) {
        dados = { manifesto: k.manifesto, revisoes: revisoesIncompativeis(k) };
        antes = async () => {
          await arquivarDossie(root, k);
          const atual = await avaliarProducao(root, opts);
          if (!atual.manifesto || selo(atual.manifesto) !== alvo) throw new Error('O conjunto mudou durante a preparação da autorização.');
        };
      }
    }
    if (!alvo) throw new Error('Pré-condições deste ato não atendidas. Consulte "producao check --json".');
    return await anexarEvento(root, k.evs, k.conf, { tipo, objeto: id, alvo, ator, trilhas, dados }, chave, antes);
  });
}

// A autorização precisa cobrir a trilha de cada peça entregue, segundo o catálogo desta versão do kit.
async function trilhasCobertas(m, e) {
  const { todos } = await catalogosProducao();
  if (!Array.isArray(m.arquivos)) return false;
  return m.arquivos.every((a) => objeto(a) && e.trilhas.includes(todos.get(a.id)?.trilha));
}

async function verificarPasta(root, conf, esperado) {
  const f = await arquivoLocal(root, ARQUIVO);
  const doc = await lerJson(f, 'Manifesto de autorização');
  const { manifesto: m, autorizacao: e } = objeto(doc) ? doc : {};
  // Só o conteúdo assinado pode constar. Chave adicional seria texto não autorizado dentro do pacote.
  if (!objeto(doc) || Object.keys(doc).sort().join() !== 'autorizacao,manifesto' ||
      !objeto(e) || !objeto(e.dados) || !objeto(e.dados.manifesto) || !objeto(m) || m.versao !== 1 || m.tipo !== 'autorizacao-de-pacote' || m.ambiente !== conf.doc.ambiente ||
      m.politica !== conf.hash || !codigoPacote(m.lote) || !slug(m.trabalho) || !digest(m.dossie) ||
      e.tipo !== 'liberar' || e.objeto !== m.lote || e.politica !== conf.hash ||
      e.alvo !== selo(m) || selo(e.dados?.manifesto) !== e.alvo || !verificarEvento(e, conf)) {
    throw new Error('Manifesto ou autorização não verificável com esta política independente.');
  }
  if (!await trilhasCobertas(m, e)) throw new Error('A autorização não cobre a trilha de todas as peças do pacote.');
  if (esperado !== undefined && (!digest(esperado) || esperado !== e.alvo)) throw new Error('Selo diferente do esperado.');
  await validarArquivosPacote(root, m.arquivos, [ARQUIVO]);
  return { manifesto: m, autorizacao: e, hash: e.alvo };
}

export async function verificarEmissao(pasta, opts) {
  const conf = await carregarConfianca(opts.confianca, pasta, opts.hashConfianca);
  const r = await verificarPasta(pasta, conf, opts.hash);
  return { integro: true, autorizacaoVerificada: true, ambiente: conf.doc.ambiente, manifesto: r.manifesto,
    hash: r.hash, situacao: 'historico-nao-consultado' };
}

export async function montarEmissao(root, opts) {
  return await serializar(root, async () => {
    const k = await avaliarProducao(root, opts);
    if (!(opts.ensaio ? k.relatorio.aptoNoEnsaio : k.relatorio.aptoEmissao)) {
      throw new Error('Sem autorização operacional. Para dados fictícios autorizados use --ensaio.');
    }
    const s = k.manifesto;
    const anterior = await info(path.join(root, SAIDAS));
    if (anterior && !anterior.isDirectory()) throw new Error('A pasta de emissões não pode ser um link nem um arquivo.');
    const abs = path.join(root, SAIDAS, s.lote);
    if (anterior && (await info(abs))?.isDirectory()) {
      await verificarPasta(abs, k.conf, k.liberacao.alvo);
      return { destino: abs, hash: k.liberacao.alvo, repetido: true, ambiente: k.conf.doc.ambiente };
    }
    const dossie = await arquivoLocal(root, DOSSIES + '/' + s.dossie + '.json');
    if (selo(await lerJson(dossie, 'Dossiê aprovado')) !== s.dossie) throw new Error('Dossiê histórico não confere.');
    const destino = await publicarPasta(root, SAIDAS, s.lote, async (estagio) => {
      for (const a of s.arquivos) await copiarConferido(root, OBJETOS + '/' + a.sha256, estagio, a.arquivo, a);
      await escreverNovo(estagio, ARQUIVO, json({ manifesto: s, autorizacao: k.liberacao }));
      await verificarPasta(estagio, k.conf, k.liberacao.alvo);
    }, async () => {
      const atual = await avaliarProducao(root, opts);
      if (atual.liberacao?.hash !== k.liberacao.hash || !atual.relatorio.estados.autorizado) {
        throw new Error('O conjunto ou a autorização mudou antes da montagem final.');
      }
    });
    return { destino, hash: k.liberacao.alvo, repetido: false, ambiente: k.conf.doc.ambiente };
  });
}

export async function registrarOcorrencia(root, tipo, lote, opts) {
  if (!tiposRegistro.has(tipo) || !codigoPacote(lote) || !texto(opts.referencia)) {
    throw new Error('Informe remessa, revogacao ou substituicao, lote e referência externa.');
  }
  return await serializar(root, async () => {
    const conf = await carregarConfianca(opts.confianca, root, opts.hashConfianca);
    const evs = await lerRegistro(root, conf, opts.cabeca);
    const cert = evs.findLast((e) => e.tipo === 'liberar' && e.objeto === lote);
    if (!cert) throw new Error('Lote sem autorização no histórico deste trabalho.');
    const r = cert.dados.manifesto;
    if (conf.doc.ambiente !== r.ambiente) throw new Error('Ambiente da ocorrência difere do ambiente da autorização.');
    const antigo = retirada(evs, lote, cert.alvo);
    const dados = { manifesto: cert.alvo, referencia: opts.referencia };
    if (tipo === 'remessa') {
      const arquivo = await arquivoLocal(root, SAIDAS + '/' + lote + '/' + ARQUIVO);
      await verificarPasta(path.dirname(arquivo), conf, cert.alvo);
    }
    if (tipo === 'substituicao') {
      const por = opts.substituto;
      if (!codigoPacote(por) || por.toLowerCase() === lote.toLowerCase()) throw new Error('Informe um lote substituto distinto.');
      const out = await arquivoLocal(root, SAIDAS + '/' + por + '/' + ARQUIVO);
      const novo = await verificarPasta(path.dirname(out), conf);
      if (novo.manifesto.trabalho !== r.trabalho || retirada(evs, por, novo.hash) || novo.manifesto.lote !== por ||
          !evs.some((e) => e.hash === novo.autorizacao.hash)) throw new Error('O lote substituto não está ativo neste trabalho.');
      dados.substituto = por;
      dados.seloSubstituto = novo.hash;
    }
    if (antigo && (antigo.tipo !== tipo || selo(antigo.dados) !== selo(dados) || antigo.ator !== opts.ator)) {
      throw new Error('Lote já retirado por ocorrência anterior.');
    }
    return await anexarEvento(root, evs, conf, { tipo, objeto: lote, alvo: selo(dados), dados, ator: opts.ator, trilhas: cert.trilhas }, opts.chave);
  });
}

export async function historicoProducao(root, opts) {
  const { conf, ...h } = await historicoComConfianca(root, opts);
  return h;
}

async function historicoComConfianca(root, opts) {
  const conf = await carregarConfianca(opts.confianca, root, opts.hashConfianca);
  const evs = await lerRegistro(root, conf, opts.cabeca);
  const lotes = evs.filter((e) => e.tipo === 'liberar').map((e) => {
    const fim = retirada(evs, e.objeto, e.alvo);
    const remessa = evs.findLast((a) => a.tipo === 'remessa' && a.objeto === e.objeto && a.dados.manifesto === e.alvo);
    return { lote: e.objeto, hash: e.alvo, estado: fim?.tipo ?? (remessa ? 'remessa-registrada' : 'autorizado'),
      referencia: (fim ?? remessa)?.dados.referencia ?? null, substituto: fim?.dados.substituto ?? null };
  });
  return { conf, ambiente: conf.doc.ambiente, politica: conf.hash, cabeca: evs.at(-1)?.hash ?? null, eventos: evs, lotes };
}

export async function auditarLote(root, lote, opts) {
  if (!codigoPacote(lote)) throw new Error('Código de lote inválido.');
  const hist = await historicoComConfianca(root, opts);
  const registro = hist.lotes.find((l) => l.lote === lote);
  const cert = hist.eventos.find((e) => e.tipo === 'liberar' && e.objeto === lote);
  if (!registro || !cert) throw new Error('Lote ausente no histórico verificável.');
  const s = cert.dados.manifesto;
  if (!digest(s?.dossie) || s.politica !== hist.politica || selo(s) !== cert.alvo) {
    throw new Error('Para auditar a autorização histórica, use a mesma edição do registro de confiança.');
  }
  const arq = await arquivoLocal(root, DOSSIES + '/' + s.dossie + '.json');
  const d = await lerJson(arq, 'Dossiê aprovado');
  if (selo(d) !== s.dossie || selo(projetarManifesto(d, hist.ambiente)) !== cert.alvo ||
      !Array.isArray(d.decisoes) || new Set(d.decisoes).size !== d.decisoes.length) {
    throw new Error('Dossiê ou trilha de decisões não confere com a autorização.');
  }
  const sessoes = d.decisoes.map((h) => hist.eventos.find((e) => e.hash === h && e.seq < cert.seq && e.politica === hist.politica));
  if (sessoes.some((e) => !e)) throw new Error('Há decisões do dossiê fora do registro verificável.');
  const usado = new Set();
  const confirmar = (tipo, id, alvo, filtro = () => true) => {
    const e = sessoes.find((x) => x.tipo === tipo && x.objeto === id && x.alvo === alvo && filtro(x));
    if (!e) throw new Error('Decisão ausente ou incompatível no dossiê: ' + tipo + ' / ' + id);
    usado.add(e.hash);
    return e;
  };
  const baseline = d.escopo;
  const ctx = baseline.escopo;
  const hEsc = selo({ baseline, provas: d.provasEscopo, politica: hist.politica });
  const trilhas = selo(ctx.trilhas);
  if (!mesmasTrilhas(cert.trilhas, ctx.trilhas)) throw new Error('A autorização não cobre todas as trilhas do dossiê.');
  const aEsc = confirmar('escopo', ctx.trabalho.id, hEsc, (e) => selo(e.trilhas) === trilhas);
  const inicio = new Map(ctx.trilhas.map((t) => [t, confirmar('inicio', t, selo({ escopo: aEsc.hash, trilha: t }),
    (e) => e.ator === baseline.responsabilidades[t]?.ator && selo(e.trilhas) === selo([t]) && e.seq > aEsc.seq &&
      inicioNoPrazo(e, baseline.responsabilidades[t]))]));
  const itens = new Map(d.pecas.map((v) => [v.id, v]));
  if (itens.size !== d.pecas.length ||
      selo([...itens.keys()].sort()) !== selo(Object.keys(baseline.pecas).filter((k) => baseline.pecas[k].estado === 'prevista').sort())) {
    throw new Error('O dossiê não contém o conjunto de peças aprovado.');
  }
  for (const v of d.pecas) {
    const { hash, ...dados } = v;
    if (hash !== selo({ dados, escopo: hEsc }) || v.dependencias.some((x) => x.sha256 !== itens.get(x.id)?.hash || x.revisao !== itens.get(x.id)?.revisao) ||
        selo(v.dependencias.map((x) => x.id).sort()) !== selo([...baseline.pecas[v.id].dependencias].sort())) {
      throw new Error('Dependência ou selo da peça não confere: ' + v.id);
    }
    const i = inicio.get(v.trilha);
    const t = selo([v.trilha]);
    const aut = confirmar('autor', v.id, selo({ peca: v.hash, inicio: i.hash }), (e) => selo(e.trilhas) === t && e.seq > i.seq);
    confirmar('revisao', v.id, selo({ peca: v.hash, autoria: aut.hash }),
      (e) => selo(e.trilhas) === t && (!ctx.revisaoIndependente || !mesmaPessoa(hist.conf, aut.ator, e.ator)) &&
        texto(e.dados.nota) && e.seq > aut.seq);
  }
  const revs = sessoes.filter((e) => e.tipo === 'revisao' && usado.has(e.hash));
  confirmar('coordenacao', ctx.trabalho.id, selo({
    escopo: aEsc.hash, inicios: [...inicio.values()].map((e) => e.hash),
    revisores: revs.map((e) => e.hash), pendencias: d.pendencias,
  }), (e) => selo(e.trilhas) === trilhas && texto(e.dados.nota) && revs.every((r) => r.seq < e.seq));
  if (usado.size !== sessoes.length) throw new Error('Há decisões não vinculadas ao fluxo autorizado.');
  const vistos = new Set();
  for (const [a] of relacaoObjetos(d)) {
    if (!digest(a.sha256)) throw new Error('Objeto de evidência inválido.');
    if (vistos.has(a.sha256)) continue;
    const r = await resumoArquivo(await arquivoLocal(root, OBJETOS + '/' + a.sha256));
    if (r.sha256 !== a.sha256 || r.bytes !== a.bytes) throw new Error('Objeto do dossiê não confere.');
    vistos.add(a.sha256);
  }
  return { integro: true, ambiente: hist.ambiente, estado: registro.estado, politica: hist.politica,
    cabeca: hist.cabeca, lote, selo: cert.alvo, objetos: vistos.size, dossie: d };
}
