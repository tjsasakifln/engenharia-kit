import { open } from 'node:fs/promises';
import path from 'node:path';

export const formatos = new Set(['pdf', 'ifc', 'bcf', 'xlsx', 'dwg', 'dxf', 'csv', 'md', 'txt', 'json']);
const LIMITE_JSON = 64 * 1024 * 1024;

function zipTem(tail, tamanho, nomesObrigatorios) {
  let fim = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50 && i + 22 + tail.readUInt16LE(i + 20) === tail.length) {
      fim = i;
      break;
    }
  }
  if (fim < 0 || tail.readUInt16LE(fim + 4) || tail.readUInt16LE(fim + 6)) return false;
  const entradas = tail.readUInt16LE(fim + 10);
  const inicio = tail.readUInt32LE(fim + 16) - (tamanho - tail.length);
  const tamanhoDir = tail.readUInt32LE(fim + 12);
  if (inicio < 0 || inicio + tamanhoDir !== fim || entradas > 5000 || !entradas) return false;
  const nomes = new Set();
  let p = inicio;
  for (let i = 0; i < entradas; i++) {
    if (p + 46 > fim || tail.readUInt32LE(p) !== 0x02014b50) return false;
    const f = tail.readUInt16LE(p + 28);
    const e = tail.readUInt16LE(p + 30);
    const c = tail.readUInt16LE(p + 32);
    if (!f || p + 46 + f + e + c > fim) return false;
    const nome = tail.toString('utf8', p + 46, p + 46 + f);
    if (nomes.has(nome) || nome.startsWith('/') || nome.includes('\\') || nome.split('/').includes('..')) return false;
    nomes.add(nome);
    p += 46 + f + e + c;
  }
  return p === fim && nomesObrigatorios.every((v) => nomes.has(v));
}

async function textoIntegro(fd, size, inicio) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const bloco = Buffer.alloc(1024 * 1024);
  let pos = 0;
  try {
    let atual = inicio;
    while (pos < size) {
      if (atual.includes(0)) return false;
      pos += atual.length;
      decoder.decode(atual, { stream: pos < size });
      if (pos >= size) break;
      const { bytesRead } = await fd.read(bloco, 0, Math.min(bloco.length, size - pos), pos);
      if (!bytesRead) return false;
      atual = bloco.subarray(0, bytesRead);
    }
    decoder.decode();
    return pos === size;
  } catch { return false; }
}

// Verificação de recipiente, não validação geométrica, de fórmulas ou de assinatura do documento.
export async function verificarFormato(arquivo, tipo) {
  if (!formatos.has(tipo) || path.extname(arquivo).slice(1).toLowerCase() !== tipo) return false;
  const fd = await open(arquivo, 'r');
  try {
    const { size } = await fd.stat();
    if (!size) return false;
    const inicio = Buffer.alloc(Math.min(size, 65536));
    if ((await fd.read(inicio, 0, inicio.length, 0)).bytesRead !== inicio.length) return false;
    if (['xlsx', 'bcf'].includes(tipo)) {
      if (inicio.length < 4 || inicio.readUInt32LE(0) !== 0x04034b50) return false;
      const tail = Buffer.alloc(Math.min(size, 4 * 1024 * 1024));
      if ((await fd.read(tail, 0, tail.length, size - tail.length)).bytesRead !== tail.length) return false;
      return zipTem(tail, size, tipo === 'xlsx' ? ['[Content_Types].xml', 'xl/workbook.xml'] : ['bcf.version']);
    }
    if (tipo === 'dwg') return /^AC10[0-9]{2}/u.test(inicio.toString('ascii', 0, 6));
    if (tipo === 'pdf' || tipo === 'ifc') {
      const tail = Buffer.alloc(Math.min(size, 4096));
      if ((await fd.read(tail, 0, tail.length, size - tail.length)).bytesRead !== tail.length) return false;
      if (tipo === 'pdf') return /^%PDF-[12]\.\d/u.test(inicio.toString('ascii', 0, 8)) && /%%EOF[\s\0]*$/u.test(tail.toString('latin1'));
      return /^\s*ISO-10303-21;\s*HEADER;/u.test(inicio.toString('latin1')) &&
        /\bFILE_SCHEMA\s*\(/u.test(inicio.toString('latin1')) && /END-ISO-10303-21;\s*$/u.test(tail.toString('latin1'));
    }
    if (tipo === 'json') {
      if (size > LIMITE_JSON) return false;
      let todo = inicio;
      if (size > inicio.length) {
        todo = Buffer.alloc(size);
        if ((await fd.read(todo, 0, size, 0)).bytesRead !== size) return false;
      }
      if (todo.includes(0)) return false;
      try {
        JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(todo));
        return true;
      } catch { return false; }
    }
    // Texto: o arquivo inteiro precisa ser UTF-8 válido e sem NUL. Uma cauda binária depois
    // de um cabeçalho textual não passa por memória ou planilha de texto.
    if (!await textoIntegro(fd, size, inicio)) return false;
    const txt = new TextDecoder('utf-8').decode(inicio);
    if (!txt.trim()) return false;
    if (tipo === 'dxf') return /^\s*0\s+SECTION\s+/u.test(txt);
    if (tipo === 'csv') {
      const primeira = txt.split(/\r?\n/u)[0];
      return primeira.trim().length > 0 && /[;,\t]/u.test(primeira);
    }
    return true;
  } finally { await fd.close(); }
}
