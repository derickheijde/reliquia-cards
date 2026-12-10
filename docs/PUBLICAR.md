# Como publicar o Bar da Li / UNO — Regras do Bar (Etapa 6)

O jogo é **um único programa Node** que serve o site e o multiplayer juntos. Basta hospedar um serviço web.
Importante: as salas ficam **na memória** do servidor, então use **uma única instância** (não escale para várias).

## 1. Colocar o código no GitHub

1. Crie uma conta em https://github.com (se ainda não tiver) e clique em **New repository**.
   Nome sugerido: `boteco-cards`. Deixe **sem** README/.gitignore/licença (o projeto já tem). Pode ser público ou privado.
2. No terminal, dentro da pasta do projeto (`boteco-uno`):

```bash
git init
git add .
git commit -m "Boteco Cards"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/boteco-cards.git
git push -u origin main
```

   O arquivo `package-lock.json` (criado pelo `npm install`) deve ir junto: ele garante as mesmas versões na hospedagem.
   Já existe `.gitignore` (não sobe `node_modules`, `dist` nem arquivos `.env`).
3. Na aba **Actions** do repositório, a verificação automática (`CI`) roda os testes e o build a cada envio.

## 2. Publicar no Render (opção recomendada, tem plano gratuito)

**Jeito mais fácil (Blueprint):**
1. Em https://render.com, crie a conta e conecte seu GitHub.
2. **New → Blueprint** → escolha o repositório `boteco-cards`. O Render lê o arquivo `render.yaml` e já preenche tudo.
3. Clique em **Apply**. Aguarde o build (alguns minutos). O link público aparece no topo, algo como
   `https://boteco-cards.onrender.com`.

**Jeito manual:** **New → Web Service** → o repositório, e preencha:

| Campo | Valor |
|---|---|
| Runtime | Node |
| Build Command | `npm install && npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/healthz` |
| Variável `NODE_VERSION` | `22.18.0` |

**Avisos do plano gratuito:** o serviço "dorme" após uns 15 min sem acesso e a primeira visita demora cerca de 1 minuto;
reiniciar ou fazer novo deploy **derruba as salas em andamento**.

## 3. Alternativa: Railway

1. https://railway.com → **New Project → Deploy from GitHub repo** → escolha o repositório.
2. O arquivo `railway.json` já define build e start. Em **Settings → Networking → Generate Domain** para ter o link público.
3. Defina a variável `NODE_VERSION=22` se o build reclamar da versão do Node.

## 4. Variáveis de ambiente

| Variável | Padrão | Quando mexer |
|---|---|---|
| `PORT` | definido pela hospedagem | Nunca (Render/Railway já definem) |
| `CORS_ORIGIN` | vazio | Só se o site for servido por **outro domínio** que não o do servidor. Vazio = mesma origem (recomendado) |
| `RATE_LIMIT_MAX` | `30` | Limite de ações por jogador a cada 10 s. Não suba em produção sem motivo |
| `DISCONNECT_REMOVE_MS` | `60000` | Tempo até o anfitrião poder remover um jogador desconectado |
| `CLIENT_DIST` | `packages/client/dist` | Só se mudar a pasta do site compilado |

Nenhum segredo precisa ser configurado: não há banco de dados, chaves nem contas.

## 5. Depois de publicar: checagem rápida

1. Abra `https://SEU-LINK/healthz`: deve aparecer `ok`.
2. Abra o link em dois aparelhos (ou uma janela anônima), crie a sala, entre com o código e jogue uma partida.
3. Feche e reabra a aba no meio da partida: deve voltar para a mesma mão.
4. Siga o roteiro de `docs/TESTES.md` (2 a 6 jogadores).

## 6. Limitações conhecidas em produção

- Salas na memória: reinício = salas perdidas (planos gratuitos também hibernam).
- Uma instância só; sem espectadores; sem contas de usuário.
- Nomes: o lugar é **Bar da Li** e o jogo **UNO — Regras do Bar**. "UNO" é marca registrada: tudo bem entre amigos, mas evite divulgação comercial ampla com esse nome (basta editar `GAME_NAME`).
