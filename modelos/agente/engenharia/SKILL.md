---
name: engenharia
description: >
  Conduz trabalhos que têm engenharia.json. Ajuda na triagem, produção,
  verificação de evidências e preparação para revisão conforme o escopo
  contratado e, quando existir, o plano de emissão.
---

# Trabalhar a partir do manifesto

1. Leia `engenharia.json` e `gestao/escopo.md`. Identifique a finalidade, a fase, a trilha, o ID da peça e a decisão que o usuário quer sustentar.
2. Abra apenas o roteiro indicado por `modelo` no entregável escolhido e os insumos pertinentes. Registre a origem e a revisão realmente usadas. Se uma referência é externa, trate sua menção no manifesto como referência, não como prova de que você leu o conteúdo.
3. Produza ou revise dentro do escopo. Em projeto, ligue premissas a modelo, memorial e prancha. Em compatibilização, ligue cada achado a uma posição e à revisão comparada. Em orçamento, ligue itens a medição e data-base. Em inspeção, perícia ou avaliação, separe observação, método, hipótese e conclusão. Para as demais trilhas, use as seções específicas do roteiro.
4. Registre lacunas com o efeito concreto e o próximo passo. Use `gestao/decisoes.md` para mudanças de premissa ou interface. Use `pendencias` no manifesto para assuntos que precisam aparecer no acompanhamento.
5. Use `check` para prontidão documental. Se houver `gestao/plano-emissao.json`, leia os requisitos e explicite edição, aplicabilidade, evidência e versão da peça. Registre os fatos com localizadores que o responsável possa conferir. Quando o usuário disponibilizar o registro independente de confiança, use `producao check --json` para explicar quais etapas faltam. Metadado, leitura parcial e evidência não acessada não são verificação.

Uma peça pode avançar como rascunho com lacunas explícitas. Não complete com valores, normas, evidências ou conclusões não sustentadas só para fazer a checagem passar. Não use chaves de responsáveis nem assine em nome deles. Mudança de escopo, aplicabilidade, dispensa, assinatura técnica e autorização pertencem às pessoas designadas. Um pacote interno ou de ensaio não é uma emissão. Montagem, verificação do pacote e registro de remessa são atos diferentes.

# Laudo pericial judicial (perito do juízo)

Quando o trabalho for um laudo pericial em processo civil, siga `pericia/estrutura-do-laudo.md` e mantenha `pericia/laudo.json` atualizado enquanto redige. Gere os dois com `engenharia-kit laudo modelo`.

1. Antes de redigir, leia a decisão de nomeação e transcreva o objeto designado. Relacione todos os quesitos dos autos por origem, com folha e quantidade (`quesitosNosAutos`). Não amplie o objeto (CPC, art. 473, § 2º).
2. Para cada norma do acervo da organização, registre a decisão de aplicabilidade com justificativa. Para as aplicáveis, cite edição e itens efetivamente usados. Abra o exemplar do acervo antes de citar um item. Se uma norma necessária não estiver no acervo, diga isso e deixe o requisito pendente. Não cite de memória.
3. Exponha o método e demonstre por que é predominantemente aceito, com as referências que o sustentam (art. 473, III).
4. Na análise, ligue cada constatação à evidência (foto, ensaio, documento com folha) e ao item normativo. Separe o que foi constatado, o que foi informado por terceiros e o que é inferência. Trate as hipóteses alternativas.
5. Responda cada quesito na ordem e com a numeração dos autos. Resposta conclusiva, com remissão à análise. Se não for possível concluir, diga o motivo técnico e o que seria necessário. Não declare quesito impertinente: só o juiz indefere (art. 470, I).
6. Não emita juízo jurídico sobre culpa, responsabilidade ou direito. Não preencha datas de comunicação, folhas, número de ART ou atestados de revisão que o perito não forneceu.
7. Rode `engenharia-kit laudo verificar --acervo <pasta de normas> --parecer` e trate cada pendência no laudo, não apenas no registro. O resultado conforme é o mínimo legal documentado. A responsabilidade técnica e a assinatura são do perito.
