import { constants } from 'node:fs';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { arquivoLocal, escreverNovo, json, nomeArquivoSeguro, pastaLocal, resumoArquivo } from './io.mjs';
import {
  baseDaRevisao, caminhoEntregavel, carregarManifesto, dadosInsumo, gravarManifesto,
  insumoPronto, lerManifesto, preenchido, validarManifesto,
} from './manifesto.mjs';
import { versaoKit } from './projeto.mjs';

export async function registrarInsumo(root, id, dados) {
  const m = await carregarManifesto(root);
  const v = m.insumos.find((item) => item.id === id);
  if (!v) throw new Error('Insumo não encontrado: ' + id);
  Object.assign(v, dados, { estado: 'registrado', motivo: '' });
  await gravarManifesto(root, m);
}

export async function dispensar(root, id, motivo) {
  const m = await carregarManifesto(root);
  const insumo = m.insumos.find((v) => v.id === id);
  const entrega = m.entregaveis.find((v) => v.id === id);
  if (insumo) Object.assign(insumo, { estado: 'nao-aplicavel', motivo, origem: '', revisao: '', referencia: '' });
  else if (entrega) Object.assign(entrega, { estado: 'nao-aplicavel', motivo, arquivo: '', revisao: '', responsavel: '', conferencia: null });
  else throw new Error('Insumo ou entregável não encontrado: ' + id);
  await gravarManifesto(root, m);
}

export async function registrarRevisao(root, id, { arquivo, revisao, responsavel, por, em }) {
  const m = await carregarManifesto(root);
  const v = m.entregaveis.find((item) => item.id === id);
  if (!v) throw new Error('Entregável não encontrado: ' + id);
  if (!preenchido(m.trabalho.finalidade)) throw new Error('Defina trabalho.finalidade em engenharia.json antes de registrar a revisão.');
  const base = baseDaRevisao(m, v);
  const faltas = base.insumos.filter((item) => !insumoPronto(item)).map((item) => item.id);
  if (faltas.length) throw new Error('Registre ou justifique os insumos desta peça: ' + faltas.join(', ') + '.');
  const r = await resumoArquivo(await arquivoLocal(root, caminhoEntregavel(arquivo)));
  if (!r.bytes) throw new Error('Não é possível registrar um arquivo vazio.');
  Object.assign(v, {
    arquivo, revisao, responsavel, motivo: '', estado: 'revisado',
    conferencia: { arquivo, revisao, responsavel, por, em, sha256: r.sha256, base },
  });
  await gravarManifesto(root, m);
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
    return { relatorio: { valido: false, pronto: false, trabalho: null, resumo: null, achados } };
  }
  const prontos = [];
  if (!preenchido(m.trabalho.finalidade)) adicionar('pendencia', null, 'Defina a finalidade do trabalho no manifesto.');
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
    if (c.arquivo !== v.arquivo || c.revisao !== v.revisao || c.responsavel !== v.responsavel ||
        !isDeepStrictEqual(c.base, baseDaRevisao(m, v))) {
      adicionar('pendencia', v.id, 'A base ou identificação da peça mudou desde a conferência. Confira e registre outra revisão.');
      continue;
    }
    try {
      const resumo = await resumoArquivo(await arquivoLocal(root, caminhoEntregavel(v.arquivo)));
      if (resumo.bytes && c.sha256 === resumo.sha256) prontos.push({ item: v, ...resumo });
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
  return {
    manifesto: m,
    prontos,
    relatorio: {
      valido: true,
      pronto: achados.every((v) => v.nivel === 'aviso') && prontos.length > 0,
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

export async function montarPacote(root, revisao) {
  if (!nomeArquivoSeguro(revisao) || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/u.test(revisao)) {
    throw new Error('Use um código de pacote como R01, sem espaços nem barras.');
  }
  const { relatorio, manifesto, prontos } = await avaliar(root);
  if (!relatorio.pronto) throw new Error('O pacote não foi criado. Rode "check" para ver o que falta.');
  const pai = await pastaLocal(root, 'pacotes');
  const destino = path.join(pai, revisao);
  try {
    await mkdir(destino);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Já existe um pacote com esse código. Nenhum arquivo foi alterado.');
    throw error;
  }
  try {
    const arquivos = [];
    for (const { item: v, sha256, bytes } of prontos) {
      const pasta = await pastaLocal(destino, 'arquivos/' + v.id);
      const nome = path.posix.basename(v.arquivo);
      const copia = path.join(pasta, nome);
      await copyFile(await arquivoLocal(root, caminhoEntregavel(v.arquivo)), copia, constants.COPYFILE_EXCL);
      const resumo = await resumoArquivo(copia);
      if (resumo.sha256 !== sha256 || resumo.bytes !== bytes) {
        throw new Error('O arquivo mudou durante a montagem: ' + v.id + '.');
      }
      arquivos.push({
        id: v.id, titulo: v.titulo, arquivo: 'arquivos/' + v.id + '/' + nome,
        revisao: v.revisao, responsavel: v.responsavel, conferidoPor: v.conferencia.por,
        conferidoEm: v.conferencia.em, insumos: [...v.insumos], sha256, bytes,
      });
    }
    await escreverNovo(destino, 'manifesto.json', json({
      versao: 1, kit: versaoKit, pacote: revisao, montadoEm: new Date().toISOString(),
      trabalho: manifesto.trabalho, trilhas: manifesto.trilhas,
      arquivos, insumos: manifesto.insumos.map(dadosInsumo),
      dispensas: manifesto.entregaveis.filter((v) => v.estado === 'nao-aplicavel')
        .map(({ id, motivo }) => ({ id, motivo })),
      avisos: relatorio.achados,
    }));
    await escreverNovo(destino, 'README.md', [
      '# Pacote local · ' + revisao, '',
      'Este diretório é um retrato documental, não um registro de emissão. O manifesto inclui as revisões,',
      'referências e hashes SHA-256 das cópias. O registro de conferência foi informado pela equipe.',
      'Os arquivos-fonte dos insumos e os rascunhos não foram copiados.', '',
    ].join('\n'));
    return { destino, arquivos: arquivos.length };
  } catch (error) {
    await rm(destino, { recursive: true, force: true });
    throw error;
  }
}
