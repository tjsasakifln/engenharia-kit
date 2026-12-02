# %%NOME%%

Trabalho `%%ID%%` · fase inicial **%%FASE%%**

## Trilhas

%%TRILHAS%%

## Onde trabalhar

| Local | Uso |
| --- | --- |
| `engenharia.json` | Escopo operacional, vínculos entre peças e insumos, revisões e pendências |
| `gestao/` | Escopo acordado e decisões com seus efeitos |
| `insumos/` | Referências de entrada e, quando útil, cópias locais |
| `modelos/` | Roteiros para produção, separados de arquivos conferidos |
| `entregaveis/` | Arquivos de trabalho que serão vinculados ao manifesto |
| `pacotes/` | Cópias locais das revisões selecionadas pelo comando `pacote` |
| `gestao/plano-emissao.json` | Matriz e evidências do fluxo controlado, quando criado por `producao iniciar` |
| `emissoes/` | Saídas verificáveis preparadas pelo fluxo de produção, sem remessa automática |

Comece por `gestao/escopo.md` e ajuste o manifesto ao contrato. Use `status` para localizar pendências e `check` antes de montar um pacote interno. Para autorização de emissão, consulte `engenharia-kit producao --help`. Dados do caso, insumos, entregáveis e históricos são excluídos do Git por padrão nos trabalhos novos.

Para trabalhar com um agente, abra esta pasta como projeto. No Codex, invoque `$engenharia`. No Claude Code, a cópia local do fluxo é `/engenharia`.
