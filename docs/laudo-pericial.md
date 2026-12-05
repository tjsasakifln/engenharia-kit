# Laudo pericial judicial

Primeiro modelo de **conformidade técnica e legal** do kit. Cobre o laudo do perito nomeado pelo juízo em processo civil. Não cobre parecer de assistente técnico, nem perícia criminal, trabalhista ou arbitral.

## O que é verificado

O perito mantém `pericia/laudo.json` enquanto redige. O registro diz onde está no laudo cada item exigido. `engenharia-kit laudo verificar` confere esse registro requisito a requisito contra `catalogo/conformidade/laudo-pericial-judicial.json`.

| Requisito | Fonte | Conferência automática |
|---|---|---|
| LPJ-01 | Res. CNJ 65/2008, art. 1º, § 2º | Número único com dígito verificador válido; juízo; nomeação com data e folha; objeto transcrito. |
| LPJ-02 | CPC, arts. 144, 145, 148, II, e 467 | Impedimento e suspeição conferidos, com data anterior à entrega. Declaração de impedimento bloqueia. |
| LPJ-03, 04 | CPC, art. 473, I e II | Local da exposição do objeto e da análise técnica. |
| LPJ-05 | CPC, art. 473, III | Método descrito, local no laudo, demonstração de aceitação e referências. NBR citada precisa estar decidida como aplicável e existir no acervo na mesma edição. |
| LPJ-06 | CPC, arts. 469, 470 e 473, IV | Todo quesito com resposta. Contagem por origem confere com os autos. Duas origens na mesma folha são apontadas. Só o juiz indefere. Prejudicado remete a quesito respondido. Resposta não determinável exige motivo e o que faltou, e gera alerta (art. 465, § 5º). |
| LPJ-07, 08 | CPC, art. 473, §§ 1º e 2º | Leitura humana: atestados do revisor sobre linguagem, coerência, limites da designação e ausência de opinião pessoal. Seção de conclusão localizada. |
| LPJ-09 | CPC, arts. 466, § 2º, e 474 | Cada diligência comunicada com 5 dias corridos ou mais e com a comprovação nos autos. Menos de 5 dias úteis gera alerta (art. 219, feriados não considerados). |
| LPJ-10 | CPC, arts. 465, 476 e 477 | Entrega no prazo, no máximo uma prorrogação com folha, protocolo 20 dias antes da audiência. |
| LPJ-11 | CPC, art. 473, § 3º | Anexos identificados e citados no texto. |
| LPJ-12 | Lei 5.194/1966, arts. 13 e 14 | Nome, título, conselho, registro e UF. PDF do laudo íntegro, selado por SHA-256 no parecer. |
| LPJ-13 | Lei 6.496/1977; Lei 12.378/2010, art. 45 | ART (CREA) ou RRT (CAU) com número, coerente com o conselho. |
| LPJ-14 | CONFENGE (acervo `normas/`) | Toda norma do acervo com decisão de aplicabilidade justificada; aplicável com itens e edição presente no acervo. |
| LPJ-15 | CONFENGE | Revisão por profissional distinto do perito, antes da entrega. |

Situação por requisito: **atende**, **pendente** (dado não informado) ou **não atende** (informado e em desacordo). O laudo só é conforme quando todos atendem.

## Uso

```bash
engenharia-kit laudo modelo --dir <trabalho>
engenharia-kit laudo verificar --dir <trabalho> --acervo <pasta de normas> --parecer
```

`--parecer` grava `pericia/conformidade.md`, com a situação de cada requisito, o SHA-256 do laudo examinado e as fontes consultadas.

## Acervo de normas

As normas ABNT não estão no repositório. O verificador lê a pasta indicada em `--acervo` e identifica cada norma pelo nome do arquivo (`NBR 6120 2019 ...`, `NBR 14653-1 (2019) ...`). Arquivo sem ano gera alerta e impede usar a norma como aplicável. Errata avulsa (`NBR 9050 2020 Errata 1 2021`) não conta como edição.

## Limites

- O kit confere o registro e o arquivo, não lê o PDF. O registro precisa corresponder ao laudo; o revisor confirma isso.
- Nenhuma conferência automática julga se o método é adequado ao objeto ou se as conclusões estão corretas. Isso continua sendo do perito e do revisor.
- Resoluções do Confea e do CAU sobre ART, RRT e atribuições não foram conferidas nesta versão. NBR 13752 (perícias na construção civil) e NBR 16747 (inspeção predial) não estão no acervo da CONFENGE.
- A contagem de prazos em dias úteis depende do calendário do tribunal. O kit alerta, mas não decide.

## Fontes

Textos legais conferidos em 2026-12-05 no Planalto (CPC, Leis 5.194/1966, 6.496/1977 e 12.378/2010) e no CNJ (Resolução 65/2008). A Lei nº 15.479/2026, citada no cabeçalho do CPC compilado, não altera os artigos usados.
