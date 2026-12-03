import { arquivoLocal, escreverNovo, hoje, json, lerJson, resumoArquivo, selo } from './io.mjs';
import { carregarManifesto, dataIso, idItem, objeto, preenchido, slug } from './manifesto.mjs';
import { formatos } from './formatos.mjs';
import { autoriza, instante } from './autoridade.mjs';
import { catalogo } from './projeto.mjs';

export const planoRel = 'gestao/plano-emissao.json';
export const lista = (v, regra = preenchido) => Array.isArray(v) && v.every(regra) && new Set(v).size === v.length;
export const texto = (v) => preenchido(v) && v.length <= 4096;
const camposTexto = (v, campos) => objeto(v) && campos.every((c) => texto(v[c]));
const emBranco = (tipo) => tipo.startsWith('lista') ? [] : '';

export async function catalogosProducao() {
  const trilhas = await catalogo();
  const aceite = await lerJson(new URL('../catalogo/aceite.json', import.meta.url), 'Catálogo de aceite');
  const todos = trilhas.flatMap((t) => t.entregaveis.map((e) => [e.id, { ...e, trilha: t.id }]));
  return { trilhas, aceite, todos: new Map(todos), hash: selo({ trilhas, aceite }) };
}

const iniciais = (c, trilhas) => new Map([...c.todos].filter(([, e]) => trilhas.includes(e.trilha)));
const depsIniciais = (c, selecionados, id) => c.aceite.pecas[id].dependeDe.filter((dep) => selecionados.has(dep));

export async function criarPlano(root) {
  const m = await carregarManifesto(root);
  const c = await catalogosProducao();
  if (m.trilhas.some((id) => !Object.hasOwn(c.aceite.perfis, id))) throw new Error('O trabalho contém uma trilha sem perfil de produção.');
  const selecionados = iniciais(c, m.trilhas);
  const ids = [...selecionados.keys()];
  const prova = () => ({ arquivo: '', localizador: '' });
  const plano = {
    versao: 1, catalogo: c.hash,
    escopo: {
      trabalho: m.trabalho, trilhas: m.trilhas, contrato: { id: '', revisao: '' },
      jurisdicao: { pais: 'BR', uf: '', municipio: '', regime: '' },
      dataBase: '', uso: '', destinatario: '', revisaoIndependente: true,
    },
    perfis: Object.fromEntries(m.trilhas.map((id) => [id, ''])),
    responsabilidades: Object.fromEntries(m.trilhas.map((id) => [id, {
      ator: '', instrumento: 'pendente', referencia: '', inicioEm: '', registradoEm: '',
      fundamento: '', comprovante: prova(),
    }])),
    matriz: [{
      id: 'REQ-01', pecas: ids, natureza: 'normativa', aplicabilidade: 'pendente',
      fonte: '', edicao: '', dispositivo: '', url: '', vigenteDe: '', vigenteAte: '', consultadaEm: '',
      fundamento: '', prova: prova(),
    }],
    pecas: Object.fromEntries([...selecionados].map(([id, e]) => [id, {
      trilha: e.trilha, estado: 'prevista', fundamento: '', dispensa: prova(),
      insumos: e.insumos, dependencias: depsIniciais(c, selecionados, id), ajustes: {},
      artefatos: [{ papel: 'principal', formato: c.aceite.pecas[id].formato, visibilidade: 'externa', validacoesExigidas: [] }],
    }])),
    execucao: {
      lote: '',
      insumos: Object.fromEntries(m.insumos.map((v) => [v.id, { origem: v.origem, revisao: v.revisao, referencia: v.referencia, arquivo: '' }])),
      pecas: Object.fromEntries(ids.map((id) => [id, {
        revisao: '', arquivos: { principal: '' }, bases: {}, validacoes: {},
        fatos: Object.fromEntries(Object.entries(c.aceite.pecas[id].campos).map(([k, tipo]) => [k, emBranco(tipo)])),
        fontesFatos: {},
        comprovacoes: {},
      }])),
      pendencias: [],
    },
  };
  try { await escreverNovo(root, planoRel, json(plano)); }
  catch (e) {
    if (e.code === 'EEXIST') throw new Error('O plano de emissão já existe. Nenhum arquivo foi alterado.');
    throw e;
  }
  return planoRel;
}

export async function lerPlano(root) {
  const file = await arquivoLocal(root, planoRel, { opcional: true });
  if (!file) throw new Error('Plano de emissão ausente. Use "producao iniciar".');
  return await lerJson(file, 'Plano de emissão');
}

export async function provar(root, referencia) {
  if (!camposTexto(referencia, ['arquivo', 'localizador']) || !referencia.arquivo.startsWith('insumos/')) {
    throw new Error('Indique uma evidência em insumos/ e um localizador verificável.');
  }
  const a = await resumoArquivo(await arquivoLocal(root, referencia.arquivo));
  if (!a.bytes) throw new Error('Evidência local vazia.');
  return { arquivo: referencia.arquivo, localizador: referencia.localizador, ...a };
}

function urlOficial(v) {
  try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; }
  catch { return false; }
}

export function analisarFatos(perfil, fatos) {
  const problemas = [];
  const validos = new Set();
  for (const [campo, tipo] of Object.entries(perfil.campos)) {
    const valor = fatos?.[campo];
    const ok = tipo === 'data' ? dataIso(valor)
      : tipo.startsWith('lista') ? lista(valor, texto) && (valor.length > 0 || tipo === 'lista-opcional')
      : texto(valor);
    if (ok) validos.add(campo);
    else problemas.push({ codigo: 'FATO_AUSENTE_OU_INVALIDO', campo, mensagem: 'Preencha ' + campo + ' com dados únicos e rastreáveis.' });
  }
  for (const [a, b] of perfil.iguais ?? []) {
    if (!validos.has(a) || !validos.has(b)) continue;
    const normal = (v) => Array.isArray(v) ? [...v].sort() : v;
    if (selo(normal(fatos[a])) !== selo(normal(fatos[b]))) {
      problemas.push({ codigo: 'CONTRADICAO', campo: a, mensagem: a + ' diverge de ' + b + '.' });
    }
  }
  for (const [a, b] of perfil.subconjuntos ?? []) {
    if (validos.has(a) && validos.has(b) && fatos[a].some((v) => !fatos[b].includes(v))) {
      problemas.push({ codigo: 'CONTRADICAO', campo: a, mensagem: a + ' contém dados fora da cobertura de ' + b + '.' });
    }
  }
  return problemas;
}

export async function validarEscopo(root, m, p, c, conf, add) {
  const erro = (codigo, id, msg) => add('escopo', codigo, id, msg);
  if (!objeto(p) || p.versao !== 1 || !['escopo', 'perfis', 'responsabilidades', 'pecas', 'execucao'].every((k) => objeto(p[k])) ||
      !Array.isArray(p.matriz)) {
    erro('PLANO_INVALIDO', null, 'Versão ou estrutura do plano de emissão inválida.');
    return null;
  }
  const e = p.escopo;
  if (p.catalogo !== c.hash) erro('CATALOGO_ALTERADO', null, 'Reavalie o plano com a edição identificada do catálogo de aceite.');
  if (!objeto(e.trabalho) || !lista(e.trilhas, slug) || selo(e.trabalho) !== selo(m.trabalho) || selo(e.trilhas) !== selo(m.trilhas) ||
      !texto(m.trabalho.finalidade)) {
    erro('ESCOPO_DIVERGENTE', null, 'Objeto, fase, finalidade ou trilhas divergem do trabalho registrado.');
  }
  if (!camposTexto(e.contrato, ['id', 'revisao']) || !camposTexto(e.jurisdicao, ['pais', 'uf', 'municipio', 'regime']) ||
      !dataIso(e.dataBase) || e.dataBase > hoje() || !camposTexto(e, ['uso', 'destinatario']) || typeof e.revisaoIndependente !== 'boolean') {
    erro('ESCOPO_INCOMPLETO', null, 'Defina contrato, jurisdição, data-base, uso, destinatário e regra de independência.');
  }
  const selecionados = iniciais(c, m.trilhas);
  if ([...Object.keys(p.perfis), ...Object.keys(p.responsabilidades)].some((t) => !m.trilhas.includes(t))) {
    erro('ESCOPO_DIVERGENTE', null, 'Há perfil ou responsabilidade sem trilha correspondente.');
  }
  const ativas = new Map();
  const provas = Object.create(null);
  const registrarProva = async (id, r) => {
    try { provas[id] = await provar(root, r); } catch (x) { erro('PROVA_ESCOPO', id, x.message); }
  };
  for (const t of m.trilhas) {
    const perfil = p.perfis[t];
    if (!Object.hasOwn(c.aceite.perfis, t) || !c.aceite.perfis[t].includes(perfil) || !conf.doc.perfis.includes(t + ':' + perfil)) {
      erro('PERFIL_NAO_AUTORIZADO', t, 'Selecione um subperfil aprovado no registro independente de confiança.');
    }
    const r = p.responsabilidades[t];
    if (!camposTexto(r, ['ator', 'referencia', 'fundamento']) || !autoriza(conf, r.ator, 'inicio', [t]) ||
        !['art', 'outro', 'nao-aplicavel'].includes(r.instrumento) || !instante(r.inicioEm)) {
      erro('RESPONSABILIDADE_INDEFINIDA', t, 'Indique responsável autorizado, instrumento ou enquadramento comprovado e data de início.');
      continue;
    }
    if (r.instrumento !== 'nao-aplicavel' &&
        (!instante(r.registradoEm) || Date.parse(r.registradoEm) >= Date.parse(r.inicioEm) || Date.parse(r.registradoEm) > Date.now())) {
      erro('RESPONSABILIDADE_DATA', t, 'O registro informado deve estar comprovado e ser anterior ao início da atividade técnica.');
    }
    await registrarProva('responsabilidade:' + t, r.comprovante);
  }
  for (const id of Object.keys(p.pecas)) {
    if (!selecionados.has(id)) erro('PECA_SEM_PERFIL', id, 'A peça não pertence ao perfil selecionado.');
  }
  for (const v of m.entregaveis) {
    if (!selecionados.has(v.id) && v.estado !== 'nao-aplicavel') erro('PECA_SEM_PERFIL', v.id, 'Há peça no trabalho sem caminho de aceite neste catálogo.');
  }
  for (const [id, modelo] of selecionados) {
    const v = p.pecas[id];
    const noManifesto = m.entregaveis.find((item) => item.id === id);
    if (!objeto(v) || v.trilha !== modelo.trilha || !['prevista', 'dispensada'].includes(v.estado) || !noManifesto) {
      erro('PECA_FORA_DO_ESCOPO', id, 'A peça prevista no catálogo deve constar no manifesto e no plano.');
      continue;
    }
    if (v.estado === 'dispensada') {
      if (!texto(v.fundamento)) erro('DISPENSA_SEM_FUNDAMENTO', id, 'Justifique a dispensa de escopo antes de assinar.');
      await registrarProva('dispensa:' + id, v.dispensa);
      continue;
    }
    if (noManifesto.estado === 'nao-aplicavel') erro('ESCOPO_DIVERGENTE', id, 'A peça foi dispensada no manifesto documental, mas está ativa no plano.');
    if (!lista(v.insumos, idItem) || !v.insumos.length || !lista(v.dependencias, idItem) || !objeto(v.ajustes) ||
        !Array.isArray(v.artefatos) || !v.artefatos.length) {
      erro('PECA_INCOMPLETA', id, 'Defina insumos, dependências, ajustes e artefatos da peça.');
      continue;
    }
    ativas.set(id, v);
    for (const [chave, exigidos, usados] of [
      ['insumo:', modelo.insumos, v.insumos], ['peca:', depsIniciais(c, selecionados, id), v.dependencias],
    ]) {
      for (const esperado of exigidos.filter((x) => !usados.includes(x))) {
        const ajuste = v.ajustes[chave + esperado];
        if (!objeto(ajuste) || !texto(ajuste.fundamento)) {
          erro('VINCULO_REMOVIDO', id, 'A retirada do vínculo ' + esperado + ' precisa de decisão fundamentada.');
        } else await registrarProva('ajuste:' + id + ':' + chave + esperado, ajuste.comprovante);
      }
    }
    if (v.insumos.some((x) => !m.insumos.some((i) => i.id === x))) erro('INSUMO_FORA_DO_ESCOPO', id, 'Insumo não cadastrado no trabalho.');
    if (v.dependencias.some((dep) => dep === id || p.pecas[dep]?.estado !== 'prevista')) {
      erro('DEPENDENCIA_INVALIDA', id, 'Dependência circular, dispensada ou ausente.');
    }
    const papeis = new Set();
    for (const a of v.artefatos) {
      if (!objeto(a) || !slug(a.papel) || papeis.has(a.papel) || !formatos.has(a.formato) || !['interna', 'externa'].includes(a.visibilidade) ||
          !lista(a.validacoesExigidas ?? [], slug)) {
        erro('ARTEFATO_ESPECIFICACAO', id, 'Especifique papéis distintos, formato suportado e visibilidade.');
      } else papeis.add(a.papel);
    }
    if (!v.artefatos.some((a) => a?.visibilidade === 'externa')) erro('ARTEFATO_EXTERNO_AUSENTE', id, 'Não há artefato selecionado para esta entrega.');
  }
  if (!ativas.size) erro('SEM_PECAS', null, 'Inclua pelo menos uma peça ativa.');
  const visitando = new Set();
  const visitado = new Set();
  const ordem = [];
  function visita(id) {
    if (visitando.has(id)) { erro('DEPENDENCIA_CICLICA', id, 'Há um ciclo entre peças do escopo.'); return; }
    if (visitado.has(id) || !ativas.has(id)) return;
    visitando.add(id);
    for (const dep of ativas.get(id).dependencias) visita(dep);
    visitando.delete(id);
    visitado.add(id);
    ordem.push(id);
  }
  for (const id of ativas.keys()) visita(id);
  const reqs = new Map();
  for (const [i, r] of p.matriz.entries()) {
    const id = r?.id ?? ('matriz:' + i);
    if (!objeto(r) || !idItem(id) || reqs.has(id) || !lista(r.pecas, idItem) || !r.pecas.length ||
        r.pecas.some((x) => !selecionados.has(x)) || !['legal', 'normativa', 'contratual', 'interna'].includes(r.natureza) ||
        !['aplicavel', 'nao-aplicavel'].includes(r.aplicabilidade)) {
      erro('APLICABILIDADE_INDEFINIDA', id, 'Identifique peças, natureza e decisão de aplicabilidade. Pendência ou conflito bloqueia emissão.');
      continue;
    }
    reqs.set(id, r);
    if (!camposTexto(r, ['fonte', 'edicao', 'dispositivo', 'fundamento']) ||
        (['legal', 'normativa'].includes(r.natureza) && !urlOficial(r.url)) ||
        !dataIso(r.consultadaEm) || r.consultadaEm > hoje() ||
        !dataIso(r.vigenteDe) || !(r.vigenteAte === '' || (dataIso(r.vigenteAte) && r.vigenteAte >= r.vigenteDe))) {
      erro('FONTE_NAO_CONFIRMADA', id, 'Identifique fonte, edição, dispositivo, vigência, verificação e justificativa.');
    }
    if (r.aplicabilidade === 'aplicavel') {
      if (r.vigenteDe > e.dataBase || (r.vigenteAte && r.vigenteAte < e.dataBase)) {
        if (!objeto(r.transicao) || !texto(r.transicao.fundamento)) erro('VIGENCIA_DIVERGENTE', id, 'Edição fora da data-base sem decisão de transição.');
        else await registrarProva('transicao:' + id, r.transicao.comprovante);
      }
    }
    await registrarProva('fonte:' + id, r.prova);
  }
  for (const id of ativas.keys()) {
    if (![...reqs.values()].some((r) => r.aplicabilidade === 'aplicavel' && r.pecas.includes(id))) {
      erro('PECA_SEM_REQUISITO', id, 'Vincule ao menos um critério aplicável à peça e registre as decisões normativas do caso.');
    }
    if (![...reqs.values()].some((r) => ['legal', 'normativa'].includes(r.natureza) && r.pecas.includes(id))) {
      erro('PECA_SEM_ENQUADRAMENTO', id, 'Registre o enquadramento legal ou normativo, inclusive se fundamentadamente não aplicável.');
    }
  }
  const { execucao, ...baseline } = p;
  return { baseline, hash: selo({ baseline, provas, politica: conf.hash }), ordem, ativas, reqs, provas };
}
