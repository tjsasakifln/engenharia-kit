import { readFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { arquivoLocal, escreverAtomico, escreverNovo, json, lerJson, sha256 } from './io.mjs';
import { ARQUIVO, carregarManifesto, digest, idItem, objeto, preenchido, slug, validarManifesto } from './manifesto.mjs';

const asset = (relativo) => new URL('../' + relativo, import.meta.url);
const lerAsset = (relativo) => readFile(asset(relativo), 'utf8');
export const versaoKit = (await lerJson(asset('package.json'), 'package.json')).version;
const ESTADO = '.engenharia/runtime.json';

export async function catalogo() {
  const trilhas = await lerJson(asset('catalogo/trilhas.json'), 'Catálogo');
  if (!Array.isArray(trilhas) || !trilhas.length) throw new Error('O catálogo deve ter pelo menos uma trilha.');
  const ids = new Set();
  const vistos = new Set();
  for (const v of trilhas) {
    if (!objeto(v) || !slug(v.id) || vistos.has(v.id) || !preenchido(v.nome) || !preenchido(v.descricao) ||
        !objeto(v.insumos) || !Array.isArray(v.entregaveis) || !v.entregaveis.length) {
      throw new Error('Trilha inválida ou duplicada no catálogo.');
    }
    vistos.add(v.id);
    for (const [id, titulo] of Object.entries(v.insumos)) {
      if (!idItem(id) || ids.has(id) || !preenchido(titulo)) throw new Error('Insumo inválido no catálogo: ' + id);
      ids.add(id);
    }
    for (const e of v.entregaveis) {
      if (!objeto(e) || !idItem(e.id) || ids.has(e.id) || !preenchido(e.titulo) ||
          !Array.isArray(e.insumos) || e.insumos.some((id) => !Object.hasOwn(v.insumos, id)) ||
          new Set(e.insumos).size !== e.insumos.length || !objeto(e.secoes) || !Object.keys(e.secoes).length ||
          !Object.entries(e.secoes).every(([t, s]) => preenchido(t) && preenchido(s))) {
        throw new Error('Entregável inválido no catálogo da trilha ' + v.id);
      }
      ids.add(e.id);
    }
  }
  return trilhas;
}

async function assetsDeAgente() {
  const conteudo = await lerAsset('modelos/agente/engenharia/SKILL.md');
  return Object.fromEntries(['.agents', '.claude']
    .map((pasta) => [pasta + '/skills/engenharia/SKILL.md', conteudo]));
}

const estadoAgente = (assets) => ({
  versao: 1,
  kit: versaoKit,
  sha256: Object.fromEntries(Object.entries(assets).map(([file, conteudo]) => [file, sha256(conteudo)])),
});

const MODELOS_BASE = {
  'README.md': 'README.md',
  'AGENTS.md': 'AGENTS.md',
  '.gitignore': 'gitignore',
  'gestao/escopo.md': 'escopo.md',
  'gestao/decisoes.md': 'decisoes.md',
  'insumos/README.md': 'insumos.md',
  'entregaveis/README.md': 'entregaveis.md',
};

function roteiro(trabalho, e) {
  return [
    '# ' + e.id + ' · ' + e.titulo,
    '',
    '> Roteiro de produção para ' + trabalho.nome + '. Preencha com dados rastreáveis e adapte ao escopo contratado.',
    '',
    '## Identificação',
    '',
    '- Finalidade e fase:',
    '- Responsável, revisão e data:',
    '- Insumos previstos: ' + (e.insumos.join(', ') || 'nenhum pré-configurado') + '.',
    '- Referências e revisões efetivamente utilizadas:',
    '',
    ...Object.entries(e.secoes).flatMap(([titulo, orientacao]) => [
      '## ' + titulo, '', '<!-- ' + orientacao + ' -->', '',
    ]),
    '## Pontos para revisão',
    '',
    '- [ ] Premissas, informações faltantes e limites aparecem junto aos resultados afetados.',
    '- [ ] As referências coincidem com as versões registradas no manifesto.',
    '- [ ] A peça está coerente com os arquivos que a acompanham.',
    '',
  ].join('\n');
}

export async function criarTrabalho(pai, trabalho, ids) {
  const todas = await catalogo();
  const trilhas = ids.map((id) => {
    const v = todas.find((trilha) => trilha.id === id);
    if (!v) throw new Error('Trilha desconhecida: ' + id + '. Consulte "trilhas".');
    return v;
  });
  const roteiros = {};
  const manifesto = {
    versao: 1,
    trabalho,
    trilhas: [...ids],
    insumos: trilhas.flatMap((t) => Object.entries(t.insumos).map(([id, titulo]) => ({
      id, titulo, estado: 'pendente', origem: '', revisao: '', referencia: '', motivo: '',
    }))),
    entregaveis: trilhas.flatMap((t) => t.entregaveis.map((e) => {
      const modelo = 'modelos/' + t.id + '/' + e.id + '.md';
      roteiros[modelo] = roteiro(trabalho, e);
      return {
        id: e.id, titulo: e.titulo, modelo, insumos: e.insumos, estado: 'rascunho',
        arquivo: '', revisao: '', responsavel: '', motivo: '', conferencia: null,
      };
    })),
    pendencias: [],
  };
  const erros = validarManifesto(manifesto);
  if (erros.length) throw new Error(erros.join('\n'));
  const campos = {
    NOME: trabalho.nome,
    ID: trabalho.id,
    FASE: trabalho.fase,
    FINALIDADE: trabalho.finalidade || '(a definir)',
    TRILHAS: trilhas.map((v) => '- ' + v.nome + ' (' + v.id + ')').join('\n'),
  };
  const base = Object.fromEntries(await Promise.all(Object.entries(MODELOS_BASE).map(async ([destino, origem]) => {
    const texto = await lerAsset('modelos/base/' + origem);
    return [destino, texto.replace(/%%([A-Z]+)%%/gu, (_, k) => campos[k] ?? '')];
  })));
  const assets = await assetsDeAgente();
  const root = path.join(pai, trabalho.id);
  try {
    await mkdir(root);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('O destino já existe. Nenhum arquivo foi alterado.');
    throw error;
  }
  try {
    for (const [relativo, conteudo] of Object.entries({
      ...base, ...roteiros, ...assets, [ARQUIVO]: json(manifesto), [ESTADO]: json(estadoAgente(assets)),
    })) {
      await escreverNovo(root, relativo, conteudo);
    }
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
  return { root, manifesto };
}

export async function atualizarAgente(root) {
  await carregarManifesto(root);
  const estado = await lerJson(await arquivoLocal(root, ESTADO), 'Estado da instalação');
  const assets = await assetsDeAgente();
  const novo = estadoAgente(assets);
  const alterados = [];
  const conflitos = [];
  if (!objeto(estado) || estado.versao !== 1 || !objeto(estado.sha256)) {
    throw new Error('Estado da instalação incompatível. Nenhuma skill foi alterada.');
  }
  for (const rel of Object.keys(assets)) {
    if (!digest(estado.sha256[rel])) throw new Error('O histórico da skill está incompleto. Nenhuma skill foi alterada.');
    const file = await arquivoLocal(root, rel, { opcional: true });
    const atual = file ? sha256(await readFile(file)) : null;
    if (atual === novo.sha256[rel]) continue;
    if (atual === null || atual === estado.sha256[rel]) alterados.push(rel);
    else conflitos.push(rel);
  }
  if (conflitos.length) {
    throw new Error('Skills editadas localmente e preservadas:\n' + conflitos.map((n) => '- ' + n).join('\n'));
  }
  for (const rel of alterados) await escreverAtomico(root, rel, assets[rel]);
  if (alterados.length || estado.kit !== novo.kit) await escreverAtomico(root, ESTADO, json(novo));
  return { versao: versaoKit, alterados };
}
