#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { json, pastaReal } from '../src/io.mjs';
import { dataIso, preenchido, slug } from '../src/manifesto.mjs';
import { atualizarAgente, catalogo, criarTrabalho, versaoKit } from '../src/projeto.mjs';
import { avaliar, dispensar, montarPacote, registrarInsumo, registrarRevisao, relatorioDocumentalInvalido, verificarPacoteInterno } from '../src/fluxo.mjs';
import { serializar } from '../src/transacao.mjs';

const USO = {
  trilhas: 'trilhas [--json]',
  init: 'init <id> --trilhas <ids separados por vírgula> [--nome <nome>] [--fase <fase>] [--finalidade <fim>] [--dir <pasta-pai>]',
  status: 'status [--dir <trabalho>] [--json]',
  check: 'check [--dir <trabalho>] [--json]',
  'registrar-insumo': 'registrar-insumo <id> --origem <autor ou sistema> --rev <revisão> --referencia <localizador> [--dir <trabalho>]',
  'registrar-revisao': 'registrar-revisao <id> --arquivo <entregaveis/arquivo> --rev <revisão> --responsavel <nome> --revisor <nome> --data <AAAA-MM-DD> [--dir <trabalho>]',
  dispensar: 'dispensar <id> --motivo <justificativa de escopo> [--dir <trabalho>]',
  pacote: 'pacote <código> [--dir <trabalho>]',
  'verificar-pacote': 'verificar-pacote <código> [--hash <SHA-256>] [--json] [--dir <trabalho>]',
  atualizar: 'atualizar [--dir <trabalho>]',
};

const ACOES = {
  trilhas: { bool: ['json'] },
  init: { pos: 1, strings: ['dir', 'trilhas', 'nome', 'fase', 'finalidade'] },
  status: { strings: ['dir'], bool: ['json'] },
  check: { strings: ['dir'], bool: ['json'] },
  'registrar-insumo': { pos: 1, strings: ['dir', 'origem', 'rev', 'referencia'] },
  'registrar-revisao': { pos: 1, strings: ['dir', 'arquivo', 'rev', 'responsavel', 'revisor', 'data'] },
  dispensar: { pos: 1, strings: ['dir', 'motivo'] },
  pacote: { pos: 1, strings: ['dir'] },
  'verificar-pacote': { pos: 1, strings: ['dir', 'hash'], bool: ['json'] },
  atualizar: { strings: ['dir'] },
};

function ajuda(cmd) {
  if (cmd) return console.log('engenharia-kit ' + USO[cmd]);
  console.log([
    'Engenharia Kit ' + versaoKit,
    'Inicie trabalhos por trilha e acompanhe a revisão dos entregáveis.',
    '',
    ...Object.values(USO).map((uso) => '  engenharia-kit ' + uso),
    '  engenharia-kit producao --help',
    '  engenharia-kit laudo --help',
    '',
    'Em init, --dir indica a pasta-pai. Nos demais comandos indica a pasta do trabalho.',
    'check retorna 1 se houver inconsistências ou pendências documentais.',
  ].join('\n'));
}

function argumento(arg, valor) {
  if (!preenchido(valor)) throw new Error('Informe --' + arg + ' com um valor não vazio e em uma linha.');
  return valor.trim();
}

function mostrar(relatorio) {
  if (relatorio.valido) {
    const { trabalho, trilhas, resumo } = relatorio;
    console.log(trabalho.nome + ' (' + trabalho.id + ') · ' + trabalho.fase);
    console.log('Trilhas: ' + trilhas.join(', '));
    console.log('Insumos resolvidos: ' + resumo.insumosResolvidos + '/' + resumo.insumos);
    console.log('Entregáveis conferidos: ' + resumo.entregaveisConferidos + '/' + resumo.entregaveis +
      ' · dispensados: ' + resumo.entregaveisDispensados);
    console.log(relatorio.pronto ? 'Pacote interno disponível para montagem.' : 'Pacote interno ainda não disponível.');
    console.log('Esta checagem não autoriza emissão.');
  }
  for (const v of relatorio.achados) {
    console.log('[' + v.nivel + '] ' + (v.id ? v.id + ' · ' : '') + v.mensagem);
  }
}

async function executar([cmd, ...args]) {
  if (!cmd || ['-h', '--help', 'ajuda', 'help'].includes(cmd)) return ajuda();
  if (cmd === '--version' || cmd === '-v') return console.log(versaoKit);
  if (cmd === 'producao') return (await import('../src/producao-cli.mjs')).executarProducao(args);
  if (cmd === 'laudo') return (await import('../src/laudo-cli.mjs')).executarLaudo(args);
  if (!Object.hasOwn(ACOES, cmd)) throw new Error('Comando desconhecido: ' + cmd + '. Consulte --help.');
  const { pos = 0, strings = [], bool = [] } = ACOES[cmd];
  const options = Object.fromEntries([
    ['help', { type: 'boolean', short: 'h' }],
    ...strings.map((v) => [v, { type: 'string' }]),
    ...bool.map((v) => [v, { type: 'boolean' }]),
  ]);
  let parsed;
  try {
    parsed = parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch {
    throw new Error('Argumentos inválidos. Uso: engenharia-kit ' + USO[cmd]);
  }
  const { values, positionals } = parsed;
  if (values.help) return ajuda(cmd);
  if (positionals.length !== pos) throw new Error('Uso: engenharia-kit ' + USO[cmd]);
  const [id] = positionals;
  const arg = (chave) => argumento(chave, values[chave]);

  if (cmd === 'trilhas') {
    const itens = await catalogo();
    if (values.json) return process.stdout.write(json(itens));
    for (const v of itens) console.log(v.id.padEnd(20) + ' ' + v.nome + ' · ' + v.descricao);
    return;
  }
  let root;
  try {
    root = await pastaReal(values.dir === undefined ? process.cwd() : arg('dir'));
  } catch (error) {
    if (values.json && ['check', 'status', 'verificar-pacote'].includes(cmd)) {
      process.stdout.write(json(relatorioDocumentalInvalido('Pasta de trabalho indisponível: ' + error.message, 'PASTA_INDISPONIVEL')));
      process.exitCode = 1;
      return;
    }
    throw error;
  }
  switch (cmd) {
    case 'init': {
      if (!slug(id)) throw new Error('Use um ID como galpao-exemplo, em minúsculas, sem espaços nem barras.');
      const ids = [...new Set(arg('trilhas').split(',').map((v) => v.trim()))];
      if (!ids.every(slug)) throw new Error('Informe IDs válidos em --trilhas. Consulte "trilhas".');
      const trabalho = {
        id, nome: values.nome === undefined ? id : arg('nome'),
        fase: values.fase === undefined ? 'triagem' : arg('fase'),
        finalidade: values.finalidade === undefined ? '' : arg('finalidade'),
      };
      const resultado = await criarTrabalho(root, trabalho, ids);
      console.log('Trabalho criado em ' + resultado.root);
      console.log('Comece por gestao/escopo.md e engenharia.json.');
      break;
    }
    case 'status':
    case 'check': {
      const { relatorio } = await avaliar(root);
      if (values.json) process.stdout.write(json(relatorio));
      else mostrar(relatorio);
      if (!(cmd === 'check' ? relatorio.pronto : relatorio.valido)) process.exitCode = 1;
      break;
    }
    case 'registrar-insumo':
      await registrarInsumo(root, id, { origem: arg('origem'), revisao: arg('rev'), referencia: arg('referencia') });
      console.log('Insumo registrado: ' + id);
      break;
    case 'registrar-revisao': {
      const em = arg('data');
      if (!dataIso(em)) throw new Error('Use uma data válida no formato AAAA-MM-DD para --data.');
      await registrarRevisao(root, id, {
        arquivo: arg('arquivo'), revisao: arg('rev'), responsavel: arg('responsavel'), por: arg('revisor'), em,
      });
      console.log('Conferência registrada: ' + id);
      break;
    }
    case 'dispensar':
      await dispensar(root, id, arg('motivo'));
      console.log('Item marcado como não aplicável: ' + id);
      break;
    case 'pacote': {
      const p = await montarPacote(root, id);
      console.log('Pacote interno montado em ' + p.destino + ' (' + p.arquivos + ' arquivo(s)).');
      console.log('Selo do manifesto: ' + p.hash);
      break;
    }
    case 'verificar-pacote': {
      try {
        const p = await verificarPacoteInterno(root, id, values.hash);
        if (values.json) process.stdout.write(json(p));
        else console.log('Pacote interno íntegro. Selo do manifesto: ' + p.hash);
      } catch (error) {
        if (!values.json) throw error;
        process.stdout.write(json({ integro: false, autorizadoParaEmissao: false, codigo: 'PACOTE_INVALIDO', mensagem: error.message }));
        process.exitCode = 1;
      }
      break;
    }
    case 'atualizar': {
      const a = await serializar(root, () => atualizarAgente(root));
      console.log(a.alterados.length
        ? 'Skills sincronizadas com o kit ' + a.versao + '. Nenhuma peça do trabalho foi alterada.'
        : 'Skills já sincronizadas com o kit ' + a.versao + '.');
      break;
    }
  }
}

try {
  await executar(process.argv.slice(2));
} catch (error) {
  if (['check', 'status'].includes(process.argv[2]) && process.argv.slice(3).includes('--json')) {
    process.stdout.write(json(relatorioDocumentalInvalido(error.message, 'OPERACAO_NAO_CONCLUIDA')));
  } else process.stderr.write('Erro: ' + error.message + '\n');
  process.exitCode = 1;
}
