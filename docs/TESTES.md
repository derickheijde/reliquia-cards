# Testes (Etapa 5)

## Automáticos (`npm test`)
| Pacote | O que cobre |
|---|---|
| engine | Regras (todas as cartas, combinações, compra acumulada, inversor, bloqueio, UNO por "quem aperta primeiro", vitória pendente, quem começa), baralho de 108 cartas e simulações de partidas completas com 2 a 6 jogadores |
| server | Salas, sessões por token, reconexão, remoção de desconectado, relógio do UNO |
| engine (Presidente) | Baralho com coringas, conjuntos, "só valor MAIOR", ninguém passa automaticamente (passar sempre é clique do jogador), cargos/pontos de 2 a 6 jogadores, fim aos 11 pontos, troca de cartas, jogadores que saem e 125 jogos completos simulados sem travar |
| client | Seleção/preview de jogadas, posições da mesa (2–6 jogadores), sinais de animação/som |
| server (integração) | **Partidas reais por Socket.IO** com 2, 3, 4, 5 e 6 jogadores até o fim; confere que ninguém recebe token/mão alheia, que mãos + monte + descarte = total do baralho, reconexão no meio da partida e recusa de token inválido/jogada fora da vez |

`npm run typecheck` checa os tipos de todos os pacotes. A integração sobe o servidor sozinha numa porta livre.

## Roteiro manual (cada item em 2, 4 e 6 jogadores)
Use janelas anônimas/navegadores diferentes (a sessão fica no `localStorage`).

1. Criar sala, entrar com o código, apelidos repetidos/inválidos recusados.
2. Iniciar (só o anfitrião); 7 cartas para cada; ninguém vê cartas alheias (só a quantidade).
3. Jogar 1 carta, várias cartas (combinação) e uma combinação inválida (a tela explica o motivo).
4. Comprar 1 vez no turno (com e sem carta jogável), passar a vez, tentar comprar duas vezes (recusa).
5. Pilha de +2/+4: responder e acumular; comprar tudo e perder a vez.
6. Inversor e bloqueio (com 2 jogadores o bloqueio devolve a vez ao mesmo jogador).
7. UNO: ficar com 1 carta e (a) apertar UNO primeiro, (b) outro denunciar primeiro (quem compra 2 é o dono), (c) deixar passar os 3 s.
8. Jogar a última carta: (a) UNO primeiro → vence; (b) denúncia primeiro → compra 2 e o jogo segue; (c) ter dito UNO antes → vence sem nova janela.
9. Vitória pendente: zerar a mão com +2/+4, resolver o UNO, e a pilha seguir para o próximo.
10. Atualizar a página (F5) e fechar/reabrir a aba no meio da partida: volta a mesma mão.
11. Desconectar um jogador, esperar 60 s e removê-lo (anfitrião).
12. Fim de partida: "Jogar novamente" (começa quem ganhou) e sair da sala.
13. Monte vazio: o descarte é reembaralhado e a partida segue.
14. Celular: a mesa cabe na tela e os botões são tocáveis.

## Presidente (roteiro manual extra)
1. Salão → mesa → **Presidente — Regras do Bar** → criar sala; convidados entram pelo link.
2. 11 cartas para cada; só quem abre vê "Sua vez!"; quem abre não consegue passar.
3. Coringa sozinho é recusado com o motivo; coringa + carta vira par; jogar igual ao da mesa é recusado.
4. Mesmo sem carta para cobrir, o jogador precisa clicar em Passar (o jogo nunca passa sozinho, para permitir blefe).
5. Fim da partida: placar com cargos e pontos; o anfitrião aperta "Próxima partida".
6. Troca: primeiro o Cu (e o Vice-cu) escolhem as cartas a entregar: o "OK" só habilita com as MAIS FORTES (tente uma fraca ou um coringa: bloqueia com motivo). Quem entregou vê o que deu. Depois o Presidente (e o Vice-presidente) devolvem cartas à vontade ("Devolver cartas").
7. Jogar um 2 (ou um conjunto de 2): a rodada acaba na hora e quem jogou abre a próxima.
8. Chegar a 11 pontos: aparece o vencedor; "Jogar novamente" volta ao lobby.

## Personagens (v6)
1. Crie uma sala (Presidente): na sala de espera aparece "Seu personagem". Troque molde, pele, cabelo e roupa: a prévia muda e a miniatura ao lado do seu nome também. Em outro aparelho, a miniatura dela muda em seguida.
2. Recarregue a página e crie outra sala: o personagem escolhido continua (fica salvo no navegador).
3. Inicie a partida (2 a 6 pessoas): cada pessoa aparece sentada na cadeira, vista de cima, com as cartas nas mãos. Na sua vez, o personagem fica pensando (mão no queixo). Ao jogar, a mão leva a carta até o centro da mesa.
4. Quem sai primeiro comemora; no fim da partida, o Presidente comemora e o Cu faz cara de derrota.
5. Provocações: escolha "Todos" ou um jogador e toque num emoji: o balão aparece sobre você; com alvo, o emoji voa até a pessoa, que sacode e reage. Tocar de novo em menos de 1,5 s fica bloqueado.

## Personagens no UNO (v6.1)
1. Crie uma sala do UNO com 2 a 4 pessoas: os personagens aparecem sentados, com as cartas na mão, e o da vez fica pensando.
2. Compre uma carta: a mão vai ao monte e volta com ela. Jogue uma carta: a mão leva a carta ao centro.
3. Jogue +2, +4, bloqueio ou inversor: quem jogou faz cara de sacana (balão 😏/😈) e a vítima sacode e fica 😮 ou 😠. Cancele uma compra com bloqueio: quem cancelou faz 😌 e quem mandou a compra fica 😠.
4. Fique com 1 carta e aperte UNO a tempo: o personagem levanta as mãos e grita. Deixe a janela abrir e peça para outra pessoa denunciar: ela comemora, você faz 😭 e compra 2 cartas.
5. No fim da partida, o vencedor comemora e os outros lamentam. O painel de provocações abaixo da mesa funciona igual ao do Presidente.

## Provocações com animação própria (v6.2)
Toque em cada emoji e veja o personagem: 😏 recosta e alisa o queixo; 🤣 gargalha segurando a barriga; 😡 dá socos na mesa; 👏 bate palmas; 😭 chora com as mãos no rosto; 🔥 levanta os punhos; 🍺 pega o copo da mesa, bebe um gole e devolve; 👉 aponta o braço para o alvo escolhido (ou para a mesa, se for "Todos"). O molde feminino tem busto à frente do tronco.

## BarTube (v7)
1. Entre numa sala (UNO ou Presidente) com dois navegadores. Clique no computador no canto superior esquerdo da mesa: abre a janela BarTube.
2. Cole um link de vídeo do YouTube e clique em "＋ Fila": o player aparece no canto superior direito nos dois navegadores. Um link inválido mostra erro.
3. No segundo navegador, cole outro link e uma playlist: a fila aparece igual nos dois.
4. Quando o vídeo acaba, o próximo começa sozinho. "Próximo" e "Parar tudo" funcionam em qualquer navegador.
5. Teste: minimizar a janela (botão –, vira 💻), arrastar o player pelo cabeçalho, ⛶ tela cheia, 🔊 mudo (só em quem clicou), ▫ diminuir.
6. Se o som não começar, toque em "▶ Toque para ouvir".
