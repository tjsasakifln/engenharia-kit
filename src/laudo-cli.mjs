import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { escreverAtomico, escreverNovo, json, pastaReal } from './io.mjs';
import { preenchido } from './manifesto.mjs';
import { REGISTRO, parecerMarkdown, verificarLaudo } from './conformidade.mjs';

const usos = {
  modelo: 'modelo [--dir trabalho]',
  verificar: 'verificar [--dir trabalho] [--acervo pasta-de-normas] [--parecer] [--json]',
};

function ajuda() {
  console.log([
    'Conformidade do laudo pericial judicial (perito do juízo, processo civil).',
    '',
    ...Object.values(usos).map((u) => '  engenharia-kit laudo ' + u),
    '',
    'modelo cria pericia/laudo.json e pericia/estrutura-do-laudo.md sem sobrescrever.',
    'verificar confere cada exigência e retorna 1 se houver pendência ou desacordo.',
    '--parecer grava pericia/conformidade.md com o resultado.',
  ].join('\n'));
}

export async function executarLaudo(args) {
  const [cmd, ...resto] = args;
  if (!cmd || ['-h', '--help', 'ajuda'].includes(cmd)) return ajuda();
  if (!Object.hasOwn(usos, cmd)) throw new Error('Ação desconhecida: laudo ' + cmd + '. Consulte laudo --help.');
  let v;
  try {
    v = parseArgs({ args: resto, strict: true, allowPositionals: false, options: {
      dir: { type: 'string' }, acervo: { type: 'string' }, json: { type: 'boolean' }, parecer: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    } }).values;
  } catch {
    throw new Error('Argumentos inválidos. Uso: engenharia-kit laudo ' + usos[cmd]);
  }
  if (v.help) return console.log('engenharia-kit laudo ' + usos[cmd]);
  for (const k of ['dir', 'acervo']) if (v[k] !== undefined && !preenchido(v[k])) throw new Error('Informe --' + k + ' com um valor não vazio.');
  const root = await pastaReal(v.dir ?? process.cwd());
  if (cmd === 'modelo') {
    for (const [destino, origem] of [[REGISTRO, 'laudo.json'], ['pericia/estrutura-do-laudo.md', 'estrutura-do-laudo.md']]) {
      await escreverNovo(root, destino, await readFile(new URL('../modelos/pericia/' + origem, import.meta.url), 'utf8'));
    }
    console.log('Criados ' + REGISTRO + ' e pericia/estrutura-do-laudo.md.');
    return;
  }
  const acervo = v.acervo === undefined ? undefined : await pastaReal(v.acervo);
  const r = await verificarLaudo(root, { acervo });
  if (v.parecer) await escreverAtomico(root, 'pericia/conformidade.md', parecerMarkdown(r));
  if (v.json) process.stdout.write(json(r));
  else {
    const nome = { atende: 'atende', pendente: 'PENDENTE', 'nao-atende': 'NÃO ATENDE' };
    console.log(r.titulo + (r.processo ? ' · ' + r.processo : ''));
    for (const q of r.requisitos) {
      console.log(q.id + ' [' + nome[q.situacao] + '] ' + q.dispositivo + ' — ' + q.exigencia);
      for (const a of q.achados) console.log('    [' + a.nivel + '] ' + a.mensagem);
    }
    console.log((r.conforme ? 'Conforme ao modelo.' : 'Não conforme ao modelo.') + ' Atende ' + r.resumo.atende + '/' + r.resumo.total +
      '. A conformidade documental não substitui a leitura técnica do laudo.');
  }
  if (!r.conforme) process.exitCode = 1;
}
