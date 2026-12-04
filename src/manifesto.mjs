import { arquivoLocal, escreverAtomico, json, lerJson, nomeArquivoSeguro, partes } from './io.mjs';

export const ARQUIVO = 'engenharia.json';
export const objeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const linha = (v) => typeof v === 'string' && !/[\u0000-\u001f\u007f]/u.test(v);
export const preenchido = (v) => linha(v) && v.trim().length > 0;
export const idItem = (v) => typeof v === 'string' && /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*$/u.test(v) && nomeArquivoSeguro(v);
export const slug = (v) => typeof v === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(v) && v.length <= 72 && nomeArquivoSeguro(v);
export const dataIso = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/u.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
export const digest = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);

export function caminhoEntregavel(caminho) {
  const lista = partes(caminho);
  if (lista.length < 2 || lista[0] !== 'entregaveis' || caminho.toLowerCase() === 'entregaveis/readme.md') {
    throw new Error('Aponte para um arquivo de trabalho dentro de entregaveis/.');
  }
  return caminho;
}

// Referências que apontam para a pasta local de insumos são fixadas por SHA-256.
// Grafias alternativas ("./insumos/", "Insumos/", "insumos\\") escapariam dessa fixação:
// a primeira é normalizada e as demais são recusadas.
export function referenciaLocal(ref) {
  if (typeof ref !== 'string') return null;
  const semPonto = ref.replace(/^(?:\.\/)+/u, '');
  if (semPonto.startsWith('insumos/')) return semPonto;
  if (/^(?:\.[\\/])*insumos[\\/]/iu.test(ref)) {
    throw new Error('Referência local ambígua: ' + ref + '. Use o caminho exato insumos/… com "/".');
  }
  return null;
}

export function dadosInsumo(item) {
  return Object.fromEntries(['id', 'estado', 'origem', 'revisao', 'referencia', 'motivo']
    .map((chave) => [chave, item[chave]]));
}

export function baseDaRevisao(manifesto, item) {
  const insumos = new Map(manifesto.insumos.map((v) => [v.id, v]));
  return {
    id: manifesto.trabalho.id,
    nome: manifesto.trabalho.nome,
    fase: manifesto.trabalho.fase,
    finalidade: manifesto.trabalho.finalidade,
    insumos: [...item.insumos].sort().map((id) => dadosInsumo(insumos.get(id))),
  };
}

export function validarManifesto(m) {
  if (!objeto(m) || m.versao !== 1) return ['Versão de manifesto inválida. Esperada: 1.'];
  const erros = [];
  const t = m.trabalho;
  if (!objeto(t) || !slug(t.id) || !preenchido(t.nome) || !preenchido(t.fase) || !linha(t.finalidade)) {
    erros.push('trabalho deve ter id, nome e fase válidos, e finalidade em uma linha.');
  }
  if (!Array.isArray(m.trilhas) || !m.trilhas.length || !m.trilhas.every(slug) || new Set(m.trilhas).size !== m.trilhas.length) {
    erros.push('trilhas deve listar pelo menos um identificador distinto.');
  }
  const tipos = ['insumos', 'entregaveis', 'pendencias'];
  for (const tipo of tipos) {
    if (!Array.isArray(m[tipo])) erros.push(tipo + ' deve ser uma lista.');
  }
  if (tipos.some((tipo) => !Array.isArray(m[tipo]))) return erros;
  const ids = new Set();
  const idsInsumos = new Set();
  const checarItem = (v, tipo, index) => {
    if (!objeto(v) || !idItem(v.id)) {
      erros.push(tipo + '[' + index + '] não tem um ID válido.');
      return false;
    }
    if (ids.has(v.id)) erros.push('ID duplicado: ' + v.id);
    ids.add(v.id);
    return true;
  };
  for (const [index, v] of m.insumos.entries()) {
    if (!checarItem(v, 'insumos', index)) continue;
    idsInsumos.add(v.id);
    if (!insumoValido(v) || !preenchido(v.titulo)) erros.push(v.id + ' contém dados de insumo inválidos.');
  }
  if (!m.entregaveis.length) erros.push('Inclua pelo menos um entregável.');
  for (const [index, v] of m.entregaveis.entries()) {
    if (!checarItem(v, 'entregaveis', index)) continue;
    if (!preenchido(v.titulo) || !['rascunho', 'em-revisao', 'revisado', 'nao-aplicavel'].includes(v.estado) ||
        !['arquivo', 'revisao', 'responsavel', 'motivo'].every((k) => linha(v[k]))) {
      erros.push(v.id + ' contém dados de entrega inválidos.');
    }
    if (!Array.isArray(v.insumos) || v.insumos.some((id) => !idsInsumos.has(id)) ||
        new Set(v.insumos).size !== v.insumos.length) {
      erros.push(v.id + ' deve referenciar apenas IDs de insumos existentes e distintos.');
    }
    if (v.revisoes !== undefined && !(Array.isArray(v.revisoes) &&
        v.revisoes.every((r) => objeto(r) && preenchido(r.revisao) && digest(r.sha256)))) {
      erros.push(v.id + ' contém um histórico de revisões inválido.');
    }
    if (v.conferencia !== null && !conferenciaValida(v.conferencia)) {
      erros.push(v.id + ' contém um registro de revisão inválido.');
    }
  }
  for (const [index, v] of m.pendencias.entries()) {
    if (!checarItem(v, 'pendencias', index)) continue;
    if (!preenchido(v.descricao) || !linha(v.responsavel) || !linha(v.evidencia) ||
        !['aberta', 'resolvida'].includes(v.estado) || typeof v.bloqueante !== 'boolean') {
      erros.push(v.id + ' contém dados de pendência inválidos.');
    }
  }
  return erros;
}

function insumoValido(v) {
  return objeto(v) && idItem(v.id) && ['pendente', 'registrado', 'nao-aplicavel'].includes(v.estado) &&
    ['origem', 'revisao', 'referencia', 'motivo'].every((campo) => linha(v[campo]));
}

function conferenciaValida(v) {
  return objeto(v) && preenchido(v.por) && dataIso(v.em) && digest(v.sha256) &&
    preenchido(v.arquivo) && preenchido(v.revisao) && preenchido(v.responsavel) &&
    objeto(v.base) && linha(v.base.fase) && linha(v.base.finalidade) &&
    Array.isArray(v.base.insumos) && v.base.insumos.every(insumoValido);
}

export const chaveRevisao = (v) => v.normalize('NFC').trim().toLowerCase();

// Códigos de revisão já conferidos nesta peça, com os bytes que cada um identificou.
export function revisoesConferidas(item) {
  const lista = Array.isArray(item.revisoes) ? item.revisoes.map(({ revisao, sha256 }) => ({ revisao, sha256 })) : [];
  const c = item.conferencia;
  if (c && !lista.some((r) => chaveRevisao(r.revisao) === chaveRevisao(c.revisao) && r.sha256 === c.sha256)) {
    lista.push({ revisao: c.revisao, sha256: c.sha256 });
  }
  return lista;
}

export function insumoPronto(v) {
  if (v.estado === 'nao-aplicavel') return preenchido(v.motivo);
  return v.estado === 'registrado' && ['origem', 'revisao', 'referencia'].every((campo) => preenchido(v[campo]));
}

export async function lerManifesto(root) {
  const file = await arquivoLocal(root, ARQUIVO, { opcional: true });
  if (!file) throw new Error('Não encontrei ' + ARQUIVO + '. Entre na pasta de um trabalho ou use --dir.');
  return await lerJson(file, ARQUIVO);
}

export async function carregarManifesto(root) {
  const m = await lerManifesto(root);
  const erros = validarManifesto(m);
  if (erros.length) throw new Error(erros.join('\n'));
  return m;
}

export async function gravarManifesto(root, m) {
  const erros = validarManifesto(m);
  if (erros.length) throw new Error(erros.join('\n'));
  await escreverAtomico(root, ARQUIVO, json(m));
}
