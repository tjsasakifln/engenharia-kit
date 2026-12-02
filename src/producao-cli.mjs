import { parseArgs } from 'node:util';
import { json, pastaReal } from './io.mjs';
import { preenchido } from './manifesto.mjs';
import { catalogosProducao, criarPlano } from './planejamento.mjs';
import { auditarLote, avaliarProducao, assinarProducao, historicoProducao, montarEmissao, registrarOcorrencia, verificarEmissao } from './producao.mjs';
import { serializar } from './transacao.mjs';

const usos = {
  perfis: 'perfis',
  iniciar: 'iniciar [--dir trabalho]',
  check: 'check --confianca arquivo [--ensaio]',
  assinar: 'assinar <escopo|inicio|autor|revisao|coordenacao|liberar> [id] --ator id --chave arquivo --confianca arquivo [--nota texto]',
  pacote: 'pacote --confianca arquivo [--ensaio]',
  verificar: 'verificar <pasta-do-pacote> --confianca arquivo [--hash selo]',
  evento: 'evento <remessa|revogacao|substituicao> <lote> --referencia texto --ator id --chave arquivo --confianca arquivo [--substituto lote]',
  historico: 'historico --confianca arquivo [--cabeca selo-independente]',
  auditar: 'auditar <lote> --confianca arquivo [--cabeca selo-independente]',
};

const opcoes = {
  perfis: [],
  iniciar: ['dir'],
  check: ['dir', 'confianca', 'hash-confianca', 'cabeca', 'ensaio'],
  assinar: ['dir', 'confianca', 'hash-confianca', 'cabeca', 'ator', 'chave', 'nota'],
  pacote: ['dir', 'confianca', 'hash-confianca', 'cabeca', 'ensaio'],
  verificar: ['confianca', 'hash-confianca', 'hash'],
  evento: ['dir', 'confianca', 'hash-confianca', 'cabeca', 'ator', 'chave', 'referencia', 'substituto'],
  historico: ['dir', 'confianca', 'hash-confianca', 'cabeca'],
  auditar: ['dir', 'confianca', 'hash-confianca', 'cabeca'],
};

function ajuda(cmd) {
  const prefix = '  engenharia-kit producao ';
  console.log([
    'Produção controlada, separada da montagem interna.',
    '',
    ...(cmd ? [prefix + usos[cmd]] : Object.values(usos).map((u) => prefix + u)),
    '',
    'Use --json para saída estruturada. Nas ações de trabalho, --dir seleciona o trabalho.',
    'Use --hash-confianca para comparar com um selo independente do registro de confiança.',
    'Montar um pacote não envia documentos. Registre remessa, substituição ou revogação já ocorridas.',
  ].join('\n'));
}

function mostrar(cmd, x) {
  if (cmd === 'check') {
    console.log('Produção · ' + x.trabalho + ' · ' + x.ambiente);
    console.log(Object.entries(x.estados).map(([k, v]) => k + '=' + (v ? 'sim' : 'não')).join(' · '));
    for (const a of x.achados) console.log('[' + a.codigo + ']' + (a.id ? ' ' + a.id : '') + ' · ' + a.mensagem);
  } else if (cmd === 'iniciar') console.log('Plano inicial criado em ' + x.arquivo + '. Nenhuma aprovação foi importada.');
  else if (cmd === 'assinar' || cmd === 'evento') console.log((x.repetido ? 'Ato já registrado.' : 'Ato registrado.') + ' Cabeça: ' + x.cabeca);
  else if (cmd === 'pacote') console.log('Pacote ' + x.ambiente + ' disponível em ' + x.destino + '. Selo: ' + x.hash);
  else if (cmd === 'verificar') console.log('Autorização e arquivos verificados para ' + x.ambiente + '. Histórico não consultado. Selo: ' + x.hash);
  else if (cmd === 'auditar') console.log('Dossiê interno íntegro · ' + x.lote + ' · ' + x.estado + ' · ' + x.objetos + ' objetos.');
  else if (cmd === 'historico') {
    console.log('Histórico · ' + x.ambiente + ' · cabeça ' + (x.cabeca ?? '(sem eventos)'));
    for (const lote of x.lotes) console.log(lote.lote + ' · ' + lote.estado + ' · ' + lote.hash);
  } else {
    for (const [id, valores] of Object.entries(x.perfis)) console.log(id + ' · ' + valores.join(', '));
    console.log('Selo do catálogo: ' + x.hash);
  }
}

export async function executarProducao([cmd, ...args]) {
  if (!cmd || ['ajuda', '--help', '-h'].includes(cmd)) return ajuda();
  let maquina = args.includes('--json');
  try {
    if (!Object.hasOwn(usos, cmd)) throw new Error('Subcomando de produção desconhecido. Consulte "producao --help".');
    const options = Object.fromEntries([
      ['json', { type: 'boolean' }], ['help', { type: 'boolean', short: 'h' }],
      ...opcoes[cmd].map((k) => [k, { type: k === 'ensaio' ? 'boolean' : 'string' }]),
    ]);
    const { values: v, positionals: pos } = parseArgs({ args, options, allowPositionals: true, strict: true });
    maquina = Boolean(v.json);
    if (v.help) return ajuda(cmd);
    const max = ['evento', 'assinar'].includes(cmd) ? 2 : ['verificar', 'auditar'].includes(cmd) ? 1 : 0;
    const min = cmd === 'evento' ? 2 : ['assinar', 'verificar', 'auditar'].includes(cmd) ? 1 : 0;
    if (pos.length < min || pos.length > max) throw new Error('Uso: engenharia-kit producao ' + usos[cmd]);
    const arg = (nome) => {
      if (!preenchido(v[nome])) throw new Error('Informe --' + nome + '.');
      return v[nome].trim();
    };
    let resultado;
    if (cmd === 'perfis') {
      const c = await catalogosProducao();
      resultado = { ...c.aceite, hash: c.hash };
    } else {
      const root = await pastaReal(cmd === 'verificar' ? pos[0] : v.dir === undefined ? process.cwd() : arg('dir'));
      if (cmd === 'iniciar') resultado = { arquivo: await serializar(root, () => criarPlano(root)), aprovacoesImportadas: false };
      else {
        const opts = {
          confianca: arg('confianca'), hashConfianca: v['hash-confianca'], cabeca: v.cabeca,
          ensaio: Boolean(v.ensaio), hash: v.hash,
        };
        if (cmd === 'check') {
          resultado = (await avaliarProducao(root, opts)).relatorio;
          if (!(opts.ensaio ? resultado.aptoNoEnsaio : resultado.aptoEmissao)) process.exitCode = 1;
        } else if (cmd === 'pacote') resultado = await montarEmissao(root, opts);
        else if (cmd === 'verificar') resultado = await verificarEmissao(root, opts);
        else if (cmd === 'historico') resultado = await historicoProducao(root, opts);
        else if (cmd === 'auditar') resultado = await auditarLote(root, pos[0], opts);
        else {
          Object.assign(opts, { ator: arg('ator'), chave: arg('chave'), nota: v.nota });
          if (cmd === 'assinar') resultado = await assinarProducao(root, pos[0], pos[1], opts);
          else resultado = await registrarOcorrencia(root, pos[0], pos[1], { ...opts, referencia: arg('referencia'), substituto: v.substituto });
        }
      }
    }
    if (maquina) process.stdout.write(json(resultado));
    else mostrar(cmd, resultado);
  } catch (error) {
    process.exitCode = 1;
    if (!maquina) throw error;
    const codigo = error.codigo ?? 'OPERACAO_NAO_CONCLUIDA';
    process.stdout.write(json({
      versao: 1, modo: 'producao', aptoEmissao: false, aptoNoEnsaio: false,
      codigo, achados: [{ nivel: 'erro', etapa: 'operacao', codigo, mensagem: error.message }],
    }));
  }
}
