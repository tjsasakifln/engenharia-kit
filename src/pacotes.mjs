import { constants } from 'node:fs';
import { copyFile, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { arquivoLocal, info, nomeArquivoSeguro, partes, pastaLocal, resumoArquivo, sincronizar } from './io.mjs';
import { digest, objeto } from './manifesto.mjs';

export const codigoPacote = (id) => nomeArquivoSeguro(id) && /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/u.test(id);

export async function copiarConferido(root, origem, estagio, destino, esperado) {
  const lista = partes(destino);
  const pasta = await pastaLocal(estagio, lista.slice(0, -1).join('/'));
  const copia = path.join(pasta, lista.at(-1));
  await copyFile(await arquivoLocal(root, origem), copia, constants.COPYFILE_EXCL);
  const atual = await resumoArquivo(copia);
  if (atual.sha256 !== esperado.sha256 || atual.bytes !== esperado.bytes) throw new Error('Arquivo mudou durante a montagem: ' + origem);
}

async function inventario(root, prefix = '', flush = false, profundidade = 0) {
  if (profundidade > 24) throw new Error('Árvore do pacote profunda demais.');
  const encontrados = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const rel = prefix + entry.name;
    const abs = path.join(root, entry.name);
    if (entry.isDirectory()) {
      const itens = await inventario(abs, rel + '/', flush, profundidade + 1);
      if (!itens.length) throw new Error('Diretório sem artefatos no pacote: ' + rel);
      encontrados.push(...itens);
    } else if (entry.isFile()) {
      encontrados.push(rel);
      if (flush) await sincronizar(abs);
    } else throw new Error('Entrada não regular no pacote: ' + rel);
  }
  if (flush) await sincronizar(root, true);
  return encontrados;
}

export async function validarArquivosPacote(root, arquivos, extras) {
  if (!Array.isArray(arquivos) || !arquivos.length) throw new Error('Manifesto sem lista de artefatos.');
  const esperados = new Set(extras);
  const normalizados = new Set(extras.map((v) => v.normalize('NFC').toLowerCase()));
  for (const a of arquivos) {
    if (!objeto(a) || !digest(a.sha256) || !Number.isSafeInteger(a.bytes) || a.bytes <= 0) throw new Error('Registro de artefato inválido.');
    const segmentos = partes(a.arquivo);
    const chave = a.arquivo.normalize('NFC').toLowerCase();
    if (segmentos[0] !== 'arquivos' || segmentos.length < 2 || normalizados.has(chave)) {
      throw new Error('Destino de artefato inválido ou duplicado: ' + a.arquivo);
    }
    esperados.add(a.arquivo);
    normalizados.add(chave);
    const atual = await resumoArquivo(await arquivoLocal(root, a.arquivo));
    if (atual.sha256 !== a.sha256 || atual.bytes !== a.bytes) throw new Error('Artefato não confere: ' + a.arquivo);
  }
  const presentes = await inventario(root);
  if (presentes.length !== esperados.size || presentes.some((v) => !esperados.has(v))) {
    throw new Error('O conteúdo da pasta não coincide com o manifesto do pacote.');
  }
}

// Chame sob serializar. Somente o nome final representa um pacote pronto.
export async function publicarPasta(root, agrupar, id, preenche, reconferir) {
  if (!codigoPacote(id)) throw new Error('Use um código como R01, sem espaços nem barras.');
  const pai = await pastaLocal(root, agrupar);
  const destino = path.join(pai, id);
  const prefixo = '.montagem-' + id + '--';
  // Códigos que só diferem por maiúsculas colidem em Windows e macOS e confundem a identificação do pacote.
  const chave = id.toLowerCase();
  if ((await readdir(pai)).some((nome) => nome.toLowerCase() === chave)) {
    throw new Error('Já existe um pacote com esse código. Nenhum arquivo foi alterado.');
  }
  // Entradas com este prefixo e sufixo reservado são estágios abandonados pela CLI.
  for (const d of await readdir(pai, { withFileTypes: true })) {
    if (d.isDirectory() && d.name.startsWith(prefixo) && /^[0-9a-zA-Z]{6}$/u.test(d.name.slice(prefixo.length))) {
      await rm(path.join(pai, d.name), { recursive: true, force: true });
    }
  }
  const estagio = await mkdtemp(path.join(pai, prefixo));
  let movido = false;
  try {
    await preenche(estagio);
    await inventario(estagio, '', true);
    if (reconferir) await reconferir();
    if (await info(destino)) throw new Error('O destino passou a existir durante a montagem.');
    await rename(estagio, destino);
    movido = true;
    await sincronizar(pai, true);
    return destino;
  } finally {
    if (!movido) await rm(estagio, { recursive: true, force: true });
  }
}
