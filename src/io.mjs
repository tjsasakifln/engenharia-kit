import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, open, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const json = (value) => JSON.stringify(value, null, 2) + '\n';
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export function canonico(valor) {
  if (Array.isArray(valor)) return '[' + valor.map(canonico).join(',') + ']';
  if (valor !== null && typeof valor === 'object') {
    // Como em JSON, chave com valor undefined não existe. Assim o selo em memória coincide com o do arquivo relido.
    return '{' + Object.keys(valor).filter((k) => valor[k] !== undefined).sort()
      .map((k) => JSON.stringify(k) + ':' + canonico(valor[k])).join(',') + '}';
  }
  if (valor === null || typeof valor === 'string' || typeof valor === 'boolean' ||
      (typeof valor === 'number' && Number.isFinite(valor))) return JSON.stringify(valor);
  throw new Error('Valor sem representação canônica. O selo não foi calculado.');
}
export const selo = (valor) => sha256(canonico(valor));
// Limite para "não está no futuro". Usa a data mais adiantada entre UTC e o fuso local,
// para não recusar a data de hoje em fusos à frente de UTC.
export function hoje() {
  const agora = new Date();
  const utc = agora.toISOString().slice(0, 10);
  const local = [agora.getFullYear(), agora.getMonth() + 1, agora.getDate()]
    .map((n, i) => String(n).padStart(i ? 2 : 4, '0')).join('-');
  return local > utc ? local : utc;
}
const proibido = /[<>:"\\|?*\u0000-\u001f\u007f]/u;
const dispositivo = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function nomeArquivoSeguro(value) {
  return typeof value === 'string' && value.length > 0 &&
    !proibido.test(value) && !value.includes('/') && !/[ .]$/u.test(value) && !dispositivo.test(value);
}

export function partes(caminho) {
  const lista = typeof caminho === 'string' ? caminho.split('/') : [];
  if (!lista.length || !lista.every(nomeArquivoSeguro)) {
    throw new Error('Use um caminho relativo com "/" e sem "." ou "..".');
  }
  return lista;
}

export async function pastaReal(dir) {
  const absolute = await realpath(path.resolve(dir));
  if (!(await lstat(absolute)).isDirectory()) throw new Error('O destino não é uma pasta.');
  return absolute;
}

export async function info(file) {
  try {
    return await lstat(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function arquivoLocal(root, relativo, { opcional = false } = {}) {
  const lista = partes(relativo);
  let atual = root;
  for (const [index, parte] of lista.entries()) {
    atual = path.join(atual, parte);
    const stat = await info(atual);
    if (!stat && opcional) return null;
    if (!stat) throw new Error('Arquivo ausente: ' + relativo);
    if (stat.isSymbolicLink()) throw new Error('Link simbólico não permitido: ' + relativo);
    if (index === lista.length - 1 ? !stat.isFile() : !stat.isDirectory()) {
      throw new Error('Caminho não aponta para um arquivo regular: ' + relativo);
    }
  }
  return atual;
}

export async function pastaLocal(root, relativa, modo) {
  let atual = root;
  for (const parte of partes(relativa)) {
    atual = path.join(atual, parte);
    try {
      await mkdir(atual, { mode: modo });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    if (!(await lstat(atual)).isDirectory()) {
      throw new Error('O destino deve ser uma pasta local e sem links simbólicos: ' + relativa);
    }
  }
  return atual;
}

export async function lerJson(file, rotulo) {
  const txt = await readFile(file, 'utf8');
  try {
    return JSON.parse(txt.replace(/^\uFEFF/u, ''));
  } catch {
    throw new Error(rotulo + ' não é um JSON válido.');
  }
}

export async function escreverAtomico(root, relativo, data) {
  const lista = partes(relativo);
  if (lista.length > 1) await pastaLocal(root, lista.slice(0, -1).join('/'));
  await arquivoLocal(root, relativo, { opcional: true });
  const file = path.join(root, ...lista);
  const temp = path.join(path.dirname(file), '.engenharia-tmp-' + randomUUID());
  try {
    await writeFile(temp, data, { flag: 'wx', flush: true });
    await rename(temp, file);
    await sincronizar(path.dirname(file), true);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function sincronizar(file, diretorio = false) {
  if (diretorio && process.platform === 'win32') return;
  const handle = await open(file, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export async function escreverNovo(root, relativo, data) {
  const lista = partes(relativo);
  if (lista.length > 1) await pastaLocal(root, lista.slice(0, -1).join('/'));
  await writeFile(path.join(root, ...lista), data, { flag: 'wx' });
}

export async function resumoArquivo(file) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(file)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  return { bytes, sha256: hash.digest('hex') };
}
