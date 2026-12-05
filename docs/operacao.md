# Operação da esteira de engenharia

## Dois resultados diferentes

`check` e `pacote` tratam o caderno documental. `producao check` distingue escopo aprovado, início confirmado, prontidão documental, revisão técnica, coordenação e autorização de emissão. `producao pacote` só monta o conjunto aprovado. Nenhum destes comandos envia documentos, emite ART ou assina o PDF. `producao evento remessa` registra uma remessa realizada por outro canal.

Use sistema de arquivos local para trabalhar. A coordenação SQLite protege escritas da CLI, inclusive de terminais diferentes. Ela não coordena edições diretas no editor, sincronizadores de nuvem ou computadores trabalhando em cópias separadas. Faça alterações no plano com controle de revisão, em um arquivo temporário e sem editor paralelo. Não adote volume compartilhado ou serviço sincronizado antes de validar os mecanismos de trava, durabilidade, restauração e retenção no ambiente escolhido.

## Enquadrar o trabalho

Execute `engenharia-kit producao iniciar` dentro do trabalho. O comando só cria `gestao/plano-emissao.json` e pode ser usado em um trabalho v0.1. Ele não importa aprovações nem substitui os arquivos existentes.

| Parte do plano | O que registrar |
| --- | --- |
| `escopo` e `perfis` | Objeto e fase, contrato e revisão, jurisdição e regime, data de enquadramento, finalidade, destinatário e regra de revisão independente. Selecione os subperfis já aprovados pela organização. |
| `responsabilidades` | Profissional responsável por trilha, instrumento cabível, comprovação, horas do registro e início em UTC, fundamento e localizador na prova. A política atual verifica o registro anterior ao início para ART ou outro instrumento assim declarado. Não use “não aplicável” para contornar obrigação. |
| `matriz` | Um ID por requisito, peças relacionadas, natureza, edição, dispositivo, vigência, consulta, decisão e evidência. Para fonte legal ou normativa, inclua o localizador oficial HTTPS. Se houver transição justificável, registre fundamento e prova em `transicao`. Pendência de enquadramento, conflito ou fonte não confirmada bloqueiam produção. |
| `pecas` | Peças esperadas, insumos, dependências, papéis e formatos dos arquivos, visibilidade e validações externas exigidas. Fundamente e comprove dispensa ou retirada de vínculo. A decisão integra o escopo assinado. |
| `execucao` | Lote, insumos com origem, revisão, referência e cópia local da versão conferida. Para cada peça, indique a revisão, os arquivos, as revisões-base, os fatos estruturados, as fontes de cada fato e as comprovações de requisitos. |

Em `execucao.pecas.<ID>.bases`, use os IDs das peças do escopo e as revisões realmente utilizadas. Em `fontesFatos` e `comprovacoes`, indique a fonte e o localizador preciso, por exemplo `{"ref":"insumo:EST-BASE","localizador":"folha 2, quadro de premissas"}` ou `{"ref":"peca:EST-MEM:principal","localizador":"seção 3.2"}`. Uma referência que só aponta para um metadado externo não equivale a examinar seu conteúdo.

Não inclua texto licenciado de normas onde o projeto não possa armazená-lo. O arquivo de prova pode documentar o enquadramento e o acesso autorizado, com referência à edição e ao dispositivo. Uma edição recém-publicada não muda automaticamente a regra de trabalho nem o histórico de uma emissão.

Confirme atribuição e instrumento de responsabilidade no início, conforme a atividade. O perfil de um trabalho público precisa decidir o regime e os requisitos do caso antes de usar regras de contratação ou de orçamento de referência. As NRs aplicáveis e o papel do profissional em perícia também dependem do objeto. [Lei 6.496/1977](https://www.planalto.gov.br/ccivil_03/leis/l6496.htm), [Resolução Confea 1.137/2023](https://normativos.confea.org.br/Ementas/Visualizar?id=76099), [alteração 1.160/2025](https://normativos.confea.org.br/Ementas/Visualizar?id=83001), [atribuições profissionais](https://normativos.confea.org.br/Ementas/Visualizar?id=59111), [Catálogo ABNT](https://www.abntcatalogo.com.br/), [Lei 14.133/2021](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2021/lei/l14133.htm), [NRs do MTE](https://www.gov.br/trabalho-e-emprego/pt-br/assuntos/inspecao-do-trabalho/seguranca-e-saude-no-trabalho/ctpp-nrs/normas-regulamentadoras-nrs), [CPC](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13105compilada.htm).

## Validações do conteúdo

O catálogo confere completude e consistência de fatos estruturados com fontes. Arquivos JSON são lidos por inteiro, até 64 MiB. Markdown, texto, CSV e DXF são lidos por inteiro: o arquivo todo precisa ser UTF-8 válido e sem bytes nulos. A checagem de recipiente PDF, IFC, DWG, DXF, CSV, XLSX, BCF, JSON, Markdown e texto é uma triagem. Não verifica geometrias, recalcula fórmulas de engenharia nem autentica assinatura inserida no PDF. Use `validacoesExigidas` na especificação de cada papel para exigir o relatório da ferramenta competente. Exemplos de IDs são `assinatura`, `ifc-ids` e `recalculo`.

Registre em `execucao.pecas.<ID>.validacoes.<papel>.<validação>` a `ferramenta`, `versao`, `cobertura`, `resultado`, `sha256Artefato` e a `evidencia` com arquivo em `insumos/` e localizador. Só use `atendido` quando o relatório comprovar o critério exigido. Se uma assinatura acrescenta bytes ao PDF, o arquivo final precisa da validação aplicada a esses bytes e de registro de revisão atualizado. Assinaturas Ed25519 do fluxo não substituem os instrumentos de assinatura requeridos no documento entregue.

O relatório de compatibilização, por exemplo, ainda exige julgamento sobre cobertura, tolerâncias e riscos, mesmo que um validador IDS verifique os requisitos de informação expressos em IFC. [IDS da buildingSMART](https://www.buildingsmart.org/standards/bsi-standards/information-delivery-specification-ids/).

## Registro independente de confiança

A organização mantém a política fora de cada trabalho e pacote. O arquivo tem `versao: 1`, `organizacao`, `ambiente` (`ensaio` ou `operacional`), a lista `perfis` no formato `trilha:subperfil` e a lista `atores`. Cada ator tem `id` estável, `papeis`, `trilhas`, `credencial` (referência que o gestor conferiu), `desde` e `ate` em AAAA-MM-DD, e `chavePublica` em PEM Ed25519. Pode conter `revogadoEm` em UTC. As trilhas podem ser delimitadas ou globais `["*"]`. O campo opcional `fuso` (`"Z"` ou `±HH:MM`, por exemplo `"-03:00"`) indica em que fuso valem `desde` e `ate`. Sem ele, as datas valem em UTC: no Brasil, um ator com `desde: 2027-01-01` assinaria a partir de 21h de 31/12. Declarar `fuso` muda o selo da política e exige novas assinaturas.

A `credencial` identifica a pessoa. Dois IDs com a mesma credencial, desconsiderando caixa e espaços, são tratados como a mesma pessoa na regra de revisão independente. Use a referência de registro profissional, não um texto genérico.

Cadastre somente identidades, chaves públicas, atribuições e perfis confirmados. Não confie num arquivo que veio junto com o pacote. Distribua o selo da política por canal independente e use `--hash-confianca` na validação. Não compartilhe chaves privadas nem as coloque na pasta do trabalho. Se alterar a política, as autorizações correntes precisam de novas assinaturas. Guarde as versões da política e as chaves públicas históricas. Retirar chaves antigas da política que verifica o diário pode tornar seus eventos não verificáveis, enquanto preservá-las com a data correta de revogação mantém verificações históricas.

O carimbo registra o relógio do ambiente. Não é carimbo do tempo externo. O registro encadeado detecta alteração nos eventos e pode detectar truncamento quando o verificador tem a cabeça esperada. Registre a cabeça em fonte independente e use `--cabeca` nos controles de aceite ou auditoria que exigem completude.

## Decisões e montagem

Use `engenharia-kit producao check --confianca ARQUIVO --json` durante a produção. O retorno 0 indica aptidão no ambiente solicitado. A saída de ensaio só retorna 0 quando também recebe `--ensaio`. Nunca interprete `aptoNoEnsaio` como `aptoEmissao`.

| Ato | Papel e alvo |
| --- | --- |
| `producao assinar escopo` | Papel `escopo` confirma a versão contratual, a matriz, o enquadramento e as peças esperadas. |
| `producao assinar inicio <trilha>` | `responsavel` indicado confirma a responsabilidade e a prova do início para sua trilha. A confirmação só é aceita a partir de `inicioEm`. |
| `producao assinar autor <peça>` | `autor` confirma a peça, seus bytes, as fontes e as dependências. |
| `producao assinar revisao <peça>` | `revisor` confirma o exame realizado e seus limites em `--nota`. Se o escopo exige independência, autor e revisor são identidades, chaves e credenciais distintas. |
| `producao assinar coordenacao` | `coordenador` confirma a consistência do conjunto e o tratamento das pendências. Inclui `--nota`. |
| `producao assinar liberar` | `emissor` autoriza o lote para o destinatário e uso definidos, arquivando dossiê e bytes conferidos em área interna. Uma revisão autorizada não pode identificar outros bytes. |

Todos os atos usam `--ator ID --chave ARQUIVO --confianca ARQUIVO`. Cada decisão só vale se as trilhas assinadas forem exatamente as do ato: a da trilha para `inicio`, a da peça para `autor` e `revisao`, e todas as do trabalho para `escopo`, `coordenacao` e `liberar`. Uma assinatura válida com trilhas parciais é ignorada pelo `check` e recusada pelo verificador. Use as chaves e identidades da organização apenas para atos que as pessoas designadas efetivamente praticaram. Assistentes podem preparar verificações e explicitar lacunas, mas não usar chaves de responsáveis nem assinar em nome deles.

`producao pacote` monta somente os papéis marcados `externa`. A área interna, em `.engenharia/producao/`, guarda o histórico, as aprovações, as fontes, os metadados e os objetos verificados. Não envie o dossiê interno como se fosse o pacote ao destinatário. A visibilidade é definida por papel de arquivo, não examina ou redige dados pessoais dentro de um PDF. Classifique o conteúdo, acesso e retenção com os responsáveis pelos dados. [LGPD, arts. 6º e 46](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm).

`producao verificar <pasta> --confianca ARQUIVO --hash SELO` verifica arquivos e autorização contra a política independente, sem consultar o registro de revogação. Também confere, pelo catálogo desta versão do kit, que as trilhas autorizadas cobrem cada peça do pacote. O `manifesto.json` do pacote só pode conter o manifesto e a autorização assinados. Use `producao historico` para a situação do lote no diário autorizado e `producao auditar <lote>` para conferir o dossiê interno, as decisões e as evidências arquivadas. O formato externo não reaplica nem atesta, por si, os requisitos de engenharia.

Registre `producao evento remessa <lote>` com a referência do protocolo realmente ocorrido. Para retirar ou substituir, use `revogacao` ou `substituicao`, e neste último indique `--substituto` já montado e verificável. Nenhum evento modifica o pacote publicado. Comunique o fato pelo canal que rege o trabalho.

## Atualizar e recuperar

- Faça cópia de segurança dos trabalhos e do registro independente. Registre os selos fora da pasta de trabalho.
- `atualizar` altera apenas skills gerenciadas. As regras do `.gitignore` novo não se aplicam retroativamente a um trabalho existente nem removem dados que já foram versionados. Compare as regras atuais e o inventário Git ao migrar.
- Conferências documentais antigas podem pedir novo registro. A versão nova fixa a identidade do trabalho e o conteúdo de referências locais. Desde a v0.2.2, `./insumos/…` também é fixado por SHA-256, o que pode pedir nova conferência de peças que usavam essa grafia. Grafias como `Insumos/…` ou `insumos\…` são recusadas. A conferência antiga não autoriza o fluxo `producao`.
- Se a montagem for interrompida, a pasta intermediária não é uma entrega. Reexecute com o mesmo ID. A CLI retoma desde o começo e nunca sobrescreve um pacote concluído. Um diretório incompleto deixado pela v0.1 pode precisar ser separado manualmente após conferir que não é a entrega efetiva.
- Antes do uso real, valide com o responsável um caso aceito e um caso negativo conhecido de cada peça do perfil. Comece por estruturas de concreto e compatibilização. A demonstração e os testes são sintéticos e não homologam todos os subperfis.
