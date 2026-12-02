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
