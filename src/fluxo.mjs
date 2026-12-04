import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { arquivoLocal, escreverNovo, hoje, json, lerJson, resumoArquivo, selo } from './io.mjs';
import {
  baseDaRevisao, caminhoEntregavel, carregarManifesto, chaveRevisao, dadosInsumo, gravarManifesto,
  digest, revisoesConferidas, insumoPronto, lerManifesto, objeto, preenchido, referenciaLocal, validarManifesto,
} from './manifesto.mjs';
import { catalogo, versaoKit } from './projeto.mjs';
import { codigoPacote, copiarConferido, publicarPasta, validarArquivosPacote } from './pacotes.mjs';
import { serializar } from './transacao.mjs';

export async function registrarInsumo(root, id, dados) {
  await serializar(root, async () => {
    const m = await carregarManifesto(root);
    const v = m.insumos.find((item) => item.id === id);
    if (!v) throw new Error('Insumo não encontrado: ' + id);
    const local = referenciaLocal(dados.referencia);
    if (local) await arquivoLocal(root, local);
    Object.assign(v, dados, { referencia: local ?? dados.referencia, estado: 'registrado', motivo: '' });
    await gravarManifesto(root, m);
  });
}

export async function dispensar(root, id, motivo) {
  await serializar(root, async () => {
    const m = await carregarManifesto(root);
    const insumo = m.insumos.find((v) => v.id === id);
    const entrega = m.entregaveis.find((v) => v.id === id);
    if (insumo) Object.assign(insumo, { estado: 'nao-aplicavel', motivo, origem: '', revisao: '', referencia: '' });
    else if (entrega) {
      // A dispensa não apaga quais bytes cada código de revisão já identificou.
      Object.assign(entrega, {
        revisoes: revisoesConferidas(entrega),
        estado: 'nao-aplicavel', motivo, arquivo: '', revisao: '', responsavel: '', conferencia: null,
      });
    }
    else throw new Error('Insumo ou entregável não encontrado: ' + id);
    await gravarManifesto(root, m);
  });
}

async function baseDocumental(root, m, peca) {
  const base = baseDaRevisao(m, peca);
  for (const insumo of base.insumos) {
    const local = insumo.estado === 'registrado' ? referenciaLocal(insumo.referencia) : null;
    if (local) {
      const r = await resumoArquivo(await arquivoLocal(root, local));
      if (!r.bytes) throw new Error('Insumo local vazio: ' + insumo.id);
      insumo.sha256 = r.sha256;
    }
  }
  return base;
}

export async function registrarRevisao(root, id, { arquivo, revisao, responsavel, por, em }) {
  if (em > hoje()) throw new Error('A data da conferência não pode estar no futuro.');
  await serializar(root, async () => {
    const m = await carregarManifesto(root);
    const v = m.entregaveis.find((item) => item.id === id);
    if (!v) throw new Error('Entregável não encontrado: ' + id);
    if (!preenchido(m.trabalho.finalidade)) throw new Error('Defina trabalho.finalidade em engenharia.json antes de registrar a revisão.');
    const base = await baseDocumental(root, m, v);
    const faltas = base.insumos.filter((item) => !insumoPronto(item)).map((item) => item.id);
    if (faltas.length) throw new Error('Registre ou justifique os insumos desta peça: ' + faltas.join(', ') + '.');
    const r = await resumoArquivo(await arquivoLocal(root, caminhoEntregavel(arquivo)));
    if (!r.bytes) throw new Error('Não é possível registrar um arquivo vazio.');
    const historico = revisoesConferidas(v);
    const chave = chaveRevisao(revisao);
    const mesmoCodigo = historico.filter((h) => chaveRevisao(h.revisao) === chave);
    if (mesmoCodigo.some((h) => h.sha256 !== r.sha256)) {
      throw new Error('Os bytes mudaram. Informe um novo código de revisão. ' +
        'O código ' + revisao + ' já identificou outro conteúdo desta peça.');
    }
    if (!mesmoCodigo.length) historico.push({ revisao, sha256: r.sha256 });
    Object.assign(v, {
      revisoes: historico,
      arquivo, revisao, responsavel, motivo: '', estado: 'revisado',
      conferencia: { arquivo, revisao, responsavel, por, em, sha256: r.sha256, base },
    });
    await gravarManifesto(root, m);
  });
}

export function relatorioDocumentalInvalido(mensagem, codigo = 'MANIFESTO_INVALIDO') {
  return {
    versao: 2, modo: 'documental', codigo, valido: false, pronto: false,
    prontoDocumental: false, aptoEmissao: false, trabalho: null, resumo: null,
    achados: [{ nivel: 'erro', id: null, codigo, mensagem }],
  };
}

export async function avaliar(root) {
  const achados = [];
  const adicionar = (nivel, id, mensagem) => achados.push({ nivel, id, mensagem });
  let m;
  try {
    m = await lerManifesto(root);
    for (const erro of validarManifesto(m)) adicionar('erro', null, erro);
  } catch (error) {
    adicionar('erro', null, error.message);
  }
  if (achados.length) {
    return { relatorio: { ...relatorioDocumentalInvalido('Manifesto inválido'), achados } };
  }
  const prontos = [];
  if (!preenchido(m.trabalho.finalidade)) adicionar('pendencia', null, 'Defina a finalidade do trabalho no manifesto.');
  const trilhas = await catalogo();
  for (const id of m.trilhas) {
    const t = trilhas.find((v) => v.id === id);
    if (!t) adicionar('pendencia', id, 'Trilha não reconhecida neste catálogo.');
    else {
      for (const e of t.entregaveis) {
        if (!m.entregaveis.some((v) => v.id === e.id)) adicionar('pendencia', e.id, 'Peça da trilha ausente. Registre a dispensa documental se estiver fora do escopo.');
      }
    }
  }
  for (const v of m.insumos) {
    if (insumoPronto(v)) continue;
    const motivos = {
      pendente: 'Insumo ainda não registrado.',
      registrado: 'Insumo registrado sem origem, revisão ou referência.',
      'nao-aplicavel': 'Dispensa de insumo sem justificativa.',
    };
    adicionar('pendencia', v.id, motivos[v.estado]);
  }
  for (const v of m.entregaveis) {
    if (v.estado === 'nao-aplicavel') {
      if (!preenchido(v.motivo)) adicionar('pendencia', v.id, 'Dispensa de entrega sem justificativa.');
      continue;
    }
    if (v.estado !== 'revisado' || !v.conferencia) {
      adicionar('pendencia', v.id, 'Entrega sem conferência registrada.');
      continue;
    }
    const c = v.conferencia;
    try {
      if (c.em > hoje() || c.arquivo !== v.arquivo || c.revisao !== v.revisao || c.responsavel !== v.responsavel ||
          !isDeepStrictEqual(c.base, await baseDocumental(root, m, v))) {
        adicionar('pendencia', v.id, 'A data, base ou identificação da peça não corresponde à conferência atual. Registre outra conferência.');
        continue;
      }
      const resumo = await resumoArquivo(await arquivoLocal(root, caminhoEntregavel(v.arquivo)));
      if (resumo.bytes && c.sha256 === resumo.sha256) {
        prontos.push({ item: v, ...resumo });
        if (chaveRevisao(c.por) === chaveRevisao(c.responsavel)) {
          adicionar('aviso', v.id, 'Responsável e revisor declarados são a mesma pessoa. A conferência não é independente.');
        }
      }
      else adicionar('pendencia', v.id, 'O arquivo mudou desde a conferência. Confira e registre outra revisão.');
    } catch (error) {
      adicionar('pendencia', v.id, error.message);
    }
  }
  for (const p of m.pendencias) {
    if (p.estado === 'aberta') {
      adicionar(p.bloqueante ? 'pendencia' : 'aviso', p.id, p.descricao);
    } else if (!preenchido(p.evidencia)) {
      adicionar(p.bloqueante ? 'pendencia' : 'aviso', p.id, 'Pendência marcada como resolvida sem referência de evidência.');
    }
  }
  if (m.entregaveis.every((item) => item.estado === 'nao-aplicavel')) {
    adicionar('pendencia', null, 'O pacote precisa de pelo menos um entregável aplicável.');
  }
  const pronto = achados.every((v) => v.nivel === 'aviso') && prontos.length > 0;
  return {
    manifesto: m,
    prontos,
    relatorio: {
      versao: 2,
      modo: 'documental',
      codigo: pronto ? 'DOCUMENTAL_PRONTO' : 'DOCUMENTAL_PENDENTE',
      valido: true,
      pronto,
      prontoDocumental: pronto,
      aptoEmissao: false,
      trabalho: m.trabalho,
      trilhas: m.trilhas,
      resumo: {
        insumos: m.insumos.length,
        insumosResolvidos: m.insumos.filter(insumoPronto).length,
        entregaveis: m.entregaveis.length,
        entregaveisConferidos: prontos.length,
        entregaveisDispensados: m.entregaveis.filter((v) => v.estado === 'nao-aplicavel' && preenchido(v.motivo)).length,
      },
      achados,
    },
  };
}

// Texto fixo. O verificador o compara, para que o aviso de não autorização não possa ser trocado.
const leiamePacote = (revisao) => [
  '# Pacote interno · ' + revisao, '',
  '**Não autorizado para emissão.** Este diretório é um retrato documental, não um registro de emissão.',
  'Os hashes SHA-256 permitem verificar a identidade das cópias. A conferência foi informada pela equipe.', '',
].join('\n');

export async function montarPacote(root, revisao) {
  return await serializar(root, async () => {
    const { relatorio, manifesto, prontos } = await avaliar(root);
    if (!relatorio.pronto) throw new Error('O pacote não foi criado. Rode "check" para ver o que falta.');
    const arquivos = [];
    for (const { item: v, sha256, bytes } of prontos) {
      const nome = path.posix.basename(v.arquivo);
      arquivos.push({
        id: v.id, titulo: v.titulo, arquivo: 'arquivos/' + v.id + '/' + nome,
        revisao: v.revisao, responsavel: v.responsavel, conferidoPor: v.conferencia.por,
        conferidoEm: v.conferencia.em, insumos: [...v.insumos], sha256, bytes,
      });
    }
    const usados = new Set(arquivos.flatMap((v) => v.insumos));
    const m = {
      versao: 1, kit: versaoKit, pacote: revisao, montadoEm: new Date().toISOString(),
      tipo: 'interno', autorizadoParaEmissao: false,
      trabalho: manifesto.trabalho, trilhas: manifesto.trilhas,
      arquivos, insumos: manifesto.insumos.filter((v) => usados.has(v.id)).map(dadosInsumo),
      dispensas: manifesto.entregaveis.filter((v) => v.estado === 'nao-aplicavel')
        .map(({ id, motivo }) => ({ id, motivo })),
      avisos: relatorio.achados,
    };
    const base = selo(manifesto);
    const destino = await publicarPasta(root, 'pacotes', revisao, async (estagio) => {
      for (const [i, arq] of arquivos.entries()) {
        await copiarConferido(root, prontos[i].item.arquivo, estagio, arq.arquivo, arq);
      }
      await escreverNovo(estagio, 'manifesto.json', json(m));
      await escreverNovo(estagio, 'README.md', leiamePacote(revisao));
    }, async () => {
      const conferido = await avaliar(root);
      if (!conferido.relatorio.pronto || selo(conferido.manifesto) !== base) {
        throw new Error('A base documental mudou durante a montagem. Reexecute após conferir a revisão.');
      }
    });
    return { destino, arquivos: arquivos.length, hash: selo(m) };
  });
}

export async function verificarPacoteInterno(root, revisao, hash) {
  if (!codigoPacote(revisao) || (hash !== undefined && !digest(hash))) throw new Error('Código de pacote ou selo inválido.');
  const file = await arquivoLocal(root, 'pacotes/' + revisao + '/manifesto.json');
  const m = await lerJson(file, 'Manifesto do pacote interno');
  // Só um pacote montado pela v0.1 pode omitir tipo e aviso. Remover esses campos de um pacote
  // atual não pode dispensar a comparação do README que declara a não autorização.
  const legado = objeto(m) && m.tipo === undefined && m.autorizadoParaEmissao === undefined &&
    typeof m.kit === 'string' && /^0\.1\.\d+$/u.test(m.kit);
  if (!objeto(m) || m.versao !== 1 || m.pacote !== revisao ||
      (!legado && (m.tipo !== 'interno' || m.autorizadoParaEmissao !== false))) {
    throw new Error('Manifesto de pacote interno inválido.');
  }
  const calculado = selo(m);
  if (hash !== undefined && hash !== calculado) throw new Error('O selo não corresponde ao manifesto esperado.');
  await validarArquivosPacote(path.dirname(file), m.arquivos, ['manifesto.json', 'README.md']);
  // Pacotes da v0.1 não declaram tipo e tinham outro texto de apresentação.
  if (!legado) {
    const leiame = await readFile(await arquivoLocal(root, 'pacotes/' + revisao + '/README.md'), 'utf8');
    if (leiame !== leiamePacote(revisao)) throw new Error('O README do pacote foi alterado após a montagem.');
  }
  return { integro: true, autorizadoParaEmissao: false, pacote: revisao, hash: calculado, seloComparado: hash !== undefined };
}
