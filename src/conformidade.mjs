import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { arquivoLocal, lerJson, resumoArquivo } from './io.mjs';
import { verificarFormato } from './formatos.mjs';
import { dataIso, objeto, preenchido } from './manifesto.mjs';

// Conformidade técnica e legal do laudo pericial judicial. O verificador confere o registro de
// conformidade que o perito preenche ao redigir: cada exigência legal precisa estar tratada, com o
// local do laudo onde é atendida. O que depende de leitura técnica (linguagem, limites da designação)
// fica atestado por um revisor distinto do perito. Nada aqui substitui o juízo técnico do perito.

export const REGISTRO = 'pericia/laudo.json';
const asset = (relativo) => new URL('../' + relativo, import.meta.url);
const texto = (v) => typeof v === 'string' && v.trim().length > 0 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v);
const lista = (v) => Array.isArray(v) && v.length > 0;
const pessoa = (v) => v.normalize('NFKD').replace(/\p{M}/gu, '').replace(/\s+/gu, ' ').trim().toLowerCase();
const DIA = 86400000;
const dias = (de, ate) => Math.round((Date.parse(ate) - Date.parse(de)) / DIA);

// Dias úteis estritamente entre as duas datas, sem considerar feriados.
function diasUteisEntre(de, ate) {
  let n = 0;
  for (let t = Date.parse(de) + DIA; t < Date.parse(ate); t += DIA) {
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) n++;
  }
  return n;
}

// Resolução CNJ nº 65/2008, art. 1º, § 2º: NNNNNNN-DD.AAAA.J.TR.OOOO, dígito por módulo 97 base 10.
export function numeroCnjValido(v) {
  const m = typeof v === 'string' && v.match(/^(\d{7})-(\d{2})\.(\d{4})\.(\d)\.(\d{2})\.(\d{4})$/u);
  if (!m) return false;
  const [, n, dd, a, j, tr, o] = m;
  return 98n - (BigInt(n + a + j + tr + o + '00') % 97n) === BigInt(dd);
}

export async function carregarModelo(id = 'laudo-pericial-judicial') {
  if (!/^[a-z0-9-]+$/u.test(id)) throw new Error('Modelo de conformidade inválido.');
  const m = await lerJson(asset('catalogo/conformidade/' + id + '.json'), 'Modelo de conformidade');
  if (!objeto(m) || m.versao !== 1 || m.id !== id || !objeto(m.fontes) || !lista(m.requisitos)) {
    throw new Error('Modelo de conformidade inválido: ' + id);
  }
  const ids = new Set();
  for (const r of m.requisitos) {
    if (!objeto(r) || !preenchido(r.id) || ids.has(r.id) || !Object.hasOwn(m.fontes, r.fonte) ||
        !preenchido(r.dispositivo) || !texto(r.exigencia) || !preenchido(r.verificacao)) {
      throw new Error('Requisito inválido no modelo ' + id + ': ' + (r?.id ?? '?'));
    }
    ids.add(r.id);
  }
  return m;
}

// Identifica as normas do acervo pelo nome do arquivo: "NBR 6120 2019 ...", "NBR 14653-1 (2019) ...".
// O conteúdo é selado por SHA-256 para que o parecer de conformidade aponte o exemplar consultado.
const RE_ARQUIVO = /^(?:ABNT\s*)?(?:NBR\s*)?(\d{3,5})(?:-(\d{1,2}))?(?:\s*\(?((?:19|20)\d\d)\)?)?/iu;
export async function inventariarAcervo(dir) {
  const entradas = await readdir(dir, { withFileTypes: true });
  const normas = new Map();
  const achados = [];
  for (const e of entradas.filter((x) => x.isFile() && /\.pdf$/iu.test(x.name)).sort((a, b) => a.name.localeCompare(b.name))) {
    const m = e.name.match(RE_ARQUIVO);
    if (!m) {
      achados.push('Arquivo do acervo sem número de norma identificável: ' + e.name);
      continue;
    }
    const chave = 'NBR ' + m[1] + (m[2] ? '-' + m[2] : '');
    // Só é errata avulsa o arquivo "NBR 9050 2020 Errata 1 2021"; "INCLUI A ERRATA" é a própria norma.
    const errata = /\b(?:19|20)\d\d\s+errata\b/iu.test(e.name);
    const { sha256, bytes } = await resumoArquivo(path.join(dir, e.name));
    const n = normas.get(chave) ?? { chave, edicoes: new Set(), arquivos: [] };
    if (!errata) n.edicoes.add(m[3] ?? null);
    n.arquivos.push({ arquivo: e.name, sha256, bytes, edicao: m[3] ?? null, errata });
    normas.set(chave, n);
  }
  for (const n of normas.values()) {
    const shas = n.arquivos.map((a) => a.sha256);
    if (new Set(shas).size !== shas.length) achados.push(n.chave + ': há cópias idênticas no acervo.');
    if (n.edicoes.size > 1) achados.push(n.chave + ': o acervo tem mais de uma edição; a decisão deve indicar qual foi usada.');
    if (n.edicoes.has(null)) achados.push(n.chave + ': edição não identificada no nome do arquivo. Confirme a edição e renomeie o exemplar.');
  }
  return { dir, normas, achados };
}

const RE_REF = /^NBR (\d{3,5}(?:-\d{1,2})?):((?:19|20)\d\d)$/u;

// Cada verificação devolve achados: falta (dado não informado), violacao (informado e em desacordo) ou alerta.
const VERIFICACOES = {
  processo(r) {
    const a = [];
    const p = r.processo;
    if (!objeto(p)) return [falta('Informe o processo: número, juízo, nomeação e objeto designado.')];
    if (!numeroCnjValido(p.numero)) a.push(violacao('Número do processo fora do padrão CNJ ou com dígito verificador inválido: ' + String(p.numero)));
    if (!preenchido(p.juizo)) a.push(falta('Informe o juízo (vara e comarca).'));
    if (!objeto(p.nomeacao) || !dataIso(p.nomeacao.data) || !preenchido(p.nomeacao.folha)) {
      a.push(falta('Informe a data e a folha ou ID da decisão de nomeação.'));
    }
    if (!texto(p.objetoDesignado)) a.push(falta('Transcreva o objeto da perícia como designado pelo juízo.'));
    return a;
  },

  imparcialidade(r) {
    const i = r.imparcialidade;
    if (!objeto(i)) return [falta('Registre a conferência de impedimento e suspeição (arts. 144, 145 e 148, II).')];
    const a = [];
    if (i.impedimento !== 'nenhum' || i.suspeicao !== 'nenhuma') {
      a.push(violacao('Há impedimento ou suspeição declarados. O perito deve escusar-se (art. 467); o laudo não pode seguir.'));
    }
    if (!dataIso(i.verificadoEm) || !texto(i.fundamento)) a.push(falta('Informe quando e como a imparcialidade foi conferida (partes, advogados e vínculos examinados).'));
    if (dataIso(i.verificadoEm) && dataIso(r.prazo?.entrega) && i.verificadoEm > r.prazo.entrega) {
      a.push(violacao('A conferência de imparcialidade é posterior à entrega do laudo.'));
    }
    return a;
  },

  secao(r, campo) {
    const nomes = { objeto: 'exposição do objeto', analise: 'análise técnica', conclusao: 'conclusão' };
    return preenchido(r.secoes?.[campo]) ? [] : [falta('Indique a seção e a página do laudo com a ' + nomes[campo] + '.')];
  },

  metodo(r, _, ctx) {
    const m = r.metodo;
    if (!objeto(m)) return [falta('Descreva o método, onde está no laudo, as referências técnicas e por que é predominantemente aceito.')];
    const a = [];
    if (!preenchido(m.localizador)) a.push(falta('Indique a seção e a página onde o método é exposto.'));
    if (!texto(m.descricao)) a.push(falta('Descreva o método utilizado.'));
    if (!texto(m.aceitacao)) a.push(falta('Demonstre que o método é predominantemente aceito pelos especialistas (art. 473, III).'));
    if (!lista(m.fundamentos)) a.push(falta('Relacione as referências técnicas que sustentam o método.'));
    for (const f of Array.isArray(m.fundamentos) ? m.fundamentos : []) {
      if (!objeto(f) || !preenchido(f.referencia) || !preenchido(f.item)) {
        a.push(falta('Cada referência do método precisa de identificação e do item usado.'));
        continue;
      }
      if (!/^NBR\b/u.test(f.referencia)) continue;
      const ref = f.referencia.match(RE_REF);
      if (!ref) {
        a.push(violacao('Cite a norma como "NBR número:ano": ' + f.referencia));
        continue;
      }
      const d = ctx.decisoes.get('NBR ' + ref[1]);
      if (!d || d.decisao !== 'aplicavel' || d.edicao !== ref[2]) {
        a.push(violacao(f.referencia + ' sustenta o método, mas não está decidida como aplicável nesta edição.'));
      }
      if (ctx.acervo && !ctx.acervo.normas.get('NBR ' + ref[1])?.edicoes.has(ref[2])) {
        a.push(violacao(f.referencia + ' não está no acervo controlado nesta edição. Inclua o exemplar conferido.'));
      }
    }
    return a;
  },

  quesitos(r) {
    const q = r.quesitos;
    if (!lista(q)) return [falta('Relacione todos os quesitos dos autos com a resposta e o local no laudo.')];
    const a = [];
    const ids = new Map();
    const origens = new Set(['juizo', 'autor', 'reu', 'mp', 'terceiro', 'suplementar']);
    for (const x of q) {
      if (!objeto(x) || !preenchido(x.id) || ids.has(x.id) || !origens.has(x.origem) || !preenchido(x.fonte) || !texto(x.texto)) {
        a.push(falta('Quesito sem ID único, origem (juizo, autor, reu, mp, terceiro ou suplementar), folha ou texto: ' + String(x?.id ?? '?')));
        continue;
      }
      ids.set(x.id, x);
    }
    for (const x of ids.values()) {
      const s = x.resposta;
      const rot = 'Quesito ' + x.id + ': ';
      if (!objeto(s)) {
        a.push(violacao(rot + 'sem resposta (art. 473, IV).'));
        continue;
      }
      if (s.tipo === 'conclusiva') {
        if (!preenchido(s.localizador)) a.push(falta(rot + 'indique onde está a resposta no laudo.'));
      } else if (s.tipo === 'nao-determinavel') {
        if (!preenchido(s.localizador) || !texto(s.motivo) || !texto(s.necessario)) {
          a.push(violacao(rot + 'resposta não determinável exige local, motivo técnico e o que seria necessário para concluir.'));
        } else {
          a.push(alerta(rot + 'resposta não conclusiva. O juiz pode reduzir honorários de perícia inconclusiva (art. 465, § 5º).'));
        }
      } else if (s.tipo === 'prejudicado') {
        const base = ids.get(s.por);
        if (!base || base === x || base.resposta?.tipo !== 'conclusiva' || !preenchido(s.localizador)) {
          a.push(violacao(rot + 'resposta prejudicada precisa indicar o quesito respondido conclusivamente que a prejudica.'));
        }
      } else if (s.tipo === 'indeferido') {
        if (!preenchido(s.decisao)) a.push(violacao(rot + 'só o juiz indefere quesito (art. 470, I). Indique a folha da decisão ou responda.'));
      } else {
        a.push(violacao(rot + 'tipo de resposta inválido. Use conclusiva, nao-determinavel, prejudicado ou indeferido.'));
      }
    }
    // Cruza a contagem dos autos com o que foi respondido, para não omitir quesitos.
    const autos = r.quesitosNosAutos;
    if (!objeto(autos) || !Object.keys(autos).length) {
      a.push(falta('Informe, por origem, a folha e a quantidade de quesitos constantes dos autos (quesitosNosAutos).'));
    } else {
      const folhas = new Map();
      for (const [origem, v] of Object.entries(autos)) {
        if (!origens.has(origem) || !objeto(v) || !preenchido(v.fonte) || !Number.isSafeInteger(v.quantidade) || v.quantidade < 0) {
          a.push(falta('Contagem de quesitos inválida para a origem ' + origem + '.'));
          continue;
        }
        const n = [...ids.values()].filter((x) => x.origem === origem).length;
        if (n !== v.quantidade) a.push(violacao('Origem ' + origem + ': ' + v.quantidade + ' quesitos nos autos e ' + n + ' relacionados no laudo.'));
        const chave = v.fonte.replace(/\s+/gu, '').toLowerCase();
        if (folhas.has(chave)) a.push(violacao('As origens ' + folhas.get(chave) + ' e ' + origem + ' citam a mesma folha (' + v.fonte + '). Confira nos autos.'));
        folhas.set(chave, origem);
      }
      for (const x of ids.values()) {
        if (!Object.hasOwn(autos, x.origem)) a.push(falta('Quesito ' + x.id + ': a origem ' + x.origem + ' não consta de quesitosNosAutos.'));
      }
    }
    return a;
  },

  revisao(r, campo) {
    const v = r.revisao;
    if (!objeto(v)) return [falta('Registre a revisão técnica antes do protocolo.')];
    if (campo) {
      return v[campo] === true ? [] : [falta('O revisor precisa atestar este item após ler o laudo.')];
    }
    const a = [];
    if (!preenchido(v.revisor) || !dataIso(v.data) || !texto(v.nota)) a.push(falta('Informe revisor, data e nota da revisão.'));
    else if (preenchido(r.perito?.nome) && pessoa(v.revisor) === pessoa(r.perito.nome)) {
      a.push(violacao('O revisor precisa ser distinto do perito.'));
    }
    for (const k of ['linguagemSimplesECoerente', 'dentroDaDesignacao', 'semOpiniaoPessoal', 'conclusoesDecorremDaAnalise']) {
      if (v[k] !== true) a.push(falta('Atestado de revisão pendente: ' + k + '.'));
    }
    if (dataIso(v.data) && dataIso(r.prazo?.entrega) && v.data > r.prazo.entrega) a.push(violacao('A revisão é posterior à entrega do laudo.'));
    return a;
  },

  diligencias(r) {
    const d = r.diligencias;
    if (!Array.isArray(d) || !d.length) {
      return texto(r.semDiligencia) ? [alerta('Perícia sem diligência: ' + r.semDiligencia.trim())]
        : [falta('Relacione as diligências ou justifique em semDiligencia por que a perícia foi só documental.')];
    }
    const a = [];
    for (const [i, x] of d.entries()) {
      const rot = 'Diligência ' + (i + 1) + ': ';
      if (!objeto(x) || !dataIso(x.data) || !preenchido(x.local) || !preenchido(x.localizador)) {
        a.push(falta(rot + 'informe data, local e onde está descrita no laudo.'));
        continue;
      }
      const c = x.comunicacao;
      if (!objeto(c) || !dataIso(c.data) || !preenchido(c.comprovacao)) {
        a.push(falta(rot + 'informe a data da comunicação às partes e onde está comprovada nos autos.'));
        continue;
      }
      const n = dias(c.data, x.data);
      if (n < 5) a.push(violacao(rot + 'comunicada com ' + n + ' dia(s) de antecedência; o mínimo é 5 (art. 466, § 2º).'));
      else if (diasUteisEntre(c.data, x.data) < 5) {
        a.push(alerta(rot + 'menos de 5 dias úteis de antecedência. Confirme a contagem adotada pelo juízo (art. 219) e feriados locais.'));
      }
      if (dataIso(r.processo?.nomeacao?.data) && x.data < r.processo.nomeacao.data) a.push(violacao(rot + 'anterior à nomeação.'));
    }
    return a;
  },

  prazo(r) {
    const p = r.prazo;
    if (!objeto(p) || !dataIso(p.dataLimite) || !preenchido(p.fixacao) || !dataIso(p.entrega)) {
      return [falta('Informe a data-limite fixada pelo juiz, a folha da fixação e a data de entrega (protocolo).')];
    }
    const a = [];
    let limite = p.dataLimite;
    if (p.prorrogacao !== undefined && p.prorrogacao !== null) {
      if (Array.isArray(p.prorrogacao)) {
        a.push(violacao('O art. 476 admite uma única prorrogação.'));
      } else if (!objeto(p.prorrogacao) || !dataIso(p.prorrogacao.dataLimite) || !preenchido(p.prorrogacao.folha) ||
          p.prorrogacao.dataLimite <= p.dataLimite) {
        a.push(falta('Prorrogação precisa de nova data-limite posterior e da folha da decisão.'));
      } else {
        limite = p.prorrogacao.dataLimite;
        const original = dataIso(r.processo?.nomeacao?.data) ? dias(r.processo.nomeacao.data, p.dataLimite) : null;
        if (original !== null && dias(p.dataLimite, limite) > Math.ceil(original / 2)) {
          a.push(alerta('A prorrogação excede a metade do prazo contado da nomeação (art. 476). Confirme o termo inicial fixado pelo juízo.'));
        }
      }
    }
    if (p.entrega > limite) a.push(violacao('Entrega em ' + p.entrega + ', depois do prazo (' + limite + ').'));
    if (dataIso(r.processo?.nomeacao?.data) && p.entrega < r.processo.nomeacao.data) a.push(violacao('Entrega anterior à nomeação.'));
    if (p.audiencia !== undefined && p.audiencia !== null) {
      if (!dataIso(p.audiencia)) a.push(falta('Data da audiência inválida.'));
      else {
        const n = dias(p.entrega, p.audiencia);
        if (n < 20) a.push(violacao('Protocolo ' + n + ' dia(s) antes da audiência; o mínimo é 20 (art. 477).'));
        else if (diasUteisEntre(p.entrega, p.audiencia) < 20) {
          a.push(alerta('Menos de 20 dias úteis antes da audiência. Confirme a contagem adotada pelo juízo (art. 219).'));
        }
      }
    }
    return a;
  },

  anexos(r) {
    const x = r.anexos;
    if (x === undefined || (Array.isArray(x) && !x.length)) return [];
    if (!Array.isArray(x)) return [falta('anexos deve ser uma lista.')];
    const a = [];
    const ids = new Set();
    for (const v of x) {
      if (!objeto(v) || !preenchido(v.id) || ids.has(v.id) || !preenchido(v.descricao) || !preenchido(v.citadoEm)) {
        a.push(falta('Anexo sem ID único, descrição ou local onde é citado no texto: ' + String(v?.id ?? '?')));
      } else ids.add(v.id);
    }
    return a;
  },

  async assinatura(r, _, ctx) {
    const p = r.perito;
    const a = [];
    if (!objeto(p) || !preenchido(p.nome) || !preenchido(p.titulo) || !['CREA', 'CAU'].includes(p.conselho) ||
        !preenchido(p.registro) || !/^[A-Z]{2}$/u.test(p.uf ?? '')) {
      a.push(falta('Informe nome, título profissional, conselho (CREA ou CAU), número de registro e UF do perito.'));
    }
    if (!objeto(r.laudo) || !preenchido(r.laudo.arquivo)) {
      a.push(falta('Indique o arquivo PDF do laudo assinado (laudo.arquivo), para vincular este registro à versão examinada.'));
      return a;
    }
    try {
      const f = await arquivoLocal(ctx.root, r.laudo.arquivo);
      if (!await verificarFormato(f, 'pdf')) throw new Error('não é um PDF íntegro');
      ctx.laudo = { arquivo: r.laudo.arquivo, ...await resumoArquivo(f) };
    } catch (e) {
      a.push(violacao('Arquivo do laudo indisponível ou inválido: ' + e.message));
    }
    return a;
  },

  responsabilidade(r) {
    const p = r.perito;
    const t = p?.responsabilidade;
    if (!objeto(t) || !preenchido(t.numero) || !['ART', 'RRT'].includes(t.tipo)) {
      return [falta('Informe o tipo (ART ou RRT) e o número da responsabilidade técnica do serviço pericial.')];
    }
    if (p.conselho === 'CREA' && t.tipo !== 'ART') return [violacao('Profissional do CREA registra ART (Lei nº 6.496/1977).')];
    if (p.conselho === 'CAU' && t.tipo !== 'RRT') return [violacao('Arquiteto e urbanista registra RRT no CAU (Lei nº 12.378/2010, art. 45).')];
    return [];
  },

  normas(r, _, ctx) {
    const a = [];
    for (const m of ctx.erros) a.push(falta(m));
    if (!ctx.acervo) {
      a.push(falta('Informe o acervo de normas (--acervo) para conferir a aplicabilidade de cada norma.'));
      return a;
    }
    for (const m of ctx.acervo.achados) a.push(alerta(m));
    for (const n of ctx.acervo.normas.values()) {
      const d = ctx.decisoes.get(n.chave);
      if (!d) {
        a.push(falta(n.chave + ': sem decisão de aplicabilidade.'));
        continue;
      }
      if (d.decisao === 'aplicavel') {
        if (!n.edicoes.has(d.edicao)) {
          a.push(violacao(d.referencia + ' decidida como aplicável, mas o acervo tem ' +
            [...n.edicoes].map((v) => v ?? 'edição não identificada').join(', ') + '.'));
        }
      }
    }
    for (const d of ctx.decisoes.values()) {
      if (d.decisao === 'aplicavel' && !ctx.acervo.normas.has(d.chave)) {
        a.push(violacao(d.referencia + ' decidida como aplicável, mas fora do acervo controlado.'));
      }
    }
    return a;
  },
};

const falta = (mensagem) => ({ nivel: 'falta', mensagem });
const violacao = (mensagem) => ({ nivel: 'violacao', mensagem });
const alerta = (mensagem) => ({ nivel: 'alerta', mensagem });

function decisoesNormas(r) {
  const decisoes = new Map();
  const erros = [];
  if (r.normas === undefined) return { decisoes, erros: ['Registre a decisão de aplicabilidade das normas (normas).'] };
  if (!Array.isArray(r.normas)) return { decisoes, erros: ['normas deve ser uma lista de decisões.'] };
  for (const d of r.normas) {
    const ref = objeto(d) && typeof d.referencia === 'string' ? d.referencia.match(RE_REF) : null;
    if (!ref || !['aplicavel', 'nao-aplicavel'].includes(d.decisao) || !texto(d.justificativa) ||
        (d.decisao === 'aplicavel' && !lista(d.itens))) {
      erros.push('Decisão de norma inválida: ' + String(d?.referencia ?? '?') +
        '. Use "NBR número:ano", decisão, justificativa e, se aplicável, os itens usados.');
      continue;
    }
    const chave = 'NBR ' + ref[1];
    if (decisoes.has(chave)) {
      erros.push(chave + ': mais de uma decisão.');
      continue;
    }
    decisoes.set(chave, { chave, referencia: d.referencia, edicao: ref[2], decisao: d.decisao });
  }
  return { decisoes, erros };
}

export async function verificarLaudo(root, { acervo } = {}) {
  const modelo = await carregarModelo();
  const registro = await lerJson(await arquivoLocal(root, REGISTRO), 'Registro de conformidade do laudo');
  if (!objeto(registro) || registro.versao !== 1 || registro.modelo !== modelo.id) {
    throw new Error('Registro de conformidade inválido. Gere-o com "engenharia-kit laudo modelo".');
  }
  if (registro.papel !== 'perito-do-juizo') {
    throw new Error('Este modelo cobre só o laudo do perito do juízo. Parecer de assistente técnico ainda não tem modelo.');
  }
  const ctx = { root, ...decisoesNormas(registro), acervo: acervo ? await inventariarAcervo(acervo) : null, laudo: null };
  const requisitos = [];
  for (const req of modelo.requisitos) {
    const [tipo, campo] = req.verificacao.split(':');
    const achados = await VERIFICACOES[tipo](registro, campo, ctx);
    const situacao = achados.some((x) => x.nivel === 'violacao') ? 'nao-atende'
      : achados.some((x) => x.nivel === 'falta') ? 'pendente' : 'atende';
    requisitos.push({ id: req.id, fonte: req.fonte, dispositivo: req.dispositivo, exigencia: req.exigencia, situacao, achados });
  }
  // Seção de conclusão: exigida pela coerência do art. 473, § 1º, junto ao item de revisão.
  const conclusao = VERIFICACOES.secao(registro, 'conclusao');
  if (conclusao.length) {
    const r = requisitos.find((x) => x.id === 'LPJ-07');
    r.achados.push(...conclusao);
    if (r.situacao === 'atende') r.situacao = 'pendente';
  }
  const conta = (s) => requisitos.filter((x) => x.situacao === s).length;
  return {
    modelo: modelo.id,
    titulo: modelo.titulo,
    processo: registro.processo?.numero ?? null,
    laudo: ctx.laudo,
    acervo: ctx.acervo ? { normas: ctx.acervo.normas.size,
      arquivos: [...ctx.acervo.normas.values()].flatMap((n) => n.arquivos.map(({ arquivo, sha256 }) => ({ arquivo, sha256 }))) } : null,
    conforme: requisitos.every((x) => x.situacao === 'atende'),
    resumo: { atende: conta('atende'), pendente: conta('pendente'), naoAtende: conta('nao-atende'), total: requisitos.length },
    requisitos,
    fontes: modelo.fontes,
    alcance: modelo.alcance,
  };
}

export function parecerMarkdown(v) {
  const nome = { atende: 'Atende', pendente: 'Pendente', 'nao-atende': 'Não atende' };
  const linhas = [
    '# Parecer de conformidade · ' + v.titulo,
    '',
    '- Processo: ' + (v.processo ?? 'não informado'),
    '- Laudo examinado: ' + (v.laudo ? v.laudo.arquivo + ' · SHA-256 ' + v.laudo.sha256 : 'não identificado'),
    '- Acervo de normas: ' + (v.acervo ? v.acervo.normas + ' normas' : 'não informado'),
    '- Resultado: ' + (v.conforme ? 'conforme ao modelo' : 'não conforme ao modelo') +
      ' (' + v.resumo.atende + ' atende, ' + v.resumo.pendente + ' pendente, ' + v.resumo.naoAtende + ' não atende, de ' + v.resumo.total + ')',
    '',
    '> ' + v.alcance,
    '> Este parecer confere o tratamento de cada exigência no registro do perito. Não refaz a análise técnica nem substitui a leitura do laudo.',
    '',
    '| Requisito | Fonte | Situação | Achados |',
    '|---|---|---|---|',
    ...v.requisitos.map((r) => '| ' + r.id + ' · ' + r.exigencia.replace(/\|/gu, '/') + ' | ' + v.fontes[r.fonte].titulo.split(' — ')[0] +
      ', ' + r.dispositivo + ' | ' + nome[r.situacao] + ' | ' +
      (r.achados.map((x) => '[' + x.nivel + '] ' + x.mensagem.replace(/\|/gu, '/')).join('<br>') || '—') + ' |'),
    '',
    '## Fontes',
    '',
    ...Object.values(v.fontes).map((f) => '- ' + f.titulo + ' · ' + f.localizador + ' · conferida em ' + f.conferidoEm + '. ' + f.situacao),
    '',
  ];
  return linhas.join('\n');
}
