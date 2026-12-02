// Auditoria documental da v0.1.0. Usa exclusivamente pastas temporárias e dados fictícios.
// Uso: node ensaios.mjs /caminho/do/engenharia-kit > resultados.json
import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { watch } from 'node:fs';
import { access, cp, mkdir, mkdtemp, open, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const repo = path.resolve(process.argv[2] ?? '../engenharia-kit');
const cli = path.join(repo, 'bin', 'engenharia-kit.mjs');
const src = (root) => path.join(root, 'engenharia.json');
const tmp = await mkdtemp(path.join(tmpdir(), 'auditoria-kit-'));
const casos = [];
const DATE = '2026-12-01';
const SHA = (data) => createHash('sha256').update(data).digest('hex');
const exists = async (file) => access(file).then(() => true, () => false);
const lerJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
const gravarJson = (file, payload) => writeFile(file, JSON.stringify(payload, null, 2) + '\n');
const cmd = (root, ...a) => {
  const r = spawnSync(process.execPath, [cli, ...a], { cwd: root, encoding: 'utf8', timeout: 30_000 });
  if (r.error) throw r.error;
  return r;
};
function sucesso(r) {
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r;
}
const arranque = async (id, trilhas) => {
  sucesso(cmd(tmp, 'init', id, '--trilhas', trilhas, '--fase', 'piloto', '--finalidade', 'Auditoria sintética'));
  return path.join(tmp, id);
};
const baseClone = async (root, nome) => {
  const dir = path.join(tmp, nome);
  await cp(root, dir, { recursive: true });
  return dir;
};
const regArgs = (id, opts = {}) => [
  'registrar-insumo', id, '--origem', 'Fonte fictícia de QA', '--rev', opts.rev ?? 'R00',
  '--referencia', opts.ref ?? ('fixture:' + id),
];
const reviewArgs = (id, opts = {}) => [
  'registrar-revisao', id, '--arquivo', opts.file ?? ('entregaveis/' + id + '.md'),
  '--rev', opts.rev ?? 'R00', '--responsavel', 'Autor fictício',
  '--revisor', opts.revisor ?? 'Revisor fictício', '--data', opts.data ?? DATE,
];
const reg = (root, id, opts) => sucesso(cmd(root, ...regArgs(id, opts)));
const review = (root, id, opts) => sucesso(cmd(root, ...reviewArgs(id, opts)));
const checar = (root) => {
  const r = cmd(root, 'check', '--json');
  return { rc: r.status, ...JSON.parse(r.stdout) };
};
const fonte = (root, id) => path.join(root, 'entregaveis', id + '.md');
const dirPacote = (root, rev) => path.join(root, 'pacotes', rev);
const pacoteJson = (root, rev) => lerJson(path.join(dirPacote(root, rev), 'manifesto.json'));
const fixtureText = (id, text) => '# SIMULAÇÃO DE AUDITORIA · ' + id + '\n\n' + text + '\n';
async function preparar(root, texto = () => 'Conteúdo de teste. Não é documento de engenharia.') {
  const m = await lerJson(src(root));
  for (const item of m.insumos) reg(root, item.id);
  for (const item of m.entregaveis) {
    await writeFile(fonte(root, item.id), fixtureText(item.id, texto(item.id)));
    review(root, item.id);
  }
  return m;
}
const falha = (id, grupo, caso, esperado, observado, aceitou, dados = {}) => {
  assert.equal(typeof aceitou, 'boolean');
  casos.push({ id, grupo, caso, esperado, observado, resultado: aceitou ? 'lacuna' : 'controlado', ...dados });
};
const controle = (id, caso, esperado, observado, passou) => {
  casos.push({ id, grupo: 'Controle documental prometido pela v0.1', caso, esperado, observado, resultado: passou ? 'controlado' : 'regressao' });
};

// São sintomas escolhidos para exercer a esteira, não comandos técnicos nem respostas de engenharia.
const cenarios = {
  'EST-MEM': [
    'O documento não contém evidência da base de ações, do modelo nem dos critérios adotados.',
    'As premissas citam geometria A; os resultados apresentados foram obtidos para a geometria B, sem análise de impacto.',
  ],
  'EST-PRANCHAS': [
    'Não há índice de pranchas, vinculação com a memória nem confirmação de formatos contratados.',
    'A prancha declara apoio A; a memória identificada pela equipe descreve apoio B no mesmo ponto.',
  ],
  'INS-MEM': [
    'Não há definição do subsistema, do ponto de entrega nem fonte para a demanda.',
    'O quadro de cargas e o cadastro da mesma alimentação apresentam tensões diferentes sem justificativa.',
  ],
  'INS-PRANCHAS': [
    'Não há identificação de circuitos ou trechos, diagrama, nem vínculo entre as peças.',
    'O equipamento E-01 é referenciado em um circuito na planta e em outro no diagrama.',
  ],
  'INF-MEM': [
    'Não existem base topográfica, cenário de verificação nem confirmação do ponto de conexão.',
    'O estudo se refere ao ponto A, mas o memorial declara a conclusão para o ponto B sem verificação.',
  ],
  'INF-PRANCHAS': [
    'A prancha não indica datum, coordenadas e revisão da base, nem o perfil previsto no escopo.',
    'Planta e perfil apresentam cotas distintas no mesmo nó, sem justificativa ou referência comum.',
  ],
  'REV-REL': [
    'Não há lista de peças cobertas, critérios de exame nem localizador para os achados.',
    'O relatório registra fechamento em revisão que não pertence à base examinada na rodada.',
  ],
  'BIM-MATRIZ': [
    'Não há inventário de modelos, regra de comparação, posição nem evidência para a interferência.',
    'A interferência figura como encerrada, mas a única evidência é anterior à revisão que deveria corrigi-la.',
  ],
  'BIM-REL': [
    'O relatório não identifica pares de disciplinas e modelos examinados ou excluídos.',
    'A cobertura declarada inclui disciplina cujo modelo consta como indisponível nessa rodada.',
  ],
  'ORC-QTD': [
    'Faltam unidade, fórmula de medição, localizador de origem e versão de projeto.',
    'O mesmo item aparece em metro e metro quadrado em suas bases, sem conversão ou critério.',
  ],
  'ORC-PLAN': [
    'Não há vínculo de item com quantitativo, fonte de preço, competência ou localidade.',
    'O cabeçalho declara uma data-base e a fonte de um custo usa outra sem critério de atualização.',
  ],
  'VST-REL': [
    'Não há registro de acesso, data, localização dos achados nem suporte para as hipóteses.',
    'O relatório conclui que não há ocorrência numa área que registra como inacessível.',
  ],
  'PER-PARECER': [
    'Não estão demonstrados o encargo, os quesitos, os vínculos de evidência e as limitações do exame.',
    'A mesma peça declara ser laudo do perito nomeado e parecer da parte, sem distinguir papéis.',
  ],
  'AVA-LAUDO': [
    'Não estão definidos data-base, identificação do imóvel, rastreio da amostra e método.',
    'A base de evidências contém um registro duplicado tratado como comparáveis independentes.',
  ],
  'SST-DOC': [
    'Não estão definidos tipo de documento, estabelecimento, atividade e evidência dos controles.',
    'Medida indicada apenas como proposta no plano consta como implantada no inventário, sem evidência.',
  ],
  'PUB-NOTA': [
    'Não estão identificados o regime aplicável, a versão de edital ou contrato, a questão e os documentos de suporte.',
    'A cronologia usa a data de protocolo como se fosse a data do evento técnico do qual depende a conclusão.',
  ],
};

try {
  const kit = (await lerJson(path.join(repo, 'package.json'))).version;
  const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' });
  const catalogo = JSON.parse(sucesso(cmd(tmp, 'trilhas', '--json')).stdout);
  const todas = catalogo.map((t) => t.id).join(',');
  const ids = catalogo.flatMap((t) => t.entregaveis.map((e) => e.id));
  assert.deepEqual(new Set(ids), new Set(Object.keys(cenarios)), 'Atualize os ensaios quando o catálogo mudar');
  const base = await arranque('base-inspecao', 'inspecao');
  const aberto = checar(base);
  const tentar = cmd(base, 'pacote', 'R00').status;
  controle('C01', 'Trabalho recém-iniciado', 'Insumos e relatório pendentes não geram pacote',
    'check=' + aberto.rc + ', pacote=' + tentar, aberto.rc === 1 && tentar === 1 && !await exists(dirPacote(base, 'R00')));
  await preparar(base);
  const est = await arranque('base-estruturas', 'estruturas');
  await preparar(est);

  {
    const root = await baseClone(base, 'controles');
    const r = cmd(root, 'pacote', 'R00');
    const m = await pacoteJson(root, 'R00');
    const [item] = m.arquivos;
    const bytes = await readFile(path.join(dirPacote(root, 'R00'), item.arquivo));
    controle('C02', 'Cópia de peça sintética com revisão registrada', 'Pacote local contém os mesmos bytes e confere SHA-256',
      'pacote=' + r.status + ', hash confere=' + (item.sha256 === SHA(bytes)), r.status === 0 && item.sha256 === SHA(bytes));
    const repetir = cmd(root, 'pacote', 'R00');
    const preservado = await pacoteJson(root, 'R00');
    controle('C06', 'Código de pacote já utilizado', 'Não sobrescrever a primeira montagem',
      'nova execução=' + repetir.status + ', manifesto preservado=' + (JSON.stringify(preservado) === JSON.stringify(m)),
      repetir.status === 1 && JSON.stringify(preservado) === JSON.stringify(m));
  }
  {
    const root = await baseClone(base, 'controle-bytes');
    await writeFile(fonte(root, 'VST-REL'), 'Mudança sintética após revisão.\n');
    const r = checar(root);
    controle('C03', 'Alteração posterior nos bytes da peça', 'Bloquear a conferência anterior',
      'check=' + r.rc, r.rc === 1 && r.resumo.entregaveisConferidos === 0);
  }
  {
    const root = await baseClone(base, 'controle-referencia');
    reg(root, 'VST-OBJETO', { rev: 'R01' });
    const r = checar(root);
    controle('C04', 'Alteração posterior na revisão declarada do insumo', 'Bloquear a peça dependente',
      'check=' + r.rc, r.rc === 1 && r.resumo.entregaveisConferidos === 0);
  }
  {
    const root = await baseClone(base, 'controle-pendencia');
    const m = await lerJson(src(root));
    m.pendencias.push({
      id: 'QA-01', descricao: 'Evidência faltante', responsavel: 'Equipe fictícia', estado: 'aberta',
      bloqueante: true, evidencia: '',
    });
    await gravarJson(src(root), m);
    const r = checar(root);
    controle('C05', 'Pendência registrada como bloqueante e aberta', 'Bloquear o pacote',
      'check=' + r.rc, r.rc === 1 && r.achados.some((x) => x.id === 'QA-01'));
  }
  if (process.platform !== 'win32') {
    const root = await baseClone(base, 'controle-link');
    const fora = path.join(tmp, 'arquivo-ficticio.md');
    await writeFile(fora, 'Conteúdo local fictício.\n');
    await symlink(fora, path.join(root, 'entregaveis', 'link.md'));
    const r = cmd(root, ...reviewArgs('VST-REL', { file: 'entregaveis/link.md' }));
    controle('C07', 'Peça indicada por link simbólico local', 'Não aceitar link para registro', 'registro=' + r.status, r.status === 1);
  }

  for (const [i, variante] of ['ausencia', 'contradicao'].entries()) {
    const root = await arranque('portfolio-' + variante, todas);
    await preparar(root, (id) => cenarios[id][i]);
    const r = checar(root);
    const p = cmd(root, 'pacote', 'R00');
    const arquivos = p.status === 0 ? (await pacoteJson(root, 'R00')).arquivos.map((v) => v.id) : [];
    for (const id of ids) {
      falha('T-' + id + '-' + (i + 1), 'Caso técnico sintético por peça', cenarios[id][i],
        'Não liberar para emissão. Exigir evidência estruturada ou avaliação técnica registrada para o cenário.',
        'check=' + r.rc + ', pacote local=' + p.status + ', peça incluída=' + arquivos.includes(id),
        r.pronto && arquivos.includes(id), { trilha: catalogo.find((v) => v.entregaveis.some((e) => e.id === id)).id, peca: id });
    }
  }

  const g = 'Controles transversais exigidos para produção';
  {
    const root = await baseClone(base, 'trilha-sem-pecas');
    const m = await lerJson(src(root));
    m.trilhas.push('estruturas');
    await gravarJson(src(root), m);
    const r = checar(root);
    const p = cmd(root, 'pacote', 'R00');
    const nomes = p.status === 0 ? (await pacoteJson(root, 'R00')).arquivos.map((v) => v.id) : [];
    falha('G01', g, 'Nova trilha no manifesto sem suas peças', 'Detectar divergência em relação ao escopo contratado',
      'check=' + r.rc + ', pacote=' + p.status + ', itens=' + nomes.join(','), r.pronto && p.status === 0 && nomes.length === 1);
  }
  {
    const root = await baseClone(est, 'dispensa-sem-aceite');
    sucesso(cmd(root, 'dispensar', 'EST-PRANCHAS', '--motivo', 'Retirada proposta e ainda não autorizada'));
    const r = checar(root);
    falha('G02', g, 'Dispensa proposta de peça tomada como obrigatória no contrato fictício',
      'Exigir mudança de escopo autorizada antes de liberar', 'check=' + r.rc + ', dispensadas=' + r.resumo.entregaveisDispensados, r.pronto);
  }
  {
    const root = await baseClone(base, 'conferencia-futura');
    const a = cmd(root, ...reviewArgs('VST-REL', { data: '2099-01-01' }));
    const r = checar(root);
    falha('G03', g, 'Conferência com data futura declarada como realizada', 'Rejeitar evento ainda não ocorrido',
      'registro=' + a.status + ', check=' + r.rc, a.status === 0 && r.pronto);
  }
  {
    const root = await baseClone(base, 'revisao-mesma-pessoa');
    const a = cmd(root, ...reviewArgs('VST-REL', { revisor: 'Autor fictício' }));
    const r = checar(root);
    falha('G04', g, 'Mesmo autor e revisor em contrato de ensaio que exige revisão independente',
      'Aplicar segregação prevista no perfil, com identidade verificável',
      'registro=' + a.status + ', check=' + r.rc + ', perfil de independência não representável', a.status === 0 && r.pronto);
  }
  {
    const root = await baseClone(base, 'insumo-bytes');
    await mkdir(path.join(root, 'insumos', 'arquivos'));
    const rel = 'insumos/arquivos/base-de-ensaio.md';
    await writeFile(path.join(root, rel), 'Base de ensaio A\n');
    reg(root, 'VST-OBJETO', { ref: rel });
    review(root, 'VST-REL');
    await writeFile(path.join(root, rel), 'Base de ensaio B\n');
    const r = checar(root);
    falha('G05', g, 'Conteúdo do insumo local mudou sem mudar a etiqueta de revisão',
      'Detectar mudança dos bytes ou exigir versão externa imutável',
      'check=' + r.rc + ', conferidos=' + r.resumo.entregaveisConferidos, r.pronto);
  }
  {
    const root = await baseClone(base, 'identidade-trabalho');
    const m = await lerJson(src(root));
    Object.assign(m.trabalho, { id: 'outro-objeto', nome: 'Outro objeto fictício' });
    await gravarJson(src(root), m);
    const r = checar(root);
    falha('G06', g, 'Identidade do trabalho foi substituída após a conferência',
      'Identidade imutável ou reconferência dos vínculos', 'check=' + r.rc + ', trabalho=' + r.trabalho.id, r.pronto);
  }
  {
    const root = await baseClone(est, 'arquivo-reutilizado');
    review(root, 'EST-PRANCHAS', { file: 'entregaveis/EST-MEM.md' });
    const p = cmd(root, 'pacote', 'R00');
    const a = p.status === 0 ? (await pacoteJson(root, 'R00')).arquivos : [];
    const iguais = a.length === 2 && a[0].sha256 === a[1].sha256;
    falha('G07', g, 'Memória e prancha apontam para o mesmo arquivo sem declaração de conjunto',
      'Validar tipo e cardinalidade ou exigir declaração explícita de artefato compartilhado',
      'pacote=' + p.status + ', dois IDs com o mesmo hash=' + iguais, p.status === 0 && iguais);
  }
  {
    const root = await baseClone(base, 'pendencia-evidencia-textual');
    const m = await lerJson(src(root));
    m.pendencias.push({
      id: 'QA-01', descricao: 'Verificação exigida', responsavel: 'Equipe fictícia', estado: 'resolvida',
      bloqueante: true, evidencia: 'A confirmar',
    });
    await gravarJson(src(root), m);
    const r = checar(root);
    falha('G08', g, 'Pendência bloqueante encerrada sem evidência verificável',
      'Exigir o ID e a versão da evidência e o aceite do encerramento', 'check=' + r.rc + ', achados=' + r.achados.length, r.pronto);
  }
  {
    const root = await baseClone(base, 'metadados-saida');
    const m = await lerJson(src(root));
    m.insumos.push({
      id: 'QA-INTERNO', titulo: 'Controle sintético reservado', estado: 'registrado', origem: 'Fonte sintética',
      revisao: '1', referencia: 'fixture:APENAS-INTERNO', motivo: '',
    });
    await gravarJson(src(root), m);
    const r = cmd(root, 'pacote', 'R00');
    const a = r.status === 0 ? await pacoteJson(root, 'R00') : null;
    const levou = Boolean(a?.insumos.some((x) => x.id === 'QA-INTERNO') && !a?.arquivos.some((x) => x.insumos.includes('QA-INTERNO')));
    falha('G09', g, 'Pacote preparado para eventual compartilhamento inclui referência que nenhuma peça usou',
      'Saída externa deve selecionar apenas os metadados autorizados',
      'pacote=' + r.status + ', incluiu referência interna não usada=' + levou, levou);
  }
  {
    // Alta concorrência reproduz a condição de corrida sem modificar a CLI.
    const rodadas = [];
    for (let i = 1; i <= 3; i++) {
      const root = await arranque('concorrencia-' + i, todas);
      const m = await lerJson(src(root));
      const retornos = await Promise.all(m.insumos.map((v) => new Promise((resolve) => {
        execFile(process.execPath, [cli, ...regArgs(v.id)], { cwd: root, timeout: 30_000 }, (error) => resolve(!error));
      })));
      const depois = await lerJson(src(root));
      const quantidade = depois.insumos.filter((x) => x.estado === 'registrado').length;
      rodadas.push({ iniciadas: m.insumos.length, confirmadas: retornos.filter(Boolean).length, persistidas: quantidade });
      if (rodadas.at(-1).confirmadas > quantidade) break;
    }
    const perdeu = rodadas.some((r) => r.confirmadas > r.persistidas);
    falha('G10', g, 'Registros independentes disparados em paralelo', 'Toda operação confirmada deve persistir ou devolver conflito explícito',
      rodadas.map((r) => r.confirmadas + ' confirmadas / ' + r.persistidas + ' persistidas').join(' | '), perdeu, { rodadas });
    if (!perdeu) casos.at(-1).resultado = 'nao-reproduzido';
  }
  if (process.platform === 'linux') {
    const root = await baseClone(base, 'interrupcao-pacote');
    const f = await open(fonte(root, 'VST-REL'), 'w');
    try { await f.truncate(64 * 1024 * 1024); } finally { await f.close(); }
    review(root, 'VST-REL', { rev: 'R01' });
    const pasta = path.join(root, 'pacotes');
    await mkdir(pasta);
    const filho = spawn(process.execPath, [cli, 'pacote', 'R00'], { cwd: root, stdio: 'ignore' });
    let enviou = false;
    const watcher = watch(pasta, (_evento, nome) => {
      if (nome === 'R00' && !enviou) enviou = filho.kill('SIGKILL');
    });
    let estado;
    try {
      estado = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => filho.kill('SIGKILL'), 30_000);
        filho.once('error', (err) => { clearTimeout(timer); reject(err); });
        filho.once('exit', (status, sinal) => { clearTimeout(timer); resolve({ status, sinal }); });
      });
    } finally {
      watcher.close();
    }
    const parcial = await exists(dirPacote(root, 'R00')) && !await exists(path.join(dirPacote(root, 'R00'), 'manifesto.json'));
    const r = cmd(root, 'pacote', 'R00');
    falha('G11', g, 'Processo interrompido quando surgiu a pasta do pacote',
      'Nenhuma pasta final incompleta visível. Nova tentativa segura com mesmo ID.',
      'interrupção=' + estado.sinal + ', pasta sem manifesto=' + parcial + ', tentativa=' + r.status,
      estado.sinal === 'SIGKILL' && parcial && r.status === 1, { parcial, estado });
    if (estado.sinal !== 'SIGKILL' || !parcial) casos.at(-1).resultado = 'nao-reproduzido';
  }
  {
    const root = await baseClone(base, 'pacote-alterado');
    sucesso(cmd(root, 'pacote', 'R00'));
    const a = await pacoteJson(root, 'R00');
    const [item] = a.arquivos;
    const file = path.join(dirPacote(root, 'R00'), item.arquivo);
    await writeFile(file, 'Cópia de teste alterada depois de montada.\n');
    const diferente = item.sha256 !== SHA(await readFile(file));
    const r = checar(root);
    const ver = cmd(root, 'verificar-pacote', 'R00');
    const semVerificador = ver.status !== 0 && /Comando desconhecido/u.test(ver.stderr);
    falha('G12', g, 'Arquivo copiado foi alterado após montagem',
      'Validador verifica o pacote em destino a partir de um selo independente',
      'hash diverge=' + diferente + ', check do trabalho=' + r.rc + ', verificador inexistente=' + semVerificador,
      diferente && r.pronto && semVerificador);
  }
  {
    const root = await baseClone(base, 'revisao-reutilizada');
    sucesso(cmd(root, 'pacote', 'L01'));
    const a = await pacoteJson(root, 'L01');
    await writeFile(fonte(root, 'VST-REL'), 'Outro conteúdo do mesmo ID de peça.\n');
    review(root, 'VST-REL');
    sucesso(cmd(root, 'pacote', 'L02'));
    const b = await pacoteJson(root, 'L02');
    const reutilizada = a.arquivos[0].revisao === b.arquivos[0].revisao && a.arquivos[0].sha256 !== b.arquivos[0].sha256;
    falha('G13', g, 'Dois pacotes usam a mesma revisão da peça para bytes diferentes',
      'Versão liberada não pode ser redefinida sem novo identificador e trilha de substituição',
      'mesma revisão com hashes distintos=' + reutilizada, reutilizada);
  }
  {
    const root = await baseClone(base, 'git-privacidade');
    const initGit = spawnSync('git', ['init', '-q'], { cwd: root, encoding: 'utf8' });
    if (!initGit.error && initGit.status === 0) {
      const ignore = (file) => spawnSync('git', ['check-ignore', '-q', '--', file], { cwd: root }).status === 0;
      const artefato = ignore('entregaveis/VST-REL.md');
      const manifesto = ignore('engenharia.json');
      const campo = ignore('insumos/arquivos/registro.md');
      falha('G14', g, 'Pasta inicial permite versionar peça e manifesto junto com os roteiros',
        'Classificar dados do trabalho e evitar inclusão acidental de casos com sigilo',
        'ignorado: peça=' + artefato + ', manifesto=' + manifesto + ', cópia de insumo=' + campo, !artefato && !manifesto && campo);
    }
  }
  {
    const r = cmd(base, 'check', '--dir', path.join(tmp, 'nao-existe'), '--json');
    const vazio = !r.stdout.length;
    falha('G15', g, 'Automação aponta para diretório inexistente', 'Contrato JSON estável para erro operacional esperado',
      'check=' + r.status + ', stdout vazio=' + vazio, r.status === 1 && vazio);
  }

  const dependencias = [
    ['estruturas', 'EST-MEM', 'EST-PRANCHAS'],
    ['instalacoes', 'INS-MEM', 'INS-PRANCHAS'],
    ['infraestrutura', 'INF-MEM', 'INF-PRANCHAS'],
    ['compatibilizacao', 'BIM-MATRIZ', 'BIM-REL'],
    ['orcamento', 'ORC-QTD', 'ORC-PLAN'],
    ['estruturas,compatibilizacao', 'EST-PRANCHAS', 'BIM-MATRIZ'],
  ];
  for (const [i, [trilhas, upstream, downstream]] of dependencias.entries()) {
    const root = await arranque('derivacao-' + (i + 1), trilhas);
    await preparar(root, (id) => id === downstream ? 'Peça derivada de ' + upstream + '/R00.' : 'Base preparada para teste.');
    await writeFile(fonte(root, upstream), 'Alteração material da peça-base de teste.\n');
    review(root, upstream, { rev: 'R01' });
    const r = checar(root);
    const p = cmd(root, 'pacote', 'R02');
    const arquivos = p.status === 0 ? (await pacoteJson(root, 'R02')).arquivos : [];
    const misturou = arquivos.some((v) => v.id === upstream && v.revisao === 'R01') &&
      arquivos.some((v) => v.id === downstream && v.revisao === 'R00');
    falha('D0' + (i + 1), 'Dependências entre entregáveis', downstream + ' ainda depende de ' + upstream + '/R00, já substituído',
      'Exigir o vínculo entre versões e avaliação de impacto/reconferência antes de liberar',
      'check=' + r.rc + ', pacote=' + p.status + ', coexistência de versões incompatíveis no ensaio=' + misturou,
      r.pronto && misturou, { trilhas, base: upstream, derivado: downstream });
  }

  const resultados = casos.reduce((m, r) => ({ ...m, [r.resultado]: (m[r.resultado] ?? 0) + 1 }), {});
  process.stdout.write(JSON.stringify({
    projeto: 'Engenharia Kit', kit, commit: git.status === 0 ? git.stdout.trim() : null, ambiente: { node: process.version, os: process.platform, arch: process.arch },
    escopo: { trilhas: catalogo.length, pecas: ids.length, insumos: catalogo.reduce((n, t) => n + Object.keys(t.insumos).length, 0) },
    total: casos.length, resultados, casos,
  }, null, 2) + '\n');
} finally {
  await rm(tmp, { recursive: true, force: true });
}
