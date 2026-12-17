# Relíquia

Mesa virtual para o card game Relíquia. Um único serviço Node (Render) serve o site e, nas próximas etapas, o multiplayer.

## Rodar localmente
    npm install
    npm run dev        # site em modo desenvolvimento
    npm run build && npm start   # versão de produção em http://localhost:3000

## Deploy (Render)
Conecte este repositório ao Render como Blueprint (usa o `render.yaml`). Plano gratuito.

## Decisões registradas
- Dois repositórios: `reliquia` (este) e `reliquia-cards` (biblioteca oficial).
- Salas ficam em memória; os jogadores guardarão uma cópia do estado para restaurar a sala após reinício do servidor (Etapa 6).
- Privacidade de mão/deck feita no cliente (broadcast), conforme combinado.
- Dúvidas de regra (quem começa, mulligan, alcance à distância, zona imaginária, limite de Relíquias, orientação do jogador 2) serão levantadas na etapa em que forem necessárias, sem inventar regras.

## Etapas
1. Arquitetura ✔  2. Estrutura visual ✔  3. Biblioteca ✔  4. Decks ✔  5. Mesa ✔ (mesa de testes em /mesa)  6. Multiplayer ✔  7. Turnos ✔  8. Testes

## Etapa 3: variáveis de ambiente
Veja `.env.example`. No Render: Environment > adicione as mesmas variáveis.
Local: copie `.env.example` para `.env`, rode `npm run dev:server` (porta 3000) e, em outro terminal, `npm run dev`.
Verificação de tipos opcional: `npm run typecheck`.

## Etapa 5: decisões de regra (a revisar)
- Visão: cada jogador vê a própria linha de trás embaixo (o Jogador 2 vê o tabuleiro girado 180°). Os Campos ficam nas extensões da linha central: o do jogador que está vendo, à esquerda.
- Posicionamento por efeito: só nas casas apontadas pelas setas azuis das Unidades do próprio jogador (alcance de 1 casa, setas giradas pela orientação).
- Quando uma Unidade sai do campo, as Relíquias vinculadas vão automaticamente para o cemitério do dono.
- Atributos e vida não ficam abaixo de 0. Nada é destruído automaticamente.
- "Modo livre" suspende os limites de movimento e posicionamento para efeitos que os contornem.
- Protagonista: tratada como Unidade no tabuleiro; no deck, 1 carta por nome. "Sem limite de cópias" ignora o máximo de 4.

## Etapa 7: decisões de regra (a revisar)
- Prioridade inicial: o jogador do turno nas fases 1A e 2A (e nas etapas fora das Principais); o oponente nas fases 1B e 2B.
- Ações da pilha: posicionar, mover, rotacionar, colocar Campo, vincular Relíquia, Habilidades e efeitos. Mover cartas entre zonas, vida, atributos e compra são ferramentas livres.
- Habilidade ativada não muda de zona sozinha: mova a carta manualmente após resolver.
- Ataque à distância atravessa casas ocupadas (alcance 2). Unidade sem especialidade definida ataca como corpo a corpo.
- Danos são calculados na Etapa de dano e concretizados na Concretização do dano; a destruição de Unidades com 0 de saúde é um botão manual.
- Derrota por vida 0 ou esgotamento aparece como aviso; a partida não é encerrada sozinha.

## Etapa 8: testes e publicação
- `npm test` roda 25 testes automáticos: regras de deck, posicionamento, movimento, rotação, pilha, fases, combate, Relíquias, Campos, renderização da mesa, painel admin (com GitHub simulado) e salas multiplayer (criar, entrar, conflito, reconexão, restauração).
- `npm run typecheck` confere os tipos.
- Prioridade: o jogador do turno nas fases A e fora das Principais; o oponente nas fases B. Como os turnos alternam, a prioridade alterna a cada turno.
- Avançar de fase abre uma pilha; a fase só muda quando ela resolve.

### Publicar no Render
1. Suba o projeto `reliquia` para um repositório no GitHub (o `.env` não vai: está no `.gitignore`).
2. Em render.com: New > Blueprint, escolha o repositório (usa o `render.yaml`, plano gratuito).
3. Em Environment, cadastre: ADMIN_PASSWORD, SESSION_SECRET, GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO, GITHUB_BRANCH.
4. Depois do deploy, abra o endereço `https://SEU-SERVICO.onrender.com`, entre em /admin e confira a biblioteca.

## Design das cartas
- Molduras, estrela de setas, ícones e verso extraídos dos layouts do Photoshop (`client/public/cards/`). Fonte: Abyssinica SIL (Google Fonts).
- Todas as cartas usam a borda preta ("Comum"). As bordas de raridade ficam para a atualização dos boosters.
- Os textos (nome, efeito, números) se ajustam às caixas do layout; o ícone de tipo de Unidade (defensor, atacante etc.) não é usado.
- Estrela: pontas externas vermelhas = setas de ataque; pontas internas azuis = setas de posicionamento.

## Regras fixadas nesta versão
- Cópias por carta no deck: 3 (Protagonista: 1 por nome; cartas "sem limite de cópias" ignoram o máximo).
- Etapa de compra: os dois jogadores compram uma carta; a fase só avança depois que ambos compraram.
- Etapa de dano: só podem ser ativadas Habilidades que causam dano e Habilidades desencadeadas (aviso na tela; não é bloqueado pelo sistema).
- Fichas: cópia de qualquer carta (menos Habilidade), com a marca FICHA. Podem ser posicionadas em qualquer casa livre; fichas de Relíquia são vinculadas a uma Unidade/Protagonista; fichas de Campo vão ao espaço de Campo. Ao sair do campo (destruída, exilada, desvinculada etc.) a ficha simplesmente desaparece: não vai ao cemitério, ao exílio nem à mão. Ficha de Unidade/Protagonista funciona como a carta original.
- Setas de posicionamento: a faceta escura de cada ponta da estrela é pintada de azul; as pontas externas são pintadas de vermelho (ataque).
- Habilidade usada da mão: a carta fica marcada "NA PILHA" até resolver e, ao resolver, vai direto ao cemitério. A pilha aparece como uma corrente de cartas (primeira à esquerda); ao começar a resolução surge o botão RESOLVER, que resolve o último item e passa ao anterior.

## Mesa em tela cheia
- A mesa ocupa toda a janela, sem rolar a página: fases e botão Avançar no topo; jogador, deck, cemitério, exílio, pilha e vida na coluna da esquerda; tabuleiro ao centro; carta selecionada e registro à direita; mão embaixo.
- Clique no deck para abrir o menu (Comprar, Embaralhar, Buscar, Olhar topo, Revelar topo). Clique no cemitério ou no exílio para ver as cartas.

## Layout das zonas e Habilidades com alvo
- Zonas ao redor do tabuleiro, sempre do ponto de vista de quem joga: seu Campo à esquerda e o do oponente à direita; seu deck embaixo à esquerda; seu exílio e cemitério embaixo à direita; o cemitério e o exílio do oponente em cima à esquerda e o deck dele em cima à direita.
- Coluna esquerda: mão do oponente (versos), vida dele, pilha e vida de quem joga. Coluna direita: caixa da carta e do efeito, e caixa de ações. O registro é uma janela minimizável no canto inferior direito.
- Unidades e Protagonistas (na mão ou no campo) e Habilidades (na mão) têm "Ativar Habilidade" e "Ativar Habilidade com alvo". Ambas vão para a pilha; na versão com alvo, quem ativa escolhe uma Unidade em campo, um Campo ou um jogador, e o alvo fica destacado enquanto o item estiver na pilha.
