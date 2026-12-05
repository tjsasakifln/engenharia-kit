# Correções e regressões da auditoria v0.1

O [relatório original](auditoria-v0.1/auditoria.md), os ensaios e os resultados foram preservados sob a revisão auditada. A v0.2 mantém o fluxo documental para uso interno e introduz um fluxo separado e bloqueante para produção.

| Achado | Controle na v0.2 | Regressão |
| --- | --- | --- |
| A1 · Aceite sem evidência e sem identidade verificável | Matriz e provas por requisito, verificações por peça, papéis autorizados, decisões vinculadas à revisão e distinção explícita entre ensaio e operação. | T das 16 peças, G03, G04, G08 e piloto assinado. |
| A2 · Escopo não controlado | Catálogo e perfil fixados, decisões de dispensa sujeitas à prova e aprovação, contrato versionado e trabalho identificado. | G01, G02, G06 e mudança de escopo após assinatura. |
| A3 · Base inconsistente | SHA-256 de insumo local, dependências explícitas por revisão, perfis de formato/fatos e rejeição de artefatos duplicados. | G05, G07, D01 a D06 e troca de bytes após validação externa. |
| A4 · Perda concorrente | Serialização de comandos com transação SQLite antes de ler e gravar. | G10, 29 escritores concorrentes com todas as confirmações persistidas. |
| A5 · Montagem incompleta ou não verificável | Montagem intermediária, sincronização, cópias verificadas, verificador de saída, histórico e verificação do dossiê. | G11, G12, G13, interrupção por sinal, corrupção em destino, substituição e revogação. |
| A6 · Dados internos na saída | Saídas separadas, projeção só dos papéis aprovados, referências mínimas no pacote interno e exclusões Git para novos trabalhos. | G09, G14 e verificação do manifesto entregue. |
| A7 · Erro sem contrato de automação | JSON para erros operacionais no check, códigos por etapa nos bloqueios de produção. | G15 e formas inválidas de confiança, plano e registro. |

Os casos por peça foram convertidos em inconsistências nos **dados estruturados**. A esteira não extrai conclusões de texto solto nem certifica cálculos. Esta cobertura é evidência de regressão do software. Os critérios, a competência dos profissionais e a interpretação de normas permanecem no aceite do caso concreto.

## Casos de borda da segunda revisão (v0.2.2)

| Caso | Correção | Regressão |
| --- | --- | --- |
| Assinatura válida com trilhas parciais aceita como autoria, revisão, escopo, coordenação ou liberação | `encontrarEvento` exige as trilhas exatas do ato | B01, B02 |
| Verificador independente aceitava autorização que não cobria a trilha de todas as peças | `verificarPasta` mapeia cada peça à trilha pelo catálogo | B03 |
| Início confirmado antes do `inicioEm` declarado | CLI recusa; `check` e `auditar` ignoram a confirmação antecipada | B04 |
| Autorrevisão com segundo ID e outra chave da mesma pessoa | Independência compara a credencial normalizada | B05 |
| Vigência de ator avaliada em UTC, adiantando o início em fusos negativos | Campo opcional `fuso` no registro de confiança | B06 |
| Remover `tipo` do pacote interno dispensava a comparação do aviso de não autorização | Legado só para manifestos com `kit` 0.1.x | B07 |
| Arquivo de texto com cauda binária ou UTF-8 truncado após 64 KiB | Leitura integral dos formatos textuais | B08 |
| `./insumos/…` não era fixado por SHA-256 e a peça continuava conferida após troca do insumo | Normalização e recusa de grafias ambíguas | B09 |
