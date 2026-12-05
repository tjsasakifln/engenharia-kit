import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { arquivoLocal, canonico, escreverAtomico, json, lerJson, pastaLocal, selo } from './io.mjs';
import { dataIso, digest, objeto, preenchido, slug } from './manifesto.mjs';

export const registroRel = '.engenharia/producao/registro.json';
const papeis = {
  escopo: 'escopo', inicio: 'responsavel', autor: 'autor', revisao: 'revisor',
  coordenacao: 'coordenador', liberar: 'emissor', remessa: 'emissor',
  substituicao: 'emissor', revogacao: 'emissor',
};
export const instante = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/u.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === (v.length === 20 ? v.slice(0, -1) + '.000Z' : v);
// Fuso em que "desde" e "ate" foram definidos. Sem ele, as datas valem em UTC, como na v0.2.1.
const fusoValido = (v) => v === undefined || v === 'Z' || (typeof v === 'string' && /^[+-](?:0\d|1[0-4]):[0-5]\d$/u.test(v));
function minutosDoFuso(v) {
  if (v === undefined || v === 'Z') return 0;
  const [h, m] = v.slice(1).split(':').map(Number);
  return (v[0] === '-' ? -1 : 1) * (h * 60 + m);
}
const dataNoFuso = (timestamp, fuso) => new Date(Date.parse(timestamp) + minutosDoFuso(fuso) * 60000).toISOString().slice(0, 10);
function ativos(a, timestamp, fuso) {
  const dia = dataNoFuso(timestamp, fuso);
  return dia >= a.desde && dia <= a.ate && (!a.revogadoEm || Date.parse(timestamp) < Date.parse(a.revogadoEm));
}
const pessoa = (v) => v.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase();
const assinaturaOk = (v) => typeof v === 'string' && /^[A-Za-z0-9+/]{86}==$/u.test(v);
const lista = (v, regra) => Array.isArray(v) && v.every(regra) && new Set(v).size === v.length;

function dentro(root, candidato) {
  const rel = path.relative(root, candidato);
  return !rel || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

export async function carregarConfianca(file, localNaoConfiavel, hash) {
  const abs = await realpath(path.resolve(file));
  if (localNaoConfiavel && dentro(localNaoConfiavel, abs)) throw new Error('O arquivo de confiança deve vir de fora do trabalho ou pacote.');
  const doc = await lerJson(abs, 'Registro independente de confiança');
  if (!objeto(doc) || doc.versao !== 1 || !['operacional', 'ensaio'].includes(doc.ambiente) || !preenchido(doc.organizacao) ||
      !lista(doc.perfis, (p) => typeof p === 'string' && /^[a-z0-9-]+:[a-z0-9-]+$/u.test(p)) || !Array.isArray(doc.atores)) {
    throw new Error('Registro de confiança inválido.');
  }
  if (!fusoValido(doc.fuso)) throw new Error('Registro de confiança com fuso inválido. Use "Z" ou ±HH:MM, como "-03:00".');
  const calculado = selo(doc);
  if (hash !== undefined && (!digest(hash) || hash !== calculado)) throw new Error('O registro de confiança não corresponde ao selo esperado.');
  const atores = new Map();
  const fps = new Set();
  for (const a of doc.atores) {
    if (!objeto(a) || !slug(a.id) || atores.has(a.id) || !preenchido(a.credencial) || !dataIso(a.desde) || !dataIso(a.ate) || a.ate < a.desde ||
        !lista(a.papeis, (p) => Object.values(papeis).includes(p)) || !a.papeis.length ||
        !lista(a.trilhas, (v) => v === '*' || slug(v)) || !a.trilhas.length ||
        (a.revogadoEm !== undefined && !instante(a.revogadoEm)) || typeof a.chavePublica !== 'string' ||
        !/^-----BEGIN PUBLIC KEY-----\r?\n/u.test(a.chavePublica) || a.chavePublica.length > 1024) {
      throw new Error('Ator, permissão ou vigência inválidos no registro de confiança.');
    }
    const chave = createPublicKey(a.chavePublica);
    const fingerprint = chave.export({ type: 'spki', format: 'der' }).toString('base64');
    if (chave.asymmetricKeyType !== 'ed25519' || fps.has(fingerprint)) {
      throw new Error('Chave de ator inválida ou reutilizada entre duas identidades.');
    }
    fps.add(fingerprint);
    atores.set(a.id, { ...a, chave });
  }
  if (!atores.size) throw new Error('Registro de confiança sem atores.');
  return { doc, hash: calculado, atores, fuso: doc.fuso };
}

function conteudo(e) {
  const { assinatura, hash, ...registro } = e;
  return registro;
}

export function autoriza(confianca, ator, tipo, trilhas, quando = new Date().toISOString()) {
  const a = confianca.atores.get(ator);
  return Boolean(a && Object.hasOwn(papeis, tipo) && a.papeis.includes(papeis[tipo]) && ativos(a, quando, confianca.fuso) &&
    Array.isArray(trilhas) && trilhas.length > 0 && (a.trilhas.includes('*') || trilhas.every((t) => a.trilhas.includes(t))));
}

// Dois IDs com a mesma credencial são a mesma pessoa para fins de independência.
export function mesmaPessoa(confianca, x, y) {
  if (x === y) return true;
  const a = confianca.atores.get(x);
  const b = confianca.atores.get(y);
  return Boolean(a && b && pessoa(a.credencial) === pessoa(b.credencial));
}

export const mesmasTrilhas = (a, b) => Array.isArray(a) && Array.isArray(b) && selo([...a].sort()) === selo([...b].sort());

export function verificarEvento(e, confianca, agora = new Date().toISOString()) {
  if (!objeto(e) || e.versao !== 1 || !Number.isSafeInteger(e.seq) || e.seq < 1 || !Object.hasOwn(papeis, e.tipo) ||
      !preenchido(e.objeto) || !digest(e.alvo) || !digest(e.politica) || (e.anterior !== null && !digest(e.anterior)) ||
      !instante(e.quando) || Date.parse(e.quando) > Date.parse(agora) || !digest(e.hash) ||
      !objeto(e.dados) || !assinaturaOk(e.assinatura) || !lista(e.trilhas, slug) || !e.trilhas.length ||
      !autoriza(confianca, e.ator, e.tipo, e.trilhas, e.quando)) return false;
  const a = confianca.atores.get(e.ator);
  const corpo = conteudo(e);
  return selo({ ...corpo, assinatura: e.assinatura }) === e.hash &&
    verify(null, Buffer.from(canonico(corpo)), a.chave, Buffer.from(e.assinatura, 'base64'));
}

export async function lerRegistro(root, confianca, cabeca) {
  const f = await arquivoLocal(root, registroRel, { opcional: true });
  const eventos = f ? await lerJson(f, 'Registro de decisões') : [];
  if (!Array.isArray(eventos)) throw new Error('Registro de decisões inválido.');
  let anterior = null;
  let momento = 0;
  for (const [i, e] of eventos.entries()) {
    if (!verificarEvento(e, confianca) || e.seq !== i + 1 || e.anterior !== anterior || Date.parse(e.quando) < momento) {
      throw new Error('Registro de decisões não verificável no evento ' + (i + 1) + '. Preserve as chaves históricas no registro independente.');
    }
    anterior = e.hash;
    momento = Date.parse(e.quando);
  }
  if (cabeca !== undefined && (!digest(cabeca) || cabeca !== anterior)) {
    throw new Error('A cabeça do registro não corresponde ao selo independente informado.');
  }
  return eventos;
}

// O evento só vale se as trilhas assinadas forem exatamente as do ato. Uma assinatura válida
// com trilhas parciais não pode aprovar peça ou conjunto que inclua outra trilha.
export function encontrarEvento(evs, conf, tipo, objeto, alvo, trilhas, filtro = () => true) {
  return evs.findLast((e) => e.tipo === tipo && e.objeto === objeto && e.alvo === alvo && e.politica === conf.hash &&
    mesmasTrilhas(e.trilhas, trilhas) && autoriza(conf, e.ator, tipo, e.trilhas) && filtro(e));
}

export async function anexarEvento(root, eventos, confianca, acao, chaveFile, antesDeGravar) {
  const { tipo, objeto: id, alvo, ator, trilhas, dados = {} } = acao;
  const quando = new Date().toISOString();
  if (!autoriza(confianca, ator, tipo, trilhas, quando)) throw new Error('O ator não tem autorização vigente para esta ação e escopo.');
  if (eventos.length && Date.parse(eventos.at(-1).quando) > Date.parse(quando)) throw new Error('Relógio do host anterior ao último evento.');
  const chaveAbs = await realpath(path.resolve(chaveFile));
  if (dentro(root, chaveAbs)) throw new Error('Mantenha a chave privada fora da pasta do trabalho.');
  const chave = createPrivateKey(await readFile(chaveAbs));
  if (chave.asymmetricKeyType !== 'ed25519' || !createPublicKey(chave).equals(confianca.atores.get(ator).chave)) {
    throw new Error('A chave privada não corresponde à identidade autorizada.');
  }
  const existente = encontrarEvento(eventos, confianca, tipo, id, alvo, trilhas, (e) => e.ator === ator && selo(e.dados) === selo(dados));
  if (existente) return { evento: existente, repetido: true, cabeca: eventos.at(-1).hash };
  if (antesDeGravar) await antesDeGravar();
  const corpo = {
    versao: 1, seq: eventos.length + 1, anterior: eventos.at(-1)?.hash ?? null, tipo, objeto: id, alvo, ator,
    trilhas, dados, politica: confianca.hash, quando,
  };
  const payload = { ...corpo, assinatura: sign(null, Buffer.from(canonico(corpo)), chave).toString('base64') };
  const evento = { ...payload, hash: selo(payload) };
  await pastaLocal(root, '.engenharia/producao', 0o700);
  await escreverAtomico(root, registroRel, json([...eventos, evento]));
  return { evento, repetido: false, cabeca: evento.hash };
}
