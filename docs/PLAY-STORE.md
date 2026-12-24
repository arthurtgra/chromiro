# Chromiro na Play Store

App Android = TWA (Trusted Web Activity): o PWA publicado em GitHub Pages aberto em tela cheia pelo Chrome. Atualizações do jogo continuam saindo pelo site; só muda o app quando mudar ícone, nome ou versão do Android.

## Checklist

- [ ] Conta Google Play Console (dono, US$ 25, verificação de identidade).
- [x] Política de privacidade: https://arthurtgra.github.io/chromiro/privacy.html
- [x] Digital Asset Links: repo `arthurtgra.github.io` serve `/.well-known/assetlinks.json` (opção 1 abaixo), verificado pela API do Google.
- [x] Projeto Android (Bubblewrap) e chave de upload em `L:\chromiro-android` (**fora do repo**; `node build.mjs <versionCode>` gera `out/chromiro-N.aab`). Pacote `io.github.arthurtgra.chromiro`.
- [ ] Acrescentar em `assetlinks.json` a impressão SHA-256 da chave de assinatura do Play (Play Console → Teste e lançamento → Integridade do app), ao lado da chave de upload.
- [ ] Ficha da loja (textos abaixo). Imagens prontas em `L:\chromiro-android\store` (ícone 512, destaque 1024×500, 6 prints 1080×1920).
- [ ] Classificação de conteúdo (questionário IARC), público-alvo, Segurança dos dados (respostas abaixo).
- [ ] Conta pessoal nova: teste fechado com 12 testadores por 14 dias antes de liberar produção.

## Digital Asset Links

O Android só abre o TWA sem barra de endereço se `https://<host>/.well-known/assetlinks.json` existir na **raiz** do host. O site está em `arthurtgra.github.io/chromiro/`, e a raiz `arthurtgra.github.io` só é servida por um repo chamado `arthurtgra.github.io`. Opções:

1. Criar o repo `arthurtgra.github.io` só com `.well-known/assetlinks.json` (e um `index.html` que redireciona para `/chromiro/`).
2. Domínio próprio (ex.: chromiro.app) apontando para o Pages do chromiro; aí `public/.well-known/assetlinks.json` neste repo.

Sem isso o app funciona, mas mostra uma barra de URL no topo.

## Ficha da loja

- **Nome:** Chromiro
- **Descrição curta (≤ 80):** Bend light, mix colors and light every target. A calm neon puzzle.
- **Descrição completa:**

  Chromiro is a minimalist light puzzle. Turn mirrors, split beams with prisms and filters, and mix red, green and blue light to reach every target with the right color.

  • 110+ carefully tuned levels
  • New pieces introduced one at a time: prisms, filters, half mirrors, color mirrors, rails and more
  • A tougher boss level closes every block of ten
  • Hints when you are stuck, undo and reset at any time
  • No ads, no timers, no accounts
  • Works offline

- **Categoria:** Jogos → Quebra-cabeça
- **Tags:** puzzle, logic, light, colors

## Segurança dos dados (respostas)

- Coleta dados? **Sim**: "Atividade no app → Interações no app" (estatísticas por fase) e "Info. e desempenho do app → Diagnóstico" (fps, erros). Nome opcional: "Info. pessoais → Nome" (opcional).
- Compartilha com terceiros? **Não** (PostHog é processador em nome do app).
- Criptografado em trânsito? **Sim** (HTTPS).
- Usuário pode pedir exclusão? **Sim** (issues do GitHub, ver política).
- Anúncios? **Não**. Público-alvo: 13+ (evita exigências do programa Famílias).
