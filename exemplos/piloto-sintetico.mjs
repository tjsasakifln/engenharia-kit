import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const cli = fileURLToPath(new URL('../bin/engenharia-kit.mjs', import.meta.url));
export const executar = (cwd, ...args) => {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', timeout: 30_000 });
  if (r.error) throw r.error;
  return r;
};
export function passou(r) {
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r;
}

export async function construirPiloto(pai, { trilhas = 'estruturas,compatibilizacao', id = 'galpao-sintetico' } = {}) {
  passou(executar(pai, 'init', id, '--trilhas', trilhas, '--fase', 'piloto', '--finalidade', 'Ensaio sem validade técnica'));
  const root = path.join(pai, id);
  const autoridades = path.join(pai, id + '-autoridades-ficticias');
  await mkdir(autoridades, { mode: 0o700 });
  const atores = [];
  const chaves = {};
  for (const [idAtor, papeis] of [
    ['contrato', ['escopo']], ['autor', ['responsavel', 'autor', 'revisor']], ['revisor', ['revisor']],
    ['coordenador', ['coordenador']], ['emissor', ['emissor']],
  ]) {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const chave = path.join(autoridades, idAtor + '.pem');
    await writeFile(chave, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    chaves[idAtor] = chave;
    atores.push({
      id: idAtor, papeis, trilhas: ['*'], credencial: 'Identidade fictícia sem habilitação real · ' + idAtor,
      desde: '2000-01-01', ate: '2099-01-01',
      chavePublica: publicKey.export({ type: 'spki', format: 'pem' }),
    });
  }
  const c = JSON.parse(passou(executar(root, 'producao', 'perfis', '--json')).stdout);
  const confianca = path.join(autoridades, 'confianca-ensaio.json');
  await writeFile(confianca, JSON.stringify({
    versao: 1, ambiente: 'ensaio', organizacao: 'Laboratório sintético e isolado',
    perfis: trilhas.split(',').map((t) => t + ':' + c.perfis[t][0]), atores,
  }, null, 2));
  passou(executar(root, 'producao', 'iniciar'));
  const local = path.join(root, 'gestao', 'plano-emissao.json');
  const plano = JSON.parse(await readFile(local, 'utf8'));
  const agora = Date.now();
  const dia = new Date(agora - 86400000).toISOString().slice(0, 10);
  Object.assign(plano.escopo, {
    contrato: { id: 'SINTETICO', revisao: 'R00' },
    jurisdicao: { pais: 'BR', uf: 'SC', municipio: 'Apenas ensaio', regime: 'Fictício' },
    dataBase: dia, uso: 'Simulação interna sem validade técnica', destinatario: 'Equipe fictícia',
  });
  await mkdir(path.join(root, 'insumos', 'arquivos'));
  const arquivo = 'insumos/arquivos/evidencia-privada.txt';
  await writeFile(path.join(root, arquivo), 'DADO PRIVADO DE ENSAIO, NÃO DEVE SER EXPORTADO\n');
  const prova = { arquivo, localizador: 'linha 1 · evidência sintética' };
  for (const t of plano.escopo.trilhas) {
    plano.perfis[t] = c.perfis[t][0];
    Object.assign(plano.responsabilidades[t], {
      ator: 'autor', instrumento: 'art', referencia: 'ART-FICTICIA-SEM-VALIDADE',
      fundamento: 'Controle ilustrativo, não representa registro oficial',
      inicioEm: new Date(agora - 1000).toISOString(), registradoEm: new Date(agora - 86400000).toISOString(),
      comprovante: prova,
    });
  }
  Object.assign(plano.matriz[0], {
    fonte: 'Critério sintético', edicao: 'Demonstração 1', dispositivo: 'QA-1',
    url: 'https://example.invalid/norma-de-ensaio', vigenteDe: '2000-01-01', consultadaEm: dia,
    aplicabilidade: 'aplicavel', fundamento: 'Regra fictícia para ensaio documentado', prova,
  });
  plano.execucao.lote = 'DEMO-01';
  for (const v of Object.values(plano.execucao.insumos)) {
    Object.assign(v, { origem: 'Ensaio', revisao: 'R00', referencia: 'fixo-sintetico-e-interno', arquivo });
  }
  for (const [idPeca, v] of Object.entries(plano.pecas)) {
    v.artefatos = [
      { papel: 'principal', formato: 'md', visibilidade: 'externa' },
      { papel: 'memoria-interna', formato: 'txt', visibilidade: 'interna' },
    ];
    const e = plano.execucao.pecas[idPeca];
    e.revisao = 'R00';
    for (const a of v.artefatos) {
      const rel = 'entregaveis/' + idPeca + '-' + a.papel + '.' + a.formato;
      e.arquivos[a.papel] = rel;
      await writeFile(path.join(root, rel), 'ENSaio sem validade técnica · ' + idPeca + ' · ' + a.papel + '\n');
    }
    for (const d of v.dependencias) e.bases[d] = 'R00';
    for (const [k, tipo] of Object.entries(c.pecas[idPeca].campos)) {
      e.fatos[k] = tipo === 'data' ? dia : tipo === 'lista-opcional' ? [] : tipo === 'lista' ? ['Ensaio'] : 'Ensaio';
      // Os pares usam a mesma lista inicialmente para que comparações e subconjuntos sejam demonstráveis.
      if (tipo === 'lista-opcional' && (c.pecas[idPeca].iguais ?? []).some((par) => par.includes(k))) e.fatos[k] = ['Ensaio'];
      e.fontesFatos[k] = { ref: 'peca:' + idPeca + ':principal', localizador: 'linha 1 · simulação' };
    }
    const ref = { ref: 'insumo:' + v.insumos[0], localizador: 'linha 1 · simulação' };
    e.comprovacoes['REQ-01'] = { resultado: 'atendido', evidencias: [ref] };
  }
  const gravar = async (p = plano) => writeFile(local, JSON.stringify(p, null, 2) + '\n');
  await gravar();
  const pr = (...args) => executar(root, 'producao', ...args, '--confianca', confianca);
  const assinar = (tipo, por, idAlvo, nota) => pr('assinar', tipo, ...(idAlvo ? [idAlvo] : []),
    '--ator', por, '--chave', chaves[por], ...(nota ? ['--nota', nota] : []), '--json');
  const evento = (tipo, lote, referencia, ...outras) => pr('evento', tipo, lote, '--referencia', referencia, '--ator', 'emissor',
    '--chave', chaves.emissor, ...outras, '--json');
  return { root, local, plano, c, confianca, autoridades, chaves, gravar, pr, assinar, evento };
}

export function assinarPiloto(f, { escopo = true, liberar = true } = {}) {
  if (escopo) {
    passou(f.assinar('escopo', 'contrato'));
    for (const t of f.plano.escopo.trilhas) passou(f.assinar('inicio', 'autor', t));
  }
  for (const [p, v] of Object.entries(f.plano.pecas)) {
    if (v.estado === 'dispensada') continue;
    passou(f.assinar('autor', 'autor', p));
    passou(f.assinar('revisao', 'revisor', p, 'Ensaio: decisão fictícia para verificar o fluxo, não a engenharia.'));
  }
  passou(f.assinar('coordenacao', 'coordenador', undefined, 'Ensaio sem validade técnica.'));
  if (liberar) passou(f.assinar('liberar', 'emissor'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pai = process.argv[2] ? path.resolve(process.argv[2]) : await mkdtemp(path.join(tmpdir(), 'engenharia-piloto-'));
  const f = await construirPiloto(pai);
  assinarPiloto(f);
  console.log(passou(f.pr('check', '--ensaio')).stdout.trim());
  const m = JSON.parse(passou(f.pr('pacote', '--ensaio', '--json')).stdout);
  const ok = passou(f.pr('verificar', m.destino, '--hash', m.hash));
  console.log(m.destino);
  console.log(ok.stdout.trim());
}
