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

Comece por `gestao/escopo.md` e ajuste o manifesto ao contrato. Use `status` para localizar pendências, `registrar-insumo` para registrar as bases usadas e `registrar-revisao` depois da conferência real de uma peça. Rode `check` antes de montar um `pacote`. Os comandos são da CLI `engenharia-kit`.

Para trabalhar com um agente, abra esta pasta como projeto. No Codex, invoque `$engenharia`. No Claude Code, a cópia local do fluxo é `/engenharia`.
