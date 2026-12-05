# Engenharia Kit

Um instalador de trabalhos de engenharia para a CONFENGE. Escolha as trilhas do contrato e receba um espaço de trabalho com escopo inicial, inventário de insumos, roteiros de produção, registro de decisões e um fluxo pronto para usar com assistentes.

Há dois fluxos. `engenharia.json` organiza rascunhos e conferências documentais para uso interno. `producao` controla o aceite de escopo, a revisão técnica por requisito e a autorização de um conjunto exato de arquivos. **Pacote interno não é emissão.** O kit registra e verifica os controles definidos pela equipe. Não dimensiona, não decide a aplicabilidade normativa e não substitui o responsável técnico.

## Começar pelo terminal

Requer Node.js 22.13 ou superior. O pacote usa ferramentas nativas do Node.js, inclusive SQLite para serializar escritas da CLI. Não está publicado no npm. O `npx` pode instalar diretamente do GitHub público, sem autenticação, ou de um pacote local `.tgz`.

```sh
KIT='git+https://github.com/tjsasakifln/engenharia-kit.git#v0.2.1'
npx --yes --package "$KIT" engenharia-kit trilhas
npx --yes --package "$KIT" engenharia-kit init galpao-demo \
  --nome "Galpão demonstrativo" \
  --fase executivo \
  --finalidade "Coordenar estrutura e passagens de instalações" \
  --trilhas estruturas,compatibilizacao
cd galpao-demo
npx --yes --package "$KIT" engenharia-kit status
```

Para usar o pacote local, defina `KIT` com o caminho absoluto do `.tgz` e rode os mesmos comandos. No clone do repositório, `node bin/engenharia-kit.mjs --help` funciona sem instalação.

Cada trabalho recebe um `AGENTS.md` e a skill `engenharia` em `.agents/skills/` e `.claude/skills/`. Abra a pasta gerada como projeto e chame `$engenharia` no Codex ou `/engenharia` no Claude Code. Por exemplo, peça “Faça a triagem dos insumos de estruturas e mostre o que impede começar a memória de cálculo”.

## Fluxo de trabalho

1. **Triar.** Ajuste finalidade, fase, peças e exclusões em `engenharia.json` e detalhe o recorte em `gestao/escopo.md`. Confira o que está pendente com `status`.
2. **Produzir.** Registre as bases em `registrar-insumo`, elabore a partir dos roteiros em `modelos/` e salve as peças em `entregaveis/`. Registre decisões, verifique interfaces e use `dispensar` para o que não faz parte do escopo.
3. **Conferir para uso interno.** Registre a conferência declarada. `check` aponta lacunas, arquivos alterados e mudanças nas bases locais. `pacote` monta um retrato interno, com o status de autorização sempre falso. `verificar-pacote` verifica a pasta resultante.
4. **Controlar a produção.** No trabalho criado, execute `engenharia-kit producao iniciar`. Configure o escopo, os requisitos, as evidências e o registro independente de confiança. As decisões assinadas são necessárias para montar a saída autorizada do modo operacional. [Guia de operação](docs/operacao.md)

### Comandos

| Comando | Resultado |
| --- | --- |
| `trilhas [--json]` | Lista os perfis e, em JSON, suas entradas e peças. |
| `init <id> --trilhas A,B` | Cria uma nova pasta sem sobrescrever um trabalho existente. |
| `status [--json]` | Mostra contagem, lacunas e peças com conferência válida para os dados atuais. Retorna 0 para um manifesto legível e estruturalmente válido, mesmo se estiver em andamento. |
| `registrar-insumo <id> --origem … --rev … --referencia …` | Identifica a fonte usada. A referência não é baixada nem inspecionada pela CLI. |
| `registrar-revisao <id> --arquivo … --rev … --responsavel … --revisor … --data AAAA-MM-DD` | Registra uma conferência efetuada pela equipe e fixa os bytes e a base da peça. Um código de revisão já usado na peça, mesmo com outra caixa, não pode identificar outros bytes. Responsável e revisor iguais geram aviso no `check`. |
| `dispensar <id> --motivo …` | Marca um insumo ou entregável como fora do escopo com justificativa. |
| `check [--json]` | Prontidão documental interna. Retorna 1 com pendências ou inconsistências. `aptoEmissao` é sempre falso neste comando. |
| `pacote <código>` | Monta `pacotes/<código>/` em área intermediária verificada. Não substitui um pacote existente nem aceita código que só difira por maiúsculas. |
| `verificar-pacote <código> [--hash …]` | Compara artefatos, manifesto e o aviso de não autorização do `README.md`. O selo, se fornecido de fonte independente, é comparado à versão esperada. Sem `--hash`, o manifesto interno não tem assinatura e só comprova coerência da pasta. |
| `producao --help` | Acessa as etapas controladas, verificação independente e histórico de remessa, substituição e revogação. |
| `laudo modelo` / `laudo verificar --acervo <normas>` | Conformidade legal e normativa do laudo pericial judicial: requisito a requisito, com o local no laudo onde cada um é atendido. [Guia](docs/laudo-pericial.md) |
| `atualizar` | Sincroniza somente as cópias gerenciadas da skill. Preserva alterações locais, manifesto, modelos, insumos e entregas. |

Use `--dir` para indicar a pasta do trabalho. Em `init` ele indica a pasta-pai, que deve existir.

Cada peça aponta para um arquivo sob `entregaveis/`. A extensão fica a cargo da equipe. Para pranchas ou modelos múltiplos, use IDs individuais ou um conjunto conferido como um único arquivo. O pacote contém metadados internos de autoria e de origem, sem copiar as bases nem enviar arquivos a terceiros.

Para um assunto que precise aparecer no acompanhamento, acrescente um objeto à lista `pendencias` do manifesto:

```json
{
  "id": "COORD-01",
  "descricao": "Confirmar a posição da reserva no eixo B",
  "responsavel": "Coordenação",
  "estado": "aberta",
  "bloqueante": true,
  "evidencia": ""
}
```

Ao resolver, faça `estado` igual a `resolvida` e preencha `evidencia` com o registro correspondente. Pendências sem bloqueio aparecem como avisos.

## Catálogo

As 11 trilhas iniciais incluem estruturas, instalações, infraestrutura, revisão técnica, compatibilização, orçamento, inspeção, perícia, avaliação de imóveis, segurança do trabalho e obras públicas. Elas adaptam os tipos de entrega descritos pela CONFENGE a roteiros executáveis. Não incluem dados de clientes nem um método técnico obrigatório. [Entregas de engenharia da CONFENGE](https://confenge.com.br/entregas/), [Projetos de engenharia](https://confenge.com.br/projetos/), [Serviços para obras públicas](https://confenge.com.br/servicos-obras-publicas/).

O [catálogo de aceite](catalogo/aceite.json) define os campos estruturados, dependências, comparações mínimas e pontos de revisão humana das 16 peças. Os subperfis só são operacionais quando constam no registro independente de confiança. Normas, jurisdição, vigência e requisitos são decididos no projeto e vinculados ao conjunto aprovado.

Para adicionar uma trilha, registre o modelo em [catalogo/trilhas.json](catalogo/trilhas.json), os controles em [catalogo/aceite.json](catalogo/aceite.json) e acrescente casos positivos e negativos à suíte. Os modelos gerados pertencem ao trabalho. Atualizar o kit não redefine um escopo em curso.

## Desenvolvimento

```sh
npm test
npm run demo
npm run demo:producao
npm pack
```

As demonstrações usam um galpão inteiramente fictício, em uma pasta temporária ou na pasta-pai indicada após `--`. A demonstração de produção usa chaves descartáveis e ambiente `ensaio`, que nunca indica aptidão operacional. A [matriz de regressão](docs/aceite-da-auditoria.md) liga as correções aos casos da auditoria original.
