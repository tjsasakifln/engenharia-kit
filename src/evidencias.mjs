import { arquivoLocal, resumoArquivo, selo } from './io.mjs';
import { caminhoEntregavel, idItem, objeto } from './manifesto.mjs';
import { verificarFormato } from './formatos.mjs';
import { codigoPacote } from './pacotes.mjs';
import { analisarFatos, provar, texto } from './planejamento.mjs';

function localizador(ref, disponiveis) {
  if (!objeto(ref) || !disponiveis.has(ref.ref) || !texto(ref.localizador)) return null;
  return { ref: ref.ref, localizador: ref.localizador, sha256: disponiveis.get(ref.ref).sha256 };
}

export async function validarExecucao(root, m, p, c, esc, add) {
  const erro = (codigo, id, msg, campo) => add('verificacao', codigo, id, msg, campo);
  const d = p.execucao;
  const pecas = new Map();
  const insumos = new Map();
  const pendencias = [];
  if (!objeto(d.insumos) || !objeto(d.pecas) || !Array.isArray(d.pendencias)) {
    erro('EXECUCAO_INVALIDA', null, 'A execução precisa de mapas de insumos, peças e lista de pendências.');
    return { pecas, insumos, pendencias };
  }
  if (!codigoPacote(d.lote)) erro('LOTE_INVALIDO', null, 'Informe o código de lote que será autorizado para emissão.');
  const reunidos = new Map();
  for (const id of new Set([...esc.ativas.values()].flatMap((v) => v.insumos))) {
    const i = d.insumos[id];
    if (m.insumos.find((v) => v.id === id)?.estado === 'nao-aplicavel') {
      erro('INSUMO_DISPENSADO_EM_USO', id, 'O insumo está em uso no plano e dispensado no manifesto documental.');
      continue;
    }
    if (!objeto(i) || !['origem', 'revisao', 'referencia'].every((k) => texto(i[k]))) {
      erro('INSUMO_SEM_ORIGEM', id, 'Identifique origem, versão e referência estável do insumo.');
      continue;
    }
    if (!texto(i.arquivo) || !i.arquivo.startsWith('insumos/')) {
      erro('INSUMO_APENAS_REFERENCIADO', id, 'Sem os bytes da versão conferida em insumos/. Metadado não é leitura de conteúdo.');
      continue;
    }
    try {
      const bytes = await resumoArquivo(await arquivoLocal(root, i.arquivo));
      if (!bytes.bytes) throw new Error('Insumo vazio.');
      const item = { id, origem: i.origem, revisao: i.revisao, referencia: i.referencia, arquivo: i.arquivo, ...bytes };
      insumos.set(id, item);
      reunidos.set('insumo:' + id, item);
    } catch (x) { erro('INSUMO_INDISPONIVEL', id, x.message); }
  }
  const caminhos = new Set();
  const hashes = new Set();
  for (const id of esc.ordem) {
    const v = esc.ativas.get(id);
    const e = d.pecas[id];
    let ok = true;
    const falha = (codigo, msg, campo) => { ok = false; erro(codigo, id, msg, campo); };
    if (!objeto(e) || !codigoPacote(e.revisao) || !objeto(e.arquivos) || !objeto(e.bases) ||
        !objeto(e.fatos) || !objeto(e.fontesFatos) || !objeto(e.comprovacoes)) {
      falha('PECA_SEM_EXECUCAO', 'Identifique revisão, arquivos, bases, fatos, fontes e verificações por requisito.');
      continue;
    }
    const disponiveis = new Map();
    const fontes = [];
    for (const i of v.insumos) {
      if (!insumos.has(i)) falha('BASE_NAO_CONFERIDA', 'A peça precisa do insumo conferido ' + i + '.');
      else {
        fontes.push(insumos.get(i));
        disponiveis.set('insumo:' + i, insumos.get(i));
      }
    }
    const dependencias = [];
    for (const dep of v.dependencias) {
      const base = pecas.get(dep);
      if (!base || e.bases[dep] !== base.revisao) {
        falha('REVISAO_BASE_DIVERGENTE', 'Fixe a revisão usada de ' + dep + ' e reavalie a peça derivada.');
      } else {
        dependencias.push({ id: dep, revisao: base.revisao, sha256: base.hash });
        for (const a of base.artefatos) disponiveis.set('peca:' + dep + ':' + a.papel, a);
      }
    }
    if (Object.keys(e.bases).some((dep) => !v.dependencias.includes(dep))) falha('BASE_NAO_PREVISTA', 'A execução cita uma dependência fora do escopo aprovado.');
    const arqs = [];
    const espe = v.artefatos.filter((a) => objeto(a) && texto(a.papel));
    if (Object.keys(e.arquivos).some((papel) => !espe.some((a) => a.papel === papel))) {
      falha('ARTEFATO_NAO_PREVISTO', 'Há arquivo em um papel não previsto no escopo.');
    }
    for (const a of espe) {
      try {
        const origem = caminhoEntregavel(e.arquivos[a.papel]);
        const arquivo = await arquivoLocal(root, origem);
        if (!await verificarFormato(arquivo, a.formato)) throw new Error('O recipiente não corresponde ao formato ' + a.formato + '.');
        const bytes = await resumoArquivo(arquivo);
        if (!bytes.bytes) throw new Error('Artefato vazio.');
        const chave = origem.normalize('NFC').toLowerCase();
        if (caminhos.has(chave) || hashes.has(bytes.sha256)) throw new Error('Arquivo ou conteúdo duplicado em papéis de entrega distintos.');
        caminhos.add(chave);
        hashes.add(bytes.sha256);
        const validacoes = [];
        for (const idVal of Array.isArray(a.validacoesExigidas) ? a.validacoesExigidas : []) {
          const val = e.validacoes?.[a.papel]?.[idVal];
          try {
            if (!objeto(val) || !['ferramenta', 'versao', 'cobertura'].every((k) => texto(val[k])) ||
                val.resultado !== 'atendido' || val.sha256Artefato !== bytes.sha256) {
              throw new Error('Informe resultado, cobertura e SHA-256 da versão verificada.');
            }
            validacoes.push({ id: idVal, ferramenta: val.ferramenta, versao: val.versao, cobertura: val.cobertura,
              resultado: val.resultado, sha256Artefato: val.sha256Artefato, prova: await provar(root, val.evidencia) });
          } catch (x) { falha('VALIDACAO_EXTERNA_AUSENTE', a.papel + ' / ' + idVal + ' — ' + x.message, a.papel); }
        }
        const artefato = { papel: a.papel, formato: a.formato, visibilidade: a.visibilidade, origem, ...bytes, validacoes };
        arqs.push(artefato);
        const ref = 'peca:' + id + ':' + a.papel;
        disponiveis.set(ref, artefato);
        reunidos.set(ref, artefato);
      } catch (x) { falha('ARTEFATO_INVALIDO', a.papel + ' — ' + x.message, a.papel); }
    }
    const perfil = c.aceite.pecas[id];
    for (const achado of analisarFatos(perfil, e.fatos)) falha(achado.codigo, achado.mensagem, achado.campo);
    const fontesFatos = {};
    for (const k of Object.keys(perfil.campos)) {
      const l = localizador(e.fontesFatos[k], disponiveis);
      if (l) fontesFatos[k] = l;
      else falha('FATO_SEM_EVIDENCIA', 'Vincule o fato a uma versão e localizador conferidos.', k);
    }
    const comprovacoes = {};
    for (const r of esc.reqs.values()) {
      if (r.aplicabilidade !== 'aplicavel' || !r.pecas.includes(id)) continue;
      const prova = e.comprovacoes[r.id];
      const refs = Array.isArray(prova?.evidencias) ? prova.evidencias.map((x) => localizador(x, disponiveis)) : [];
      if (prova?.resultado !== 'atendido' || !refs.length || refs.some((l) => !l)) {
        falha('REQUISITO_SEM_EVIDENCIA', 'Falta verificação com evidência válida para ' + r.id + '.', r.id);
      } else comprovacoes[r.id] = { resultado: 'atendido', evidencias: refs };
    }
    if (ok) {
      const dados = { id, trilha: v.trilha, revisao: e.revisao, artefatos: arqs, insumos: fontes, dependencias,
        fatos: e.fatos, fontesFatos, comprovacoes, verificacao: { catalogo: c.hash, recipiente: 'triagem-v1' } };
      pecas.set(id, { ...dados, hash: selo({ dados, escopo: esc.hash }) });
    }
  }
  const ids = new Set();
  for (const pnd of d.pendencias) {
    if (!objeto(pnd) || !idItem(pnd.id) || ids.has(pnd.id) || !texto(pnd.descricao) || !texto(pnd.responsavel) ||
        typeof pnd.bloqueante !== 'boolean' || !['aberta', 'resolvida'].includes(pnd.estado)) {
      erro('PENDENCIA_INVALIDA', null, 'Identifique, classifique e atribua cada pendência de forma inequívoca.');
      continue;
    }
    ids.add(pnd.id);
    const ref = localizador(pnd.evidencia, reunidos);
    if (pnd.estado === 'resolvida' && !ref) erro('ENCERRAMENTO_SEM_EVIDENCIA', pnd.id, 'Registre a versão e o localizador que fundamentam o encerramento.');
    if (pnd.estado === 'aberta' && pnd.bloqueante) erro('BLOQUEIO_ABERTO', pnd.id, pnd.descricao);
    pendencias.push({ id: pnd.id, descricao: pnd.descricao, responsavel: pnd.responsavel, bloqueante: pnd.bloqueante, estado: pnd.estado, evidencia: ref });
  }
  for (const v of m.pendencias) {
    const r = pendencias.find((pnd) => pnd.id === v.id);
    if (v.bloqueante && (!r || !r.bloqueante || r.estado !== 'resolvida' || !r.evidencia)) {
      erro('BLOQUEIO_DOCUMENTAL', v.id, 'A pendência bloqueante do trabalho precisa de decisão e evidência no plano de emissão.');
    }
  }
  return { pecas, insumos, pendencias };
}
