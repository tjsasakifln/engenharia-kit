# Engenharia Kit

Um instalador de trabalhos de engenharia para a CONFENGE. Escolha as trilhas do contrato e receba um espaço de trabalho com escopo inicial, inventário de insumos, roteiros de produção, registro de decisões e um fluxo pronto para usar com assistentes.

O dado central é `engenharia.json`. Ele liga cada entregável aos insumos que o sustentam. Ao registrar uma conferência, o kit fixa as referências dos insumos e o SHA-256 do arquivo. Se a base ou o arquivo mudar, `check` pede uma nova conferência.

## Começar pelo terminal

Requer Node.js 22 ou superior. O pacote não tem dependências de execução e não está publicado no npm. Use o Git autenticado no repositório privado (por exemplo, `gh auth login` e `gh auth setup-git`) ou um pacote local `.tgz`.

```sh
KIT='git+https://github.com/CONFENGE/engenharia-kit.git#v0.1.0'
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
3. **Conferir e montar.** Após a conferência técnica, registre quem a fez, quando e para qual arquivo. `check` aponta lacunas. `pacote` copia as peças aptas e fixa suas versões num manifesto local. O kit não dimensiona, valida normas, autentica revisores, assina documentos ou formaliza a emissão.

### Comandos

| Comando | Resultado |
| --- | --- |
| `trilhas [--json]` | Lista os perfis e, em JSON, suas entradas e peças. |
| `init <id> --trilhas A,B` | Cria uma nova pasta sem sobrescrever um trabalho existente. |
| `status [--json]` | Mostra contagem, lacunas e peças com conferência válida para os dados atuais. Retorna 0 para um manifesto legível e estruturalmente válido, mesmo se estiver em andamento. |
| `registrar-insumo <id> --origem … --rev … --referencia …` | Identifica a fonte usada. A referência não é baixada nem inspecionada pela CLI. |
| `registrar-revisao <id> --arquivo … --rev … --responsavel … --revisor … --data AAAA-MM-DD` | Registra uma conferência efetuada pela equipe e fixa os bytes e a base da peça. |
| `dispensar <id> --motivo …` | Marca um insumo ou entregável como fora do escopo com justificativa. |
| `check [--json]` | Retorna 1 se houver inconsistências ou pendências que impeçam montar o pacote. |
| `pacote <código>` | Monta `pacotes/<código>/` com as cópias, hashes e referências. Não substitui um pacote existente. |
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

Para adicionar uma trilha, inclua uma entrada em [catalogo/trilhas.json](catalogo/trilhas.json) com ID, descrição, insumos e seções por entregável. Os IDs de peças e insumos devem ser únicos no catálogo. Os modelos gerados pertencem ao trabalho. Atualizar o kit não redefine um escopo em curso.

## Desenvolvimento

```sh
npm test
npm run demo
npm pack
```

A demonstração monta o fluxo de um galpão inteiramente fictício, da triagem ao pacote, em uma pasta temporária ou na pasta-pai indicada por `npm run demo -- /caminho/existente`. Os registros e arquivos são apenas exemplos de uso da CLI.
