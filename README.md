# expo-utils

`expo-utils` é uma ferramenta CLI completa e biblioteca de utilitários para acelerar o desenvolvimento de projetos Expo/React Native. Com um único comando, você configura todo o ambiente de desenvolvimento, incluindo Firebase, AdMob, Facebook SDK, RevenueCat e muito mais.

## 🚀 O Que Este Projeto Faz

**Automatiza 90% da configuração inicial** de um projeto React Native, incluindo:

✅ **Configuração Completa**: Firebase, AdMob, Facebook SDK, RevenueCat  
✅ **Sistema de Anúncios**: Intersticiais, recompensados e banners com verificação premium automática  
✅ **Internacionalização**: 12 idiomas suportados com detecção automática  
✅ **Utilitários Prontos**: Push notifications, updates OTA, analytics, crashlytics  
✅ **Tela de Avaliação**: Abertura automática da loja para reviews (iOS/Android)  
✅ **Estrutura do Projeto**: Templates pré-configurados com melhores práticas  
✅ **TypeScript Completo**: Tipagem completa e interfaces bem definidas  
✅ **Compatibilidade Moderna**: Expo SDK 57 e 58, Firebase v24–27, React Native 0.86+, Hot Updater v0 e v1

## 🆕 Novidades da v1.4.0

Versão focada em **atribuição que chega de verdade no RevenueCat** e em **enxergar o funil**.

- **Atribuição em duas fases com envio forçado** — o customer deixava de ter atributos quando o usuário comprava no 1º minuto (a atribuição era o último passo de uma fila atrás de 3 prompts). Agora a fase 1 sai no boot e a fase 2 logo após o ATT, cada etapa com timeout.
- **País, estado e cidade no customer** (geo por IP, gratuita, sem chave, ligada por padrão) + idioma, região do aparelho, país da conta da loja, fuso, versão do app.
- **Push recebida *e aberta*** (`push_opened`), com `push_id` para calcular taxa de abertura por notificação.
- **Funil do paywall, do review e do cross-promo** no Analytics; evento `consent_flow` (UMP/ATT/push); user property `rc_status` para quebrar qualquer evento por free × assinante; `user_id` do GA4 = App User ID do RevenueCat.
- **`rc_attribution`**: a prova, em produção, de que os atributos saíram do aparelho — e um watchdog que denuncia `_layout` legado sem `Utils.handleReady`.
- `logUtilsEvent` — logger único, compatível com a tipagem `void` do RNFB 26 (zera os erros de TS que a lib tinha).

Detalhes em [Atribuição do RevenueCat e analytics](#-atribuição-do-revenuecat-e-analytics-v140) e [Push: recebidas e abertas](#-push-recebidas-e-abertas). Catálogo de eventos: `docs/ANALYTICS-EVENTS.md`.

## 🆕 Novidades da v1.1.0

Versão focada em **confiabilidade**, **`app.json` limpo** e **menos configuração manual**.

### 🎯 SKAdNetwork agora é automático

Os ~160 identificadores de SKAdNetwork **não ficam mais no `app.json`**. O config plugin do expo-utils injeta todos no `Info.plist` **durante o prebuild** — seu `app.json` fica limpo e legível.

- `npx expo-utils-install --skadnetwork` **migra** apps existentes (remove os IDs do `app.json` e mantém qualquer ID customizado seu).
- Lista de IDs **corrigida e deduplicada** → **162 networks** únicas (incl. `com.apple.ads`).

### 🧹 Dev-menu limpo no dev build (v1.1.2)

Em **dev build** (DEBUG), o expo-utils agora esconde automaticamente o overlay de onboarding do dev-menu ("This is the developer menu… Continue") **e** o botão flutuante (FAB), injetando flags no boot nativo durante o **prebuild**. Nada atrapalhando testes/screenshots; **inerte em release**. Ligado por padrão; desligue com `["expo-utils", { "skipDevMenuOnboarding": false }]`.

### 📲 Push (FCM) mais confiável no iOS

Corrigido o erro `No APNS token specified before fetching FCM Token`. O expo-utils agora **espera o APNS token chegar** antes de buscar o token FCM e inscrever em tópicos. Em ambientes sem APNS (ex.: simulador) ele pula com segurança, sem floodar erro.

### 🔐 Prompt de ATT no momento certo

O prompt de **App Tracking Transparency** é exibido **só após o primeiro frame**, **só com o app ativo** e, se o iOS descartar o pedido em silêncio, é **pedido de novo no próximo "ficou ativo"** (até 3 vezes por abertura) — sem espera fixa (ver [Ordem de Permissões](#ordem-de-permissões)). Nenhum dado de tracking é coletado antes do consentimento.

### 🗂️ Diálogos na abertura: UMP, ATT e notificação

Por padrão a lib mostra, logo depois da 1ª tela, o consentimento do UMP (só na Europa, no Reino Unido e em estados regulados dos EUA), o alerta do ATT (iOS) e o pedido de permissão de notificação, nessa ordem e um por vez. Cada um pode sair da abertura para o app mostrar quando quiser (onboarding, pré-diálogo):

| Opção | Diálogo | Para pedir depois |
|-------|---------|-------------------|
| `umpDialogOnOpen` | consentimento do UMP | `Utils.requestUmpConsent()` |
| `attDialogOnOpen` | alerta do ATT | `Utils.requestAttPermission()` |
| `pushDialogOnOpen` | permissão de notificação | `Utils.requestPushPermission()` ou, para o formato sair do Remote Config, [`askForPushPermission()`](#-pedido-de-notificação) |

Padrão `true` (como sempre foi). As funções passam pela mesma trava de permissão (um diálogo por vez), esperam o formulário do UMP fechar se ele estiver aberto (e a notificação espera o ATT em andamento), contam no `consent_flow` (UMP ainda não pedido sai como `not_asked`) e podem ser chamadas mais de uma vez (o ATT não é pedido de novo na mesma abertura; se o iOS descartar o pedido, o `requestAttPermission` volta em até 60 s com o app ativo). Com `umpDialogOnOpen: false`, chamar o `requestUmpConsent` antes do ATT e dos anúncios é responsabilidade do app. Com `attDialogOnOpen: false`, o FB e a atribuição sobem sem o IDFA e são atualizados quando a pessoa responde. O formato antigo (`Utils.prepare(..., false)` e a prop `fcmTrackingAllowed`) continua valendo como `pushDialogOnOpen: false`.

```tsx
// Com o ExpoUtilsLayout:
<ExpoUtilsLayout appConfig={appConfig} appStrings={appStrings} attDialogOnOpen={false} pushDialogOnOpen={false}>
    <Stack />
</ExpoUtilsLayout>

// Com _layout próprio:
await Utils.prepare(setAppIsReady, appConfig, appStrings, {attDialogOnOpen: false, pushDialogOnOpen: false});

// No onboarding:
await Utils.requestPushPermission();
await Utils.requestAttPermission();
```

**Ordem dos diálogos e pedidos do app depois deles.** Mais duas opções, no mesmo 4º argumento do `Utils.prepare` e nas props do `ExpoUtilsLayout`:

| Opção | O que faz | Padrão |
|-------|-----------|--------|
| `dialogOrder` | Ordem dos diálogos da lib, um por vez: cada um espera os que vêm antes dele (o formulário do UMP, a resposta de verdade do ATT e da notificação de antes dele, também depois do limite de 20 s de cada um). Valor inválido ou repetido é ignorado; o que faltar entra depois, na ordem padrão. Os `*DialogOnOpen: false` continuam tirando o diálogo da abertura, em qualquer ordem. | `["ump", "att", "push"]` (a de sempre) |
| `appDialogsAfterOpen` | Os pedidos do próprio app pela trava da lib (`Utils.withPermissionPrompt`: localização etc.) esperam os diálogos da abertura e só então entram na trava: o fim da cadeia (com o formulário do UMP, a resposta dele) e a resposta de verdade do ATT e da notificação que ela pediu (detalhes em "Limites", abaixo). Sem diálogo pendente, sai no fim da cadeia, que também espera o UMP sem nada na tela, inclusive da 2ª abertura em diante: com o UMP depois de outro diálogo, a consulta dele à internet (em geral menos de 1 s; presa, até 20 s); com o UMP em 1º, a consulta e o initialize do SDK de anúncios. Não vale para `requestUmpConsent`, `requestAttPermission` e `requestPushPermission`. | `false` (quem pede primeiro vai primeiro) |

```tsx
// Apps de eleição: ATT, notificação, UMP e só então a localização da Início.
<ExpoUtilsLayout appConfig={appConfig} appStrings={appStrings} dialogOrder={["att", "push", "ump"]} appDialogsAfterOpen>
    <Stack />
</ExpoUtilsLayout>

// Com _layout próprio:
await Utils.prepare(setAppIsReady, appConfig, appStrings, {dialogOrder: ["att", "push", "ump"], appDialogsAfterOpen: true});

// Na tela, o pedido continua pela trava da lib, que segura até o fim dos diálogos da abertura:
const {status} = await Utils.withPermissionPrompt(() => Location.requestForegroundPermissionsAsync());
```

- **No Brasil o UMP não aparece.** A consulta dele à internet (rápida, sem nada na tela; diz se há formulário) sai no começo da abertura em qualquer ordem e, sem formulário, o SDK de anúncios inicializa logo depois dela, como sempre. Com `["att", "push", "ump"]` a pessoa vê no iPhone ATT → notificação → localização e no Android notificação → localização. Em qualquer ordem, com o UMP na abertura, o fim do consentimento da abertura (`whenConsentFlowDone`, que segura a pré-carga do 1º intersticial e do app open e o promo) vem depois do initialize do SDK, como na ordem padrão (com mediação, o Google manda esperar o initialize antes de carregar anúncio), e nunca espera a notificação: no iPhone sai na resposta do ATT (ou no limite de 20 s dele), no Android logo depois do initialize. Com o UMP depois de outro diálogo, a cadeia, os diálogos e a localização não esperam o initialize. Com `umpDialogOnOpen: false`, o initialize só sai no `requestUmpConsent` do app; com `ads_wait_consent_enabled` ligada, os anúncios liberados na resposta dele saem junto com o initialize, sem esperar ele voltar (medido no Android).
- **Na Europa, no Reino Unido e nos estados regulados dos EUA, o formulário do UMP vem na posição dada**, pela mesma trava dos outros diálogos. Com o UMP depois de outro diálogo, ele só aparece depois da resposta de verdade do ATT e da notificação que a abertura pediu antes dele, com ou sem `appDialogsAfterOpen`, também quando eles passam do limite de 20 s da cadeia: ATT respondido aos 25 s → notificação → formulário → localização; no iOS 27, ATT ou notificação deixados mais de 60 s na tela → o formulário espera a resposta, sem sair por cima. O SDK de anúncios inicializa depois da resposta dele, ou 20 s depois de ele aparecer (na ordem padrão, os 20 s contam do começo); o fim do consentimento vem depois disso. Ele segura a trava até a resposta (limite de segurança de 3 min, contado só com o app aberto). Da hora em que a consulta diz que há formulário até ele terminar, também enquanto ele espera a vez dele, o anúncio de abertura não aparece numa volta ao app (exceção em "O que ainda sobra"), e o 1º app open da pré-carga (`appopen_preload_enabled`) espera o fim do consentimento, como o 1º intersticial: a resposta dele, ou 20 s depois de ele aparecer, e o initialize, sem o teto de 2 min. O Google recomenda o formulário antes do ATT: com o UMP depois, essa escolha é do app.
- Com o UMP em 1º (o padrão) nada muda: consulta, formulário e initialize vêm antes do próximo diálogo. `requestAttPermission` e `requestPushPermission` continuam esperando o que estiver na tela antes deles; o formulário só conta a partir da vez dele.
- Limites: cada diálogo segura a cadeia (FB, atribuição, TikTok, aviso de atualização) no máximo 20 s, mas a ordem não para aí. Com o UMP depois de outro diálogo, o formulário espera a resposta de verdade do ATT e da notificação de antes dele, e a cadeia espera o formulário (a resposta, ou 20 s depois de ele aparecer): na Europa, TikTok, link-in-bio, o aviso de atualização e o `consent_flow` saem depois dele. O atraso é o tempo em que ATT e notificação ficam na tela, mais o do formulário (até 20 s), sem teto enquanto um alerta deixa o app `inactive` (iOS 26) ou pausado (Android) e enquanto o app está em segundo plano; com o app ativo (iOS 27), vale o prazo abaixo. Medido com `["att", "push", "ump"]`: notificação 5 min na tela no iOS 26 → 306 s (ATT 1 s, formulário 5 s); resposta da notificação que não volta no iOS 27 → 125 s (ATT 2 s, notificação 2 s, formulário 3 s); ATT descartado sem nenhum "ficou ativo" → 203 s (formulário 3 s). No Brasil, sem formulário, nada muda. Com `appDialogsAfterOpen`, o pedido do app espera também a resposta de verdade do ATT e da notificação da abertura, e depois o formulário, também depois dos 20 s e também quando é feito depois do fim da cadeia: ATT respondido aos 25 s → notificação → (formulário →) localização; no iOS 27 (o alerta não tira o app de `active`), alerta aberto além do limite da trava (60 s) → a localização espera a resposta, sem sair por cima dele; ATT descartado pelo iOS → a localização espera a nova tentativa, que sai no próximo "ficou ativo" (ou o prazo abaixo). O formulário segura a trava até a resposta, e a localização sai depois dele, também quando ele passa dos 20 s.
- Nada fica preso: essas esperas têm um prazo só, para o formulário e para todos os pedidos: 3 min com o app ativo (com o alerta deixando o app `inactive`, como no iOS 26, ou pausando o app, como no Android, ele não corre), contados de quando o formulário passa a esperar a vez dele (a cadeia chegou no passo do UMP e a consulta disse que há formulário) ou, sem formulário, do fim da cadeia. Os limites não somam, com uma exceção (já existia na a9eb0bd): com a cadeia parada por premium sem resposta depois do ATT (ordem com o ATT antes do UMP, como a dos apps de eleição) e esse ATT também sem resposta (descartado, sem nenhum "ficou ativo"), a localização sai aos ~360 s, os 3 min da cadeia parada e mais os 3 min do prazo, que só começa aí. Com o initialize sem resposta isso não acontece: na ordem padrão a cadeia para antes do ATT, e com o UMP depois de outro diálogo ela não espera o initialize. ATT descartado pelo iOS e a pessoa sem sair do app, sem nenhum "ficou ativo": na Europa, o formulário aparece no prazo (aos 200 s, com a cadeia no passo do UMP aos 20 s) e a localização logo depois da resposta dele; no Brasil, a localização pedida na abertura e um toque do app aos 60 s saem no prazo, aos 200 s com o fim da cadeia aos 20 s, um por vez. Depois do prazo, o que ficou sem resposta não segura mais nada e o pedido sai na hora. A notificação cuja resposta não volta (iOS 27: o RNFB lê o `getNotificationSettings` depois dela) segura no máximo 60 s depois do limite da trava, em qualquer abertura (no iPhone a lib pede sem ler antes: com tudo já respondido, a localização sai aos 120 s; na Europa, na 1ª abertura, o formulário também espera isso); e o pedido de notificação que volta perdido sem diálogo na tela (Android com a notificação negada para sempre) não segura nada. O formulário deixado sem resposta solta a trava 3 min (com o app ativo) depois de aparecer: com o ATT descartado sem nenhum "ficou ativo", a localização sai aos 380 s. Sem o `handleReady`, os pedidos do app saem junto com o aviso de 30 s; com a cadeia parada (premium ou initialize sem resposta), em 3 min.
- O que ainda sobra: no iOS 27, alerta ainda na tela quando a espera acaba → o próximo aparece por cima dele (a localização; na Europa, com o UMP depois de outro diálogo, o formulário, e a localização depois dele). Para o ATT, isso é no prazo (3 min). Para a notificação, a espera acaba no que vier primeiro, o prazo ou 2 min depois do pedido dela, mas nunca antes de 60 s (o limite da trava): ATT respondido aos 150 s → notificação aos 150 s → localização (ou formulário) aos 210 s, por cima dela. Na Europa, com o UMP depois de outro diálogo: a consulta que volta com formulário mais de 20 s depois de a cadeia chegar no passo do UMP (rede lenta) deixa a cadeia seguir sem o UMP (`ump: timeout`, o SDK de anúncios inicializa) e o formulário aparece quando ela volta, talvez depois da localização; e o anúncio de abertura que começou a carregar numa volta ao app antes de a consulta voltar aparece por cima do formulário quando termina de carregar (a consulta costuma levar menos de 1 s). Ainda na Europa com o UMP depois de outro diálogo, o formulário que espera muito pela vez dele (iOS 27 com a resposta da notificação que não volta, ATT descartado sem nenhum "ficou ativo") deixa a pessoa usar o app nesse meio-tempo: ela pode ver intersticial antes do formulário, e o formulário pode abrir por cima de um intersticial na tela. Com `ads_wait_consent_enabled`, um `showInterstitial` por vez espera até 10 s e segue sem anúncio; os que chegam nesse meio-tempo seguem na hora, sem anúncio. No Android sem o `react-native-applifecycle`, o próprio diálogo da notificação conta como volta ao app: no Brasil com `appDialogsAfterOpen`, o anúncio de abertura pode aparecer por cima da localização. Com o UMP depois de outro diálogo, não chame o `requestUmpConsent` antes do `handleReady`: o formulário dele sai fora da trava e o ATT e a notificação da cadeia aparecem por cima. E a nova tentativa de um pedido perdido sai depois da localização (e do formulário) quando passa do prazo (ATT descartado sem nenhum "ficou ativo" em 3 min) ou quando é de notificação que voltou perdida sem diálogo (no Android a lib não separa "cancelado pelo sistema" de "negado para sempre", e esperar atrasaria a localização em toda abertura de quem negou).
- Com `ads_wait_consent_enabled`, o anúncio continua esperando a resposta do UMP e, no iPhone, a do ATT: no Brasil sai logo depois da resposta do ATT; na Europa, depois do formulário.

**App open ao abrir o app.** No mesmo 4º argumento e nas props do `ExpoUtilsLayout`, `appOpenOnLaunch` (padrão `false`) mostra um app open sobre o splash, antes do primeiro diálogo: [App open ao abrir o app](#app-open-ao-abrir-o-app).

### 🧩 `_layout` mais enxuto (opcional)

Novo `<ExpoUtilsLayout>` encapsula todo o boot (prepare → ATT → overlays) e expõe um callback `onReady` pro seu código pós-boot. O template explícito continua sendo o default, pra quem quer controle total.

### 🔤 Plugins organizados

Novo flag `--sort-plugins` ordena o array `plugins` do `app.json` (plugins simples primeiro, depois os com configuração). Roda **automaticamente** no `--config` e `--new`.

### 📦 Outras melhorias

- **`eas-build-cache-provider`** agora é dependência obrigatória — cache de build EAS pronto de fábrica.
- Vídeo promocional migrado de `expo-av` → **`expo-video`**.
- **Android**: solicita `POST_NOTIFICATIONS` junto com o request de push.
- **Zero `require()` em runtime** (imports estáticos) + tipos globais (`global.remoteConfigUtils`, etc.) vindos do próprio pacote.

> **Target**: Expo SDK 57 / React Native 0.86. `Info.plist` injeta SKAdNetwork, ATT, push e frameworks estáticos via config plugin.

## 📦 Instalação Rápida

### Novo Projeto (Recomendado)

```bash
# 1. Criar projeto Expo (SDK 57)
bunx create-expo-app@latest MeuApp --template default@sdk-57
cd MeuApp

# 2. Instalar expo-utils
bun add github:Pixel-Logic-Apps/expo-utils

# 3. Configurar tudo automaticamente
bunx expo-utils-install --new
```

> **Outros package managers**: O CLI detecta automaticamente o package manager do projeto via lockfile (bun.lock, yarn.lock, pnpm-lock.yaml, package-lock.json). Se nenhum lockfile for encontrado, o default é **bun**. Exemplo com npm:
>
> ```bash
> npx create-expo-app@latest MeuApp --template default@sdk-57 && cd MeuApp
> npm install github:Pixel-Logic-Apps/expo-utils
> npx expo-utils-install --new
> ```

### Configurar Firebase Remote Config

Desde a 1.5.0 a config fica num parâmetro só do Remote Config, **`settings`**, com um valor por plataforma e dois blocos:

```json
{
  "utils":   { "is_ads_enabled": true },
  "screens": { "cross_promo": { "enabled": false } }
}
```

| Bloco | Global no app | O que é |
|---|---|---|
| `utils` | `global.remoteConfigUtils` | o que a lib lê (`RemoteConfigUtilsType`) |
| `screens` | `global.remoteConfigScreens` | o que só o app lê (estrutura livre; `cross_promo` obrigatório) |
| os dois | `global.remoteConfigs` | os dois juntos; em conflito vale o `utils` |

#### Remote Config na abertura e na volta ao app

O app só aparece com a config da rede daquela abertura. A busca sai junto com a checagem de OTA: o `initHotUpdater` (que
os layouts chamam antes do `prepare`) já dispara o Remote Config, e o `ExpoUtilsLayout` dispara também a consulta da
loja (`Utils.startBootRequests`); o `prepare` usa as mesmas buscas.

#### Remote Config na volta ao app

A config é a da abertura e só muda escondida (`resume_config` no bloco `utils`):

- `"off"` (padrão): nada muda até fechar o app.
- `"on_leave"`: ao sair do app, a lib busca a config. Se mudou e a pessoa segue fora, troca os globais e as telas
  remontam escondidas: ela volta na mesma rota, já com a config nova (a tela perde a rolagem e recarrega os dados). Se
  ela voltar antes de a busca terminar, nada muda na frente dela: vale na próxima saída. No iOS a config buscada sempre
  vale no começo da saída seguinte (lá o JS para logo depois do background, e a busca pode terminar já com a pessoa no
  app). Busca que falha não muda nada; no máximo uma busca a cada 30s. O veredito da trava da loja continua; o anúncio
  só muda se o `is_ads_enabled` mudou, e religar só vale se o UMP e o `initialize` da sessão já rodaram (senão, na
  próxima abertura).

Para ler a config nova sem trocar a da sessão (as datas de um calendário na volta ao app ou no toque de um aviso,
por exemplo), use `fetchRemoteConfig()` (1.5.15+): devolve `{utils, screens}` buscados agora, ou `null` se a busca
falhar, e não mexe nos globais nem nos anúncios. O app decide o que usar dela.

Quem liga é o layout: o `ExpoUtilsLayout` já remonta o que está dentro dele; layout próprio usa o hook como `key` do
navegador (sem o hook, o `on_leave` não troca nada):

```tsx
import {useConfigVersion} from "expo-utils/utils/use-config-version";

const configVersion = useConfigVersion();
return <Stack key={configVersion} />;
```

No Android precisa do `react-native-applifecycle` no app (sem ele o AppState vira `background` em todo diálogo de
permissão, anúncio e compra): sem o módulo, fica `off`. Antes de ligar num app, confira o que roda de novo ao remontar
(intersticial ao focar a tela, contagens, telas de edição com câmera/galeria, pedidos de permissão ao montar).

O jeito normal de editar e publicar é o pldev: `.pldev/.firebaserc/rc-config-{ios,android}.json` (`{utils, screens}`) e
`pldev firebase rc push`. O pldev cria o `settings` com a condição `app.version >= V` e, enquanto houver build antigo
nas lojas, publica também os parâmetros `utils` e `screens`. Sem o `settings` no formato de blocos, a lib lê os
parâmetros `utils` e `screens` (o modelo até a 1.4). Plano: [`docs/PLANO-SETTINGS.md`](docs/PLANO-SETTINGS.md).

**Bloco `utils`** — configurações do expo-utils (tipado como `RemoteConfigUtilsType`):

```json
{
  "is_ads_enabled": true,
  "min_version": 0,
  "ios_app_id": "",
  "review_type": "popup",
  "review_type_delay": 0,
  "review_show_delay": 0,
  "review_style": "bottomsheet",
  "repeat_ads_count": 3,
  "ad_blocklist": [],
  "promotional": {
    "enabled": false,
    "type": "bottom-sheet",
    "icon": "",
    "name": "",
    "description": "",
    "buttonText": "",
    "gradientColors": ["#22C55E", "#16A34A"],
    "primaryColor": "#22C55E",
    "storeUrl": ""
  },
  "tiktokads": {
    "token": "",
    "appid": "",
    "tkappid": "",
    "isdebug": false
  },
  "clarity_id": "",
  "trends_tracking_url": "",
}
```

> **Nota:** `rckey` (chave RevenueCat) e `adUnits` (unit IDs do AdMob) **NÃO** ficam no Remote Config. Eles são definidos localmente via `AppStrings` (veja seção [AppStrings e AdUnits](#-appstrings-e-adunits)).

**Bloco `screens`** — configurações de telas do app (tipo `any`, estrutura livre):

```json
{
  "home": {
    "banner_url": "https://...",
    "show_carousel": true
  },
  "onboarding": {
    "enabled": true,
    "steps": 3
  },
  "paywall": {
    "selected_product": "com.appid.eyeidentifier.weekly",
    "close_button_delay": 15000,
    "disclaimer_text": "",
    "primary_button_text": "➡️ %{start_free_trial}",
    "list_of_products": [
      {
        "id": "com.appid.eyeidentifier.weekly",
        "price_string": "${priceString}",
        "period_string": "%{string_week}",
        "price_info": "${priceString}/Week",
        "discount_info": "",
        "discount_percentage": "",
        "most_popular": false
      },
      {
        "id": "com.appid.eyeidentifier.annual",
        "price_string": "${priceString}",
        "period_string": "%{string_year}",
        "price_info": "",
        "discount_info": "79% OFF",
        "discount_percentage": "",
        "most_popular": true
      }
    ],
    "extras": {
      "show_arrow": false
    }
  }
}
```

> O bloco `screens` é opcional. Sua estrutura é livre e acessada via `global.remoteConfigScreens`.

### Paywall headless

O `expo-utils` também expõe um controlador de paywall que automatiza a parte repetitiva: ler `global.remoteConfigScreens.paywall`, carregar produtos do RevenueCat, respeitar ordem/seleção do Remote Config, comprar, restaurar e marcar `@isPremium`. Ele não renderiza UI; cada app continua usando seus próprios cards, imagens, textos e botões.

```tsx
import {router} from "expo-router";
import {usePaywall} from "expo-utils";

export default function PaywallScreen() {
    const paywall = usePaywall({
        t,
        productSource: "auto",
        onPurchaseSuccess: () => router.back(),
        onRestoreSuccess: () => router.back(),
    });

    return (
        <>
            {paywall.items.map((item) => (
                <PlanCard
                    key={item.id}
                    title={item.title}
                    price={item.billedPrice}
                    badge={item.badge}
                    selected={paywall.selectedProductId === item.id}
                    onPress={() => paywall.select(item.id)}
                />
            ))}

            <PrimaryButton
                disabled={!paywall.selectedItem || paywall.loading || paywall.purchasing}
                loading={paywall.purchasing}
                onPress={paywall.purchaseSelected}>
                {paywall.getButtonText()}
            </PrimaryButton>

            <TextButton onPress={paywall.restore}>Restore purchases</TextButton>
        </>
    );
}
```

Para uso sem hook, use `new PaywallController({t})` ou os métodos estáticos de `PaywallUtils`.

**Descrição dos campos:**

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `is_ads_enabled` | boolean | Habilita/desabilita anúncios globalmente |
| `min_version` | number | Versão mínima obrigatória (ex: 100 = 1.0.0) |
| `ios_app_id` | string | App ID do iOS (fallback se busca automática falhar) |
| `review_type` | string | Modo de review: `"store-review"`, `"popup"`, `"popup-store"`, `"popup-always"`, `"popup-store-always"` ou `"dialog"`. `popup-store` (1.5.10+): o "Avaliar agora" do popup abre a loja (Android: a Play na tela inicial, com o tutorial animado da Play no card; iOS: App Store em "Escrever avaliação"). `-always` (1.5.11+): o popup aparece de novo a cada `askForReview` para quem já avaliou; nos outros tipos essa pessoa recebe o pedido nativo (1.5.11+; antes, nada). Lib anterior trata valor desconhecido como `dialog` |
| `review_type_delay` | number | ms até habilitar botão "Agora não" no popup de review (ex: 3000 = 3s) |
| `review_show_delay` | number | ms antes do review **aparecer** (usado por `askForReview` se `showDelay` não for passado) |
| `review_style` | string | layout do popup: `"bottomsheet"` (padrão, card embaixo) \| `"formsheet"` (sheet 100% largura sem raio, metade da tela, X + 1 botão) \| `"centered"` (card no meio, botões empilhados) \| `"fullscreen"` (tela cheia, X + 1 botão no rodapé). Override local: prop `variant` |
| `push_prompt` | object | Pedido de notificação (1.5.16+): `type` (`"native"`, padrão, ou um convite do app: `"notification"`, `"bottomsheet"`, `"fullscreen"`, `"dialog"`, `"dialog-text"`), textos, imagem, cores, "Agora não" e quando aparece. Ver [Pedido de notificação](#-pedido-de-notificação) |
| `debug_screen_enabled` | boolean | A [tela de debug](#-tela-de-debug-1170), que abre com 5 toques na versão do app e a senha. Padrão `true`; `false` = os toques não fazem nada |
| `debug_screen_password_md5` | string | Troca a senha da tela de debug: `md5("expo-utils:" + senha)`. Sem ele, a senha padrão da lib |
| `repeat_ads_count` | number | Quantidade de ações antes de mostrar anúncio |
| `ad_blocklist` | string[] | Lista de placement IDs bloqueados |
| `taichi_events` | string[] | Nomes Taichi habilitados: ausente = todos os 60; `[]` = sem emissões; lista = apenas os nomes indicados. A soma é mantida. |
| `appopen_preload_enabled` | boolean | Pré-carga do app open: guarda um anúncio pronto (o 1º depois do UMP/ATT, os outros a cada fechamento) e mostra na volta sem esperar. Padrão `false` = carrega na volta ([detalhes](#app-open-volta-ao-app-e-pré-carga)) |
| `interstitial_preload_enabled` | boolean | Pré-carga do intersticial: o 1º da sessão fica pronto quando o fluxo de consentimento da abertura termina (UMP e ATT; fora da Europa o UMP responde na hora) e, a cada fechamento, o próximo. Padrão `false` = carrega na chamada |
| `appopen_preload_max_age_minutes` | number | Validade do app open pronto; mais velho é descartado e carrega de novo. Padrão `240` (o prazo do Google) |
| `interstitial_preload_max_age_minutes` | number | Validade do intersticial pronto. Padrão `60` (o da react-native-google-mobile-ads) |
| `ad_preload_error_pause_seconds` | number | Segundos sem nova pré-carga depois de um erro de carga, medidos pela hora (sem timer). Padrão `0` |
| `resume_config` | string | Config na volta ao app: `"off"` (padrão: nada muda até fechar o app) ou `"on_leave"` (busca ao sair e, se mudou, aplica com a pessoa fora e as telas remontam) ([detalhes](#remote-config-na-volta-ao-app)) |
| `ad_load_max_wait_seconds` | number | Espera máxima quando o app open ou o intersticial carrega na hora de mostrar: passou, o app segue sem anúncio e o que chegar depois não aparece. Padrão `0` = sem limite |
| `appopen_on_launch_enabled` | boolean | App open ao abrir o app do zero, sobre o splash. Com valor, vence o `appOpenOnLaunch` do app (liga ou desliga); sem valor, vale a opção do app, que por padrão é desligada ([detalhes](#app-open-ao-abrir-o-app)) |
| `appopen_on_launch_max_wait_seconds` | number | Segundos, no máximo, que o app espera o app open da abertura antes de aparecer. Padrão `4`, teto `10`; `0` = não mostra na abertura |
| `banner_size` | string | Tamanho do `BannerAdComponent`: `"standard"` ou `"large"`. Com valor válido, vence a prop `size`; sem valor, vale a prop, que por padrão é `standard` ([alturas](#banneradcomponent)) |
| `banner_collapsible_enabled` | boolean | Banner que abre grande por cima da tela e a pessoa minimiza na seta (recolhível). Padrão `true`; `false` = banner comum, do mesmo tamanho |
| `banner_collapsible_min_interval_seconds` | number | Segundos, no mínimo, entre dois pedidos de banner recolhível, somando todos os banners do app; dentro do intervalo sai o banner comum. Padrão `0` = sem intervalo |
| `ads_wait_consent_enabled` | boolean | Anúncio só depois do consentimento da abertura: banner, intersticial, rewarded e app open (e as pré-cargas) esperam a resposta do UMP (se ele negar, a sessão fica sem anúncio) e, no iPhone, a do ATT (o pedido já sai com o IDFA de quem permitiu). Intersticial e rewarded pedidos antes disso esperam até 10 s; passou (ou o UMP negou), o intersticial segue sem anúncio e o rewarded devolve `false` (sem recompensa). Só um pedido de cada formato espera e, quando o consentimento chega, segura o formato até o anúncio dele terminar (no máximo 1 min): os que chegam nesse meio seguem na hora, sem anúncio, como depois dos 10 s. Limites de segurança, com o app fora do segundo plano: 1 min para o pedido de rede do UMP (o formulário na tela espera a pessoa, sem limite), 1 min depois de o alerta do ATT aparecer e 3 min se o alerta não chegar a sair (inclusive com `attDialogOnOpen: false` e o app sem pedir). Com `umpDialogOnOpen: false`, os anúncios esperam o `requestUmpConsent` do app, sem limite. Anúncio do próprio app: `await whenAdsConsentReady()` (de `expo-utils/utils/Utils`; espera também o Remote Config da abertura) antes de carregar; no 1º render, `isAdsConsentReady(true)`. Padrão `false` = como antes (o banner já na primeira tela) |
| `promotional` | object | Configuração de conteúdo promocional (veja seção dedicada) |
| `tiktokads` | object | Configurações do TikTok Ads SDK (`token`, `appid`, `tkappid`, `isdebug`) |
| `clarity_id` | string | Project ID do Microsoft Clarity |
| `trends_tracking_url` | string | URL do Trendings Tracker (fallback: `https://trendings.app/api`) |

### Projeto Existente

```bash
npm install github:Pixel-Logic-Apps/expo-utils
npx expo-utils-install
```

## 🛠️ Comandos CLI Disponíveis

### Comando Principal

```bash
npx expo-utils-install --new
```

**Executa configuração completa para novos projetos** (com confirmação para mudanças destrutivas). No reset do app (atrás do prompt `Y/n`), limpa `assets/images/` por **allowlist** — mantém só `icon.png`, `splash-icon.png` e os `android-icon-{background,foreground,monochrome}.png`, remove o resto (`react-logo*`, `favicon`, `expo-badge*`, `expo-logo`…) e **preserva subpastas** como `tabIcons/`; também apaga a pasta quebrada `assets/expo.icon/`.

### Comandos Individuais

| Comando                   | Descrição                                       |
| ------------------------- | ----------------------------------------------- |
| `npx expo-utils-install`  | Instala apenas dependências faltantes           |
| `--config`                | Adiciona plugins padrão ao app.json (AdMob, Facebook, splash screen, `expo-navigation-bar`, expo-utils) |
| `--firebase-placeholders` | Cria arquivos Firebase placeholder              |
| `--layout`                | Substitui \_layout.tsx por template configurado |
| `--srcapp`                | Move pasta app para src/app                     |
| `--languages`             | Cria pasta languages com traduções + purpose strings de privacidade localizadas (Photo/Camera) por idioma; mescla em arquivos já existentes |
| `--skadnetwork`           | Remove SKAdNetworkItems do app.json (agora injetados no Info.plist pelo config plugin no prebuild; mantém IDs customizados) |
| `--constants`             | Cria pasta constants com Strings.ts template    |
| `--eas-config`            | Configura eas.json, EAS build cache, remove updates block |
| `--tracking-permission`   | Adiciona permissão de rastreamento iOS          |
| `--fix-ios-build`         | `expo-build-properties` pela versão do RNFirebase do app: v24–26 → `useFrameworks: "static"` com os RNFB* no `forceStaticLinking`; v27+ → `useFrameworks: "dynamic"`, `forceStaticLinking` só com `RNGoogleMobileAds` e `react-native-fbsdk-next` e `android.kotlinVersion: "2.4.20"`. Deduplica arrays do `infoPlist` (ex.: `UIBackgroundModes`) |
| `--expo-icon`             | Remove `ios.icon` quebrado (ex.: `./assets/expo.icon` deletado) que derruba o `actool` no prebuild; só com `icon` raiz válido de fallback. Roda também no `--new` |
| `--gitignore`             | Atualiza .gitignore com ios/, android/, bun.lock |
| `--hot-updater`           | Configura o Hot Updater **v0** (padrão; babel, .env, deps `>=0.35.3 <1`, plugin `@hot-updater/react-native`). Se o app já declara a 1.x, configura o v1 (v0 sem teto que resolveu a 1.x por acidente continua v0, com teto) |
| `--hot-updater-v1`        | Configura o Hot Updater **v1** (1.1.3+): deps `>=1.1.3 <2`, plugin `@hot-updater/expo` no lugar do outro, chaves do v1 no `.env.hotupdater` e `hotUpdaterApiKey` no `Strings.ts` |
| `--sort-plugins`          | Ordena os plugins do app.json (strings primeiro, depois os com config) |
| `--pin-deps`              | Fixa todas as deps do `package.json` em versão exata (remove `^`/`~`/`>=`, usa a versão instalada). Preserva git/GitHub/`file:`/tarball. Roda também no `--new` |
| `--policy-checks`         | Sincroniza `.claude/POLICY-CHECKS.md` (regras de review que já derrubaram build). Arquivo **gerado**: sobrescreve a cópia local. Se o `AGENTS.md` do app não citar o arquivo, adiciona um ponteiro no fim. Roda também no `--new` |

## 📱 Configuração do Projeto

### 1. Template \_layout.tsx

O `expo-utils` fornece um template completo para `_layout.tsx` (`templates/RootLayout.tsx`, copiado pelo `--layout`/`--new`). O núcleo:

```typescript
import Utils, {initHotUpdater, expoUtilsWarn} from "expo-utils/utils/Utils";
import {setupAppOpenListener} from "expo-utils/utils/appopen-ads";
import appConfig from "../../app.json";
import appStrings from "../constants/Strings";

useEffect(() => {
    (async () => {
        try {
            // OTA: v0 com a URL …/api/check-update; v1 com a raiz do Worker v1 + a chave de cliente
            await initHotUpdater(appStrings.hotUpdaterUrl, {apiKey: appStrings.hotUpdaterApiKey});
            await Utils.prepare(setAppIsReady, appConfig, appStrings);
            setupAppOpenListener();
            showPromoModal();
        } catch (e) {
            expoUtilsWarn("RootLayout boot:", e);
            setAppIsReady(true);
        }
    })();
    return AskForReviewEvents.onShowPopup(() => setShowReviewOverlay(true));
}, []);
// …e no JSX, depois das telas: <View onLayout={Utils.handleReady} /> (dispara UMP/ATT/push/atribuição)
```

Mais simples: envolva as telas com `<ExpoUtilsLayout appConfig={appConfig} appStrings={appStrings}>`, que faz tudo isso (veja o fim do template). **Não use `HotUpdater.wrap`**: no Hot Updater v1 ele nem existe no `HotUpdater` (só na instância) e o app quebra ao abrir.

### 2. Função Utils.prepare()

A função principal que inicializa tudo automaticamente:

```typescript
Utils.prepare(
    setAppIsReady,        // Callback quando app estiver pronto
    appConfig,            // Configuração do app (app.json)
    appStrings,           // AppStrings com rckey e adUnits (opcional)
    requestPermissions    // Solicitar permissões ATT/Push no início (default: true)
);
```

**Parâmetros:**

| Parâmetro | Tipo | Default | Descrição |
|-----------|------|---------|-----------|
| `setAppIsReady` | `(ready: boolean) => void` | - | Callback chamado quando inicialização termina |
| `appConfig` | `any` | `undefined` | Configuração do app.json |
| `appStrings` | `AppStrings` | `undefined` | Objeto com `rckey` (chave RevenueCat) e `adUnits` (unit IDs do AdMob) |
| `requestPermissions` | `boolean` | `true` | Se deve solicitar permissões ATT e Push no início |

**Exemplo sem solicitar permissões no início:**
```typescript
// Útil quando você quer controlar quando mostrar os diálogos
Utils.prepare(setAppIsReady, appConfig, AppStrings, false);
```

**O que a função prepare() faz automaticamente:**

✅ Solicita permissões de rastreamento iOS (ATT)
✅ Solicita permissão de Push Notifications
✅ Carrega configurações remotas do Firebase
✅ Verifica e aplica atualizações OTA (HotUpdater)
✅ Valida versão mínima obrigatória
✅ Configura RevenueCat com chave do AppStrings local
✅ Inicializa Facebook SDK
✅ Inicializa TikTok Ads SDK
✅ Configura Microsoft Clarity analytics
✅ Atribuição do RevenueCat em duas fases, com envio forçado (ver [Atribuição e analytics](#-atribuição-do-revenuecat-e-analytics-v140))
✅ Gerencia tópicos FCM pelo estado da assinatura (trial, trial cancelado, falha na renovação…) e pelos marcos iniciou trial / converteu
✅ Configura push notifications e inscreve em tópicos
✅ Rastreia push **recebida e aberta** via custom analytics events (`push_received`, `push_received_bg`, `push_opened`)
✅ Habilita export de métricas de entrega para BigQuery (Android)

> ⚠️ **ATT, UMP, permissão de push, Facebook, TikTok e a fase 2 da atribuição NÃO rodam dentro do `prepare()`** —
> rodam depois do primeiro frame, disparados pelo `Utils.handleReady` (o `<View onLayout={Utils.handleReady} />`
> que o `ExpoUtilsLayout` e o template `RootLayout.tsx` já renderizam). O `handleReady` esconde o splash e dispara essa
> cadeia na hora, sem espera fixa (até a 1.5.6: 3s a mais no splash e 2s até a cadeia; ver
> [Ordem de Permissões](#ordem-de-permissões)). Um `_layout.tsx` legado que só chama
> `Utils.prepare()` perde tudo isso em silêncio. Desde a v1.4.0 um watchdog avisa: 30s depois do `prepare()` sem
> `handleReady`, sai um `expoUtilsWarn` (que vira o evento `expo_utils_warn` no Analytics).

## 📊 Push: recebidas e abertas

O expo-utils registra no Firebase Analytics cada push **recebida** e cada push **aberta** (toque na notificação). Isso resolve a limitação do Firebase Console, que mostra "Recebidas: 0" em apps cross-platform, e dá a **taxa de abertura por notificação**.

### Eventos

| Evento | Quando dispara | Plataforma |
|--------|---------------|------------|
| `push_received` | App em foreground recebe a notificação | iOS + Android |
| `push_received_bg` | App em background recebe a notificação | Android (iOS apenas com `content-available: 1`) |
| `push_opened` | Usuário **tocou** na notificação — `open_state`: `background` (app estava em 2º plano), `quit` (a notificação abriu o app) ou `foreground` (tocou em "Ver" no alerta, com o app aberto) | iOS + Android |

### Parâmetros (os três eventos)

- `fcm_message_id` — ID da mensagem FCM no aparelho
- `fcm_topic` — tópico de origem (extraído de `from: /topics/<nome>`; vazio em envio direto por token)
- `title` — título da notificação (max 100 chars)
- `push_id` — identificador **escolhido pelo sender**: o primeiro presente entre `data.push_id`, `data.notification_id`, `data.campaign_id`
- `latency_s` — segundos entre o envio (`sentTime`) e o recebimento/abertura
- `app_state` (recebidas) / `open_state` (abertas)

`push_opened` sai no máximo 1x por notificação (o `getInitialNotification` pode devolver a mesma mensagem de novo num reload).

#### Abrir a tela do aviso: `onPushOpened` (1.5.15+)

App que leva a pessoa a uma tela pelo toque usa `onPushOpened` e **não** chama `getInitialNotification` nem
`onNotificationOpenedApp` por conta própria. O iPhone entrega o toque do app fechado uma vez só, e a lib lê primeiro:
com o app open da abertura no meio, o app que lia depois ficava sem o toque e abria no Início.

```tsx
import {onPushOpened} from "expo-utils";

useEffect(() => {
    if (!pronto) return;
    return onPushOpened(
        (mensagem) => abrirRota(mensagem.data),
        (mensagem) => rotaDoAviso(mensagem.data) !== null, // canOpen: o alerta do app aberto ganha "Ver"
    );
}, [pronto]);
```

- O toque do app fechado fica guardado até alguém ouvir, e cada toque chega uma vez só.
- Com o app aberto, o alerta mostra o título e o texto da notificação. Se algum `canOpen` aceitar a mensagem (sem
  `canOpen`, aceita todas), o alerta tem "Ver" e "Fechar", e o "Ver" vale como toque (`open_state: "foreground"`). Sem
  ninguém em `onPushOpened`, só "OK", como antes.
- `ensureApnsReady` não guarda mais a falha: se o código da Apple não chegou, a próxima chamada tenta de novo.

**Taxa de abertura** = `push_opened` ÷ (`push_received` + `push_received_bg`), agrupando por `push_id`. Enquanto o sender não mandar um id, agrupe por `title`. Para ter o id exato, inclua no payload do FCM:

```json
{"message": {"topic": "meu-app", "notification": {"title": "...", "body": "..."}, "data": {"push_id": "2026-09-20-0930"}}}
```

> O `fcm_message_id` **não** serve para casar sender × aparelho em envio por tópico: o id que a API HTTP v1 devolve ao sender não é o que chega no device.
>
> Até a 1.4.0 esses params se chamavam `message_id` e `topic` e **nunca chegavam ao GA4**: o SDK envia, o GA4 não mostra — provável colisão com os nomes que o próprio FCM usa nos eventos dele. Dimensão personalizada criada como `topic` deve ser recriada como `fcm_topic`.

### Onde visualizar

**Firebase Console > Analytics > Events** (não na tela "Mensagens" do FCM). Para quebrar por `push_id`/`fcm_topic` nos relatórios, registre-os como dimensões personalizadas — ver `docs/ANALYTICS-EVENTS.md`.

### BigQuery Export

O expo-utils habilita automaticamente `experimentalSetDeliveryMetricsExportedToBigQueryEnabled` para exportar métricas detalhadas de entrega para o BigQuery (requer configuração no Firebase Console).

### Limitações conhecidas (de plataforma)

- **iOS em background/fechado**: uma notificação exibida pelo sistema **não acorda o JS** (só com `content-available: 1`), então "recebida" no iOS é contada apenas em foreground. "Aberta" é contada nas duas plataformas.
- **Android com o app fechado (quit)**: o handler de background só existe depois que o JS do app registrou o `setBackgroundMessageHandler`, o que acontece no boot da lib. Com o processo morto o headless task não encontra o handler — a entrega nesse estado aparece no export do BigQuery, não em `push_received_bg`.
- **iOS**: "Recebidas" e "Impressões" no Firebase Console são métricas exclusivas do Android.
- **Firebase Console > Mensagens**: as métricas nativas dependem de Google Analytics vinculado ao projeto + `google-services.json` correto.

---

## 🧭 Atribuição do RevenueCat e analytics (v1.4.0)

### Por que mudou

Até a 1.3.x a atribuição era o **último** passo de uma fila serial (splash → UMP → ATT → prompt de push → Facebook → TikTok → link-in-bio → update dialog → atribuição), sem timeout nos getters, e o SDK do RevenueCat só **envia** atributos em compra, background/foreground e login. Quem comprava no 1º minuto e não voltava — o assinante típico de paywall de onboarding — ficava com o customer **vazio** no dashboard.

### Como funciona agora

| Fase | Quando | O que grava |
|------|--------|-------------|
| **1** | No boot, logo após o `Purchases.configure` (sem prompt, sem timer, sem consentimento) | token do AdServices (iOS), `$firebaseAppInstanceId`, atributos de contexto, `store_country`, e o `user_id` do GA4 = App User ID do RevenueCat |
| **2** | Assim que o ATT resolve, em cadeia destacada (não espera push/TikTok) | device identifiers (`$idfa`/`$idfv`/`$gpsAdId`/`$ip`), `$fbAnonId`, push token, geo por IP |

- Cada etapa tem **timeout próprio** (3s; push 12s; geo 10s) — uma promise nativa pendurada não trava mais a fila.
- Cada fase termina com **envio forçado** (`Purchases.syncAttributesAndOfferingsIfNeeded()`, debounce de 2s, no máximo 4 por janela de 60s — o SDK limita a 5/min; o que exceder espera a janela, não é descartado).
- `collectDeviceIdentifiers()` roda **sempre**: o próprio SDK já o chama dentro do `setFBAnonymousID`, então condicionar ao ATT não protegia nada. Sem ATT o iOS zera o IDFA; IDFV e IP não são escopo do ATT.
- **iOS**: `setPushToken` recebe o token **APNS** (é o que o campo `$apnsTokens` espera); o token FCM vai na chave custom `fcm_token`. Android: `setPushToken(fcm)` → `$fcmTokens`.
- TikTok e link-in-bio gravam o próprio atributo quando o SDK deles sobe. Se o `trackInstall()` do link-in-bio casar o install, grava `$mediaSource = "link_in_bio"` + `$campaign` (e emite `install_attribution`). A flag de "feito" (`tr_is_first_launch_tracking`) só é gravada quando o **servidor respondeu**: offline/timeout/erro do servidor emite `install_attribution_error` e tenta de novo na próxima abertura do app — até a 1.4.0 a flag era gravada antes da chamada e o install que falhava se perdia, com `matched: 0` igual a um sem-match de verdade.

### Origem do install: Media Source, Campaign, Ad Group, Ad, Keyword, Creative

| Plataforma | De onde vem | O que preenche |
|------------|-------------|----------------|
| **Android** | Play Install Referrer (`Application.getInstallReferrerAsync()` — já é peer dep, sem módulo nativo novo), lido na fase 1 **uma vez por install** (como o Google pede): o resultado fica no AsyncStorage (`@expo_utils_install_referrer`, com o horário do install — reinstalação/backup restaurado lê de novo) e o `install_attribution` sai só nessa 1ª leitura; os atributos seguem regravados a cada sessão a partir do valor guardado | `utm_source` → Media Source · `utm_campaign` → Campaign · `utm_adgroup` → Ad Group · `utm_ad` → Ad · `utm_term` → Keyword · `utm_content` → Creative. Custom: `install_referrer` (cru), `install_medium`, `gclid` + `click_id_type` |
| **Android**, anúncio da **Meta** | o mesmo referrer, que a Meta manda **cifrado** — a lib abre no aparelho com a chave do app (seção abaixo) | Media Source = `Instagram Ads` / `Facebook Ads` / `Meta Audience Network` / `Messenger Ads` · Campaign · Ad Group (conjunto) · Ad, com os **nomes reais**. Custom: `meta_*` |
| **iOS** | Apple Search Ads: o token do AdServices sai na fase 1 e o **próprio RevenueCat** resolve Media Source / Campaign / Ad Group / Keyword | exige ligar a integração de Apple Search Ads no dashboard do RC |
| as duas | match do link-in-bio (`trends_tracking_url`) | Media Source = `link_in_bio` + Campaign |

Limites que **não são da lib**:

- **Google Ads (campanha de app)**: o referrer traz só o id do clique (`gclid`/`gbraid`/`wbraid`). Nome de campanha, grupo, palavra-chave e criativo **não chegam ao aparelho** — só via vínculo Google Ads ↔ Firebase/GA4 ou via MMP (AppsFlyer, Adjust…). A lib marca Media Source = `Google Ads` e guarda o id do clique em `gclid` (nome mantido por compatibilidade, vale também para gbraid/wbraid) e qual dos três veio em `click_id_type` (`gclid` · `gbraid` · `wbraid`) — eles não são intercambiáveis ao cruzar com o Google Ads.
- **Meta (Facebook/Instagram)**: no **Android** vem no referrer, cifrado — ver a seção abaixo. No **iOS** não existe equivalente: sem MMP/SKAdNetwork não há atribuição determinística por install.
- **Compra contada 2x na Meta (configuração, não código)**: com a integração **Meta** ligada no dashboard do RevenueCat, a compra chega à Meta pelo servidor do RC; com `autoLogAppEventsEnabled: true` no plugin do `react-native-fbsdk-next` (padrão do `--config`), o próprio FB SDK também pode registrar a compra do aparelho. Confira no Events Manager se as compras aparecem em dobro e, se sim, mantenha **uma** fonte — desligar a integração no RC ou o log automático do SDK (que também leva os eventos automáticos de install/abertura). A lib não mexe nessa flag.
- **TikTok**: não passa referrer utilizável em nenhuma plataforma; sem MMP não há atribuição determinística.
- **Instalação sem link** (busca na loja, sideload): a lib **não grava** Media Source — marca só `install_medium = organic`. Motivo medido no dashboard (21/09/2026, com atributo-controle na mesma gravação): no RevenueCat os campos de atribuição são **“primeira gravação vence”** — regravar `$mediaSource`/`$campaign` pelo SDK não substitui o valor. Um `Organic` escrito no boot bloqueava qualquer fonte melhor que chegasse depois (match do link-in-bio, Apple Search Ads, MMP).
- **Android ID**: o SDK do RevenueCat **não coleta mais** (não existe `$androidId` no SDK Android 10.x) e a lib não grava de propósito — a política do Google Play proíbe associar o Advertising ID a identificador persistente do aparelho sem consentimento explícito, e o GPS Ad ID já vai.
- **APNS**: só existe em **iPhone físico** (simulador não tem APNS) e só no iOS; em customer Android o campo fica vazio por plataforma.

### Anúncio da Meta (Facebook / Instagram) no Android — sem MMP

Quando o install vem de um anúncio da Meta, o `utm_content` do referrer é um JSON `{"source": {"data": "<hex>", "nonce": "<hex>"}, "a": <app id>, "t": <timestamp>}` cifrado com **AES-256-GCM**. A lib detecta esse formato sozinha e:

| Situação | O que vai para o customer |
|----------|---------------------------|
| **Com a chave** | Media Source pela plataforma que serviu o anúncio (`Instagram Ads`, `Facebook Ads`, `Meta Audience Network`, `Messenger Ads`), **Campaign**, **Ad Group** (conjunto de anúncios) e **Ad** com os nomes reais; custom `meta_campaign_group_name`, `meta_campaign_name`, `meta_adgroup_name`, `meta_ad_id`, `meta_account_id`, `meta_objective`, `meta_placement` (ex.: `instagram:instagram_stories`) |
| **Sem a chave** (ou chave errada) | Media Source = `Instagram Ads` / `Facebook Ads` (pela dica do `utm_source`, que a Meta avisa **não ser garantida**) ou `Meta Ads`; e o dado cifrado é **guardado** em `meta_ref_nonce` + `meta_ref_data_1..4` para abrir depois, fora do app |

**Configurar a chave** (uma das duas; o Remote Config vence):

1. Meta for Developers → seu app → **Configurações do app → Básico → Android → “Install Referrer Decryption Key”** (hex de 64 caracteres).
2. Remote Config, dentro do bloco `utils`: `"meta_install_referrer_key": "<chave>"` — troca sem publicar versão; **ou** no `Strings.ts`: `metaInstallReferrerKey: "<chave>"`.

A decriptação é TypeScript puro (`utils/aes-gcm.ts`, sem módulo nativo, validada contra o `crypto` do Node e o vetor do NIST; ~6 ms no Hermes) e confere a **tag** do GCM: chave errada ou dado adulterado nunca vira atributo lixo — cai no caminho “sem chave”. O evento `install_attribution` ganha o parâmetro `meta` (`decrypted` · `encrypted` · `decrypt_failed`) para medir em produção se a chave está certa.

Limites: só **Android**; só clique + install na mesma sessão da Play (view-through e install dias depois não passam pelo referrer); a Meta usa a nomenclatura legada (`campaign_group` = campanha, `campaign` = conjunto, `adgroup` = anúncio) — a lib já traduz. A chave só abre a metadata de campanha do **seu próprio** app; ainda assim prefira o Remote Config, que permite rotacionar. **Testado com um referrer sintético no formato da Meta, aberto no aparelho e conferido no dashboard do RevenueCat — ainda não com um anúncio real** (exige o app publicado na Play com campanha rodando). Quem precisa do mapeamento fora do boot: `mapInstallReferrer(referrer, {metaKey})` é exportado.

Para testar um referrer de campanha de verdade o app precisa estar na Play (faixa de teste interno) e ser instalado por um link `…/details?id=<pacote>&referrer=utm_source%3D…`; por `adb install` o referrer é sempre o orgânico.

### Atributos de contexto no customer (chaves custom)

| Atributo | Exemplo | Fonte |
|----------|---------|-------|
| `language` / `locale` | `pt` / `pt-BR` | `expo-localization` |
| `device_region` | `BR` | região **configurada** no aparelho |
| `currency` / `timezone` | `BRL` / `America/Sao_Paulo` | `expo-localization` |
| `store_country` | `GB` (Play) / `GBR` (Apple) | `Purchases.getStorefront()` — país da **conta da loja** |
| `geo_country` / `geo_state` / `geo_state_code` / `geo_city` / `geo_source` | `BR` / `Para` / `PA` / `…` / `ipwho.is` | geo por IP (abaixo) |
| `app_version`, `build_number`, `expo_utils_version`, `os_version`, `device_model`, `install_date` | — | `expo-application` / `expo-device` |

Os três "países" respondem perguntas diferentes: conta da loja (preço/moeda) × configuração do aparelho × onde a pessoa está. **No GA4 nada disso precisa de código**: o Firebase já deriva país/estado/cidade do IP e coleta idioma, versão e modelo em todo evento.

Para gravar atributos próprios já com envio forçado:

```typescript
import {setRevenueCatAttributes} from "expo-utils";
await setRevenueCatAttributes({onboarding_goal: "perder_peso"}); // true = aceito pelo SDK
```

### Geo por IP (país, estado, cidade) — ligada por padrão

Sem GPS, sem permissão, sem chave e sem custo. Cadeia de provedores gratuitos com fallback (testados ao vivo e com os termos lidos em 20/09/2026): **ipwho.is** ("Commercial use allowed", 1.000 req/dia por IP de cliente) → **BigDataCloud** (endpoint client-side, "free to use, and requires no API key") → **GeoJS** ("No rate limits (yet)"). Timeout de 3s por provedor, cache de **7 dias** por aparelho, nunca bloqueia nem lança.

| Controle | Onde | Efeito |
|----------|------|--------|
| `geo_lookup_enabled: false` | Remote Config (`utils`) | desliga sem build novo |
| `{"geoAttributes": false}` | `app.json` → `["expo-utils", {...}]` | desliga no build |
| `geo_lookup_url: "https://..."` | Remote Config (`utils`) | endpoint **próprio**, tentado antes dos gratuitos. Contrato: `{country, region, regionCode, city}` |

Endpoint próprio em 6 linhas (Cloudflare Worker — `request.cf` já traz tudo, 100k req/dia no plano grátis):

```js
export default {
    fetch(request) {
        const {country, region, regionCode, city} = request.cf || {};
        return Response.json({country, region, regionCode, city}, {headers: {"cache-control": "no-store"}});
    },
};
```

> **Privacidade / lojas:** cidade e estado gravados contra o ID do customer contam como **"Coarse Location"** no rótulo de privacidade da App Store e **"Approximate location"** no Data Safety do Google Play. Como a geo vem ligada, declare nos dois — ou desligue com uma das chaves acima.
> **Precisão** de geo por IP: país ~99%, estado ~80–90%, cidade 50–80% (operadora móvel costuma cair na cidade do hub). Serve para agregados.

### Eventos e user properties novos

| O quê | Para quê |
|-------|----------|
| `rc_attribution` (`phase`, `steps_ok`, `steps_fail`, `ms`, `synced`, `att`) | prova em produção de que a atribuição saiu do aparelho. `count(phase=2) ÷ count(phase=1)` = taxa de entrega da fila pós-ATT |
| `consent_flow` (`ump`, `att`, `push`, `att_attempts`, `push_attempts`) | taxa de opt-in — 1x por instalação e quando algum muda; as tentativas dizem quantos pedidos o ATT e a notificação precisaram na abertura |
| `paywall_view` / `paywall_product_select` / `paywall_purchase_start` / `_success` / `_cancel` / `_error` / `paywall_restore` / `paywall_close` | funil do paywall por `placement` (novo campo opcional do `usePaywall`) |
| `review_request` / `review_prompt_show` / `review_prompt_action` / `review_store_requested` | funil do review, com `style` — é o que permite comparar os layouts do `review_style` |
| `promo_impression` / `promo_click` com `promo_variant: "cross_promo_card"` | o cross-promo (obrigatório) passa a ser medido |
| `push_opened` | notificações abertas |
| user property `rc_status` | todo evento pode ser quebrado por free / trial / trial_cancelled / active / billing_issue / expired… (lista em [Tópicos FCM](#-gerenciamento-de-tópicos-fcm)) |
| user property `att_status`, `user_id` = App User ID do RC | segmentação e join GA4 ↔ RevenueCat |

Catálogo completo (params, limites do GA4 e o que registrar como dimensão personalizada): **`docs/ANALYTICS-EVENTS.md`**. Em dev, cada evento aparece no console do Metro como `[expo-utils] event <nome> {...}` (respeita `disableLogs`).

Para usar o mesmo logger best-effort da lib (nunca lança, nunca vira unhandled rejection, compatível com a tipagem `void` do RNFB 26):

```typescript
import {logUtilsEvent, setUtilsUserProperty} from "expo-utils";
logUtilsEvent("quiz_finished", {score: 8, premium: true}); // boolean vira 1/0
```

---

## 🎯 Sistema de Anúncios Inteligente

### Componentes Prontos

```typescript
import LoadAdsManager from 'expo-utils/utils/LoadAdsManager';
import BannerAdComponent from 'expo-utils/utils/banner-ad';

// Anúncios intersticiais
await LoadAdsManager.showInterstitial(); // Usa unit ID padrão
await LoadAdsManager.showInterstitial('ca-app-pub-xxx/xxx'); // Unit ID customizado

// Anúncios recompensados
const userEarnedReward = await LoadAdsManager.showRewarded();
if (userEarnedReward) {
    // Dar recompensa ao usuário
}

// Antes de liberar um resultado (1.5.15+): espera no máximo 12 s para carregar e só resolve quando o anúncio fecha
await LoadAdsManager.showRewarded(undefined, "consulta", {maxWaitMs: 12000, untilClosed: true});
// maxWaitMs: não carregou nesse tempo, resolve false e não mostra mais, nem se carregar depois.
// untilClosed: resolve só no fechamento (true se a recompensa saiu). Sem ele, resolve true na recompensa, com o
// anúncio ainda na tela: o que o app abrir nessa hora (pedido de avaliação, por exemplo) fica embaixo do anúncio.

// Banner fixo na tela
<BannerAdComponent />
<BannerAdComponent unitId="ca-app-pub-xxx/xxx" />

// Banner com tag para placement tracking
<BannerAdComponent tag="home-bottom" />

// Faixa grande, no topo da tela (alturas e recolhível na seção BannerAdComponent)
<BannerAdComponent tag="home-top" size="large" placement="top" />
```

### Verificações Automáticas

**Usuários Premium** (`PremiumUtils.getIsPremiumStatus()`, fonte única de todos os formatos de ad). Em **produção** o veredito vem sempre do RevenueCat: Premium = algum entitlement ativo que **não** foi cancelado nem está com falha de cobrança — assinatura/trial renovando, **compra vitalícia** (ex.: "remover anúncios", sem data de expiração), plano **pré-pago** do Play e concessão **promocional** (os três têm `willRenew: false` sem terem cancelado; até 07/10/2026 a lib os tratava como não-Premium e quem comprou o vitalício continuava vendo anúncio). Assinatura ou trial cancelado perde o Premium na hora, salvo `is_opted_out_trial_enabled: true` no Remote Config (aí basta assinatura ativa). Em `__DEV__` vale só o toggle local:

```typescript
// Marcar como premium (anúncios não aparecem) — toggle de DEV
await AsyncStorage.setItem("@isPremium", "true");

// Remover premium
await AsyncStorage.removeItem("@isPremium");
```

**Configurações Remotas** (Firebase):

- `is_ads_enabled: false` → Desabilita anúncios globalmente
- Respeita configuração `global.isAdsEnabled`

**Unit IDs Inteligentes**:

- Usa unit IDs do `AppStrings` local (`global.adUnits`)
- Permite override via parâmetro
- Configuração por plataforma (iOS/Android)

### App open: volta ao app e pré-carga

**Gatilho.** O app open aparece quando o app volta do segundo plano (`setupAppOpenListener`, chamado pelo
`ExpoUtilsLayout`). No Android, o `AppState` do RN conta como volta o fechamento de um diálogo de permissão, de um
intersticial, da folha de compra ou da de compartilhamento, e isso mostrava app open indevido. Com o pacote
[`react-native-applifecycle`](https://github.com/douglasjunior/react-native-applifecycle) instalado no app (peer
opcional, 1.0.0), a lib usa o `ProcessLifecycleOwner`, a correção que os plugins do próprio Google para Flutter e Unity
usam: só conta a saída e a volta do app inteiro. A lib detecta o módulo nativo sozinha (o app não importa nada); sem
ele, e no iOS, continua no `AppState`. O módulo é nativo: precisa de build novo, não chega por OTA. No Metro aparece
`[expo-utils] AppOpen trigger: process-lifecycle` (ou `app-state`).

**Nunca junto de outra tela cheia (1.5.13+).** Com um intersticial, um rewarded ou uma compra na tela, e nos 10 s depois que
fecham, a volta ao app não mostra app open: o AdMob pede para não pôr app open por cima de outro anúncio nem logo antes ou
depois dele. Vale em qualquer gatilho, também quando a pessoa toca no anúncio, vai para a loja e volta. O `LoadAdsManager`, o
`PaywallUtils`/`usePaywall` e as ofertas da retenção já passam por isso, sem o app fazer nada. Compra que o app chama direto no
`react-native-purchases`, ou anúncio de tela cheia do próprio app, entra com o `withoutAppOpen`:

```typescript
import {withoutAppOpen} from "expo-utils";

// Devolve (ou rejeita com) o mesmo que a função de dentro.
const {customerInfo} = await withoutAppOpen(() => Purchases.purchasePackage(pkg));
```

**Pré-carga (desligada por padrão).** Chaves no bloco `utils` (tabela acima). Ligada, a lib guarda um anúncio pronto;
na hora de mostrar usa o pronto se estiver dentro da validade, senão carrega na hora, como antes; depois de fechar,
pré-carrega o próximo. O app open pré-carrega o 1º quando o fluxo de UMP/ATT da lib termina, com teto de 2 min (vale
quando o fluxo demora mais: layout sem `handleReady`, initialize lento ou preso, leitura de premium lenta). Na Europa,
com o formulário do UMP depois de outro diálogo (`dialogOrder`), a vez dele pode passar de 2 min (ATT descartado,
resposta da notificação que não volta, notificação muito tempo na tela): aí o 1º espera o fim do consentimento, como o
1º intersticial (a resposta dele, ou 20 s depois de ele aparecer, e o initialize do SDK), sem teto, e initialize que
nunca responde deixa a sessão sem essa pré-carga (a volta ao app carrega na hora, como sem ela). Formulário com erro
(ou fechado sem escolha): a lib não inicializa o SDK e o 1º carrega mesmo assim, como antes. A consulta lenta, que só
diz que há formulário depois de a cadeia seguir sem ela, fica como antes quando o fluxo já terminou aos 2 min (o comum):
o 1º carrega antes do formulário e não aparece numa volta com ele pendente; com o initialize ainda rodando, o 1º espera
o initialize. A leitura de premium que passa de 2 min na 1ª abertura também decide sem saber do formulário: o 1º pode
carregar junto com ele. O intersticial pré-carrega o 1º no fim desse fluxo, sem teto, e os outros a cada
fechamento. Premium, ads desligados, bloqueio do
tipo no `ad_blocklist` (`appopen`, `interstitial` ou `*`) e unitId valem também na pré-carga; bloqueio de página ou de
placement vale na hora de mostrar. Posição e frequência não mudam. No
Android sem o `react-native-applifecycle`, o falso retorno (fechar diálogo de permissão, compartilhamento…) continua mostrando
app open, como antes; com a pré-carga ligada, ele aparece na hora em vez de depois da carga. Fechar intersticial, rewarded ou
compra da lib não mostra mais (acima).

**Espera máxima** (`ad_load_max_wait_seconds`, padrão sem limite): vale quando o anúncio carrega na hora de mostrar.
Passou do limite, o `showInterstitial` resolve `true` e o fluxo segue; o anúncio que chegar depois não aparece (com a
pré-carga ligada, vira o pronto da próxima vez). O app open da abertura tem a chave dele (abaixo).

**Analytics.** Nenhum evento novo. Com a pré-carga ligada, o `AdLOADED` do intersticial sai na hora da exibição, com o
placement dela; pré-carga que falha e anúncio que chega depois da espera máxima não geram `AdLOADED` nem `AdERROR`. O
`ad_revenue` leva sempre o placement da exibição.

### App open ao abrir o app

Desligado por padrão. Liga no 4º argumento do `Utils.prepare`, na prop do `ExpoUtilsLayout` ou pela chave
`appopen_on_launch_enabled`, que vence o app nos dois sentidos (liga e desliga sem versão nova):

```tsx
<ExpoUtilsLayout appConfig={appConfig} appStrings={appStrings} appOpenOnLaunch>
    <Stack />
</ExpoUtilsLayout>

// Com _layout próprio:
await Utils.prepare(setAppIsReady, appConfig, appStrings, {appOpenOnLaunch: true});
```

- **Só sobre o splash.** Regra do AdMob: na abertura, o app open aparece sobre a tela de carregamento, nunca sobre o app que a
  pessoa já está vendo. O `prepare` só chama o `setAppIsReady(true)` quando o anúncio fecha, falha ou passa da espera máxima
  (`appopen_on_launch_max_wait_seconds`, padrão 4 s, teto 10 s). Sem anúncio para mostrar, o app abre na hora. O que carregar
  depois da espera não aparece por cima do app: fica guardado para a próxima volta. Por isso o layout só pode montar as telas
  com `appIsReady`, como o template e o `ExpoUtilsLayout` já fazem.
- **Com mediação**, o pedido espera as redes subirem (o `initialize` do SDK), mas só até a metade da espera máxima (1.5.14):
  passado isso, pede com as que já subiram, para uma rede lenta não deixar a abertura sem anúncio.
- **Quando não aparece:** na 1ª abertura da vida do app, com UMP ou ATT ainda sem resposta, para premium, com
  `is_ads_enabled` desligado ou a trava da loja, bloqueado no `ad_blocklist` (`launch_appopen`, `launch`, `appopen` ou `*`),
  sem `adUnits.appOpen` e com o app aberto em segundo plano. No iPhone precisa da `react-native-google-mobile-ads` 17.3.0 ou
  mais nova (nas anteriores o aviso de que o anúncio fechou podia não chegar ao JS e o app ficaria preso no splash): com uma
  mais velha, a lib avisa no log e não mostra.
- **Nunca junto com outro diálogo.** UMP, ATT, notificação, `onReady`, promoção e avaliação só começam com o app liberado,
  depois do anúncio. Na volta ao app, outro app open só 10 s depois de ele fechar.
- **Nunca prende a pessoa.** Se o SDK não avisar que o anúncio abriu (5 s) ou que fechou (Android: 3 s depois de o app voltar à
  frente; iPhone: 3 min), o app é liberado.
- **Tempo de abertura no Android.** A espera acontece no splash e conta no Android vitals, que trata abertura a frio de 5 s ou
  mais como lenta. Antes de aumentar a espera, veja esse número no Play Console.
- **Teste em build de release:** em DEV os anúncios começam desligados. O `ad_revenue` dele sai com o placement
  `launch_appopen_1`.

**Para o app não abrir nada junto com o anúncio.** Três leituras:

| Função | O que diz |
|--------|-----------|
| `isAppOpenOnScreen()` | `true` de quando a lib decide mostrar um app open (na abertura ou na volta ao app, com ele ainda carregando) até ele fechar ou ela desistir. Síncrona. Na volta, pode ser `true` por um instante e virar `false` sem anúncio |
| `whenLaunchAppOpenSettled()` | Promessa que resolve quando o app open da abertura fechou ou quando é certo que ele não vem (desligado, sem anúncio, espera máxima, premium, trava da loja, consentimento). Nunca rejeita. Se o `prepare` não terminar em 30 s, resolve assim mesmo, e nesta sessão o app open da abertura não sai mais |
| `lastFullscreenAdClosedAt()` | Hora em ms (`Date.now()`) em que o último anúncio de tela cheia da lib fechou nesta sessão: app open da abertura ou da volta, intersticial e rewarded. `0` = nenhum ainda. Síncrona |

```typescript
import {isAppOpenOnScreen, lastFullscreenAdClosedAt, whenLaunchAppOpenSettled} from "expo-utils";

// Pergunta do app na abertura: depois do app open, ou na hora em que é certo que ele não vem.
await whenLaunchAppOpenSettled();
if (!isAppOpenOnScreen()) abrirPergunta();

// Intersticial por contagem de ações: nunca logo depois de outro anúncio de tela cheia.
if (Date.now() - lastFullscreenAdClosedAt() > 60_000) await LoadAdsManager.showInterstitial();
```

### Mediation, consentimento (UMP) e receita por impressão

**Mediation vem ligada** — o plugin injeta os adapters das 4 redes padrão (AppLovin, Meta, Unity e Pangle) e o SDK da Unity no Android (o adapter dela não traz) no build (veja a opção
`mediation` em [Configuração do Plugin](#-configuração-do-plugin-opcional)). O que o app faz em
runtime, sozinho, dentro do `Utils.handleReady` → `requestTrackingWhenActive()` (depois do primeiro frame — **não** é o `prepare()` que dispara):

1. **UMP antes do ATT** — `AdsConsent.gatherConsent()` roda primeiro (ordem recomendada pelo
   Google; o iOS só mostra um modal de sistema por vez). Fora de EEA/UK/estados regulados dos
   EUA não exibe nada.
2. **`mobileAds().initialize()`** — só quando o consentimento permite (`canRequestAds`). O log
   mostra o `AdapterStatus` de cada rede (`ready` / `NOT_READY`): é a checagem rápida de que a
   mediação está mesmo no build.
3. **Nada disso roda** para usuário premium nem com `is_ads_enabled: false`.

Com o [app open da abertura](#app-open-ao-abrir-o-app) ligado, o `initialize()` sai antes, ainda no `prepare()`, só para quem
já respondeu o consentimento numa abertura anterior; o passo 2 reaproveita o mesmo.

```typescript
import Utils from "expo-utils";

// Só mostre o botão quando existir formulário para abrir (EEA/UK/US regulado que já consentiu).
const mostrarBotao = await Utils.isPrivacyOptionsRequired();

const {shown, reason} = await Utils.showPrivacyOptionsForm();
// shown=false + reason="not-required" → não há form nesta região/estado; nada a exibir.
// O form leva 1–3s para carregar (vem da rede): deixe o botão em loading.

Utils.resetAdsConsent(); // QA: zera o UMP e força o formulário no próximo boot
```

⚠️ **Botão que "não faz nada"**: `showPrivacyOptionsForm()` do SDK só abre algo quando
`privacyOptionsRequirementStatus === REQUIRED`. Fora da EEA (ou antes do consentimento ser
coletado) não existe formulário — por isso use `isPrivacyOptionsRequired()` para esconder o botão,
e o `reason` do retorno para logar o motivo quando ele mesmo assim não abrir.

**Receita por impressão (ILRD)**: banner, interstitial, rewarded e app-open disparam
`ad_revenue` via `logUtilsEvent`, com formato, placement e valor/moeda/precisão quando disponíveis.
Valor ou moeda ausentes não viram zero/USD. Para análise por rede, ligue o *Impression-level
ad revenue* no console do AdMob + o link AdMob↔Firebase e use `ad_impression` com `ad_source`.
Não somar ambos como receitas adicionais.

**Taichi automático:** 20 limites de receita acumulada em USD, de US$ 0,0001 a US$ 0,25,
nas primeiras 24h, 72h e 7 dias: 60 eventos com nomes próprios, sem parâmetros monetários,
por exemplo `taichi_rev_0_001usd_24h`. `Utils.prepare` inicia o acumulador; o estado e os
marcos ficam no AsyncStorage. Instalações já marcadas por `@first_open_logged`, sem estado
Taichi, ficam excluídas para não parecerem novas no upgrade. Hosts mais antigos sem esse
marcador devem seguir a [migração](docs/UPGRADE-EXPO57-EXPO-UTILS.md#taichi).

No bloco `utils` do Remote Config, `taichi_events` ausente habilita todos, `[]` desliga as
emissões, e uma lista seleciona nomes exatos. A soma continua sendo coletada com `[]`;
ativação posterior pode qualificar marcos ainda não emitidos na próxima impressão válida,
se a janela continuar aberta. Não há conversão de BRL para USD. Consulte os
[60 eventos e limites de persistência/deduplicação](docs/ANALYTICS-EVENTS.md#taichi).
Para tCPA, selecione o marco pretendido; para tROAS de publicidade, use `ad_impression`.

## 🌍 Sistema de Internacionalização

### Idiomas Suportados

| Código | Idioma    | Código | Idioma     |
| ------ | --------- | ------ | ---------- |
| `pt`   | Português | `en`   | English    |
| `es`   | Español   | `fr`   | Français   |
| `de`   | Deutsch   | `it`   | Italiano   |
| `ja`   | 日本語    | `ko`   | 한국어     |
| `zh`   | 中文      | `ru`   | Русский    |
| `ar`   | العربية   | `nl`   | Nederlands |

### Uso das Traduções

```typescript
import {getLocalizedMessages} from "expo-utils";

const messages = getLocalizedMessages();

// Usar nas mensagens
Alert.alert(messages.updateRequired, messages.updateMessage);

// Detecção automática do idioma do sistema
const systemLang = getSystemLanguage(); // 'pt-BR' → 'pt'
```

**Mensagens Disponíveis:**

- `updateRequired` - Título para atualização obrigatória
- `updateMessage` - Mensagem de atualização disponível
- `updateNow` - Botão "Atualizar Agora"
- `newMessage` - Mensagem genérica

## 🎨 Estilos Pré-definidos

O expo-utils inclui uma coleção de estilos úteis prontos para uso:

```typescript
import { ExpoUtilsStyles } from 'expo-utils';

// Usar os estilos
<View style={ExpoUtilsStyles.footerBanner}>
    {/* Conteúdo do banner footer */}
</View>

<View style={ExpoUtilsStyles.container}>
    {/* Container centralizado */}
</View>

<View style={[ExpoUtilsStyles.card, ExpoUtilsStyles.shadow]}>
    {/* Card com sombra */}
</View>
```

### Estilos Disponíveis

| Estilo          | Descrição                                             |
| --------------- | ----------------------------------------------------- |
| `footerBanner`  | Banner fixo no rodapé (position absolute, bottom 0)   |
| `container`     | Container flex centralizado                           |
| `centerContent` | Conteúdo centralizado                                 |
| `fullWidth`     | Largura 100%                                          |
| `fullHeight`    | Altura 100%                                           |
| `absoluteFill`  | Preenchimento absoluto (top, left, right, bottom = 0) |
| `shadow`        | Sombra padrão para iOS/Android                        |
| `card`          | Card com fundo branco, bordas arredondadas e sombra   |

### BannerAdComponent

```typescript
// Props: unitId? (string), tag? (string), size? ("standard" | "large") e placement? ("bottom" | "top")
<BannerAdComponent />
<BannerAdComponent unitId="ca-app-pub-xxx/xxx" />
<BannerAdComponent tag="settings-bottom" />
<BannerAdComponent tag="home" size="large" />
<BannerAdComponent tag="calendario" size="large" placement="top" />
```

O `tag` é usado pelo sistema de Ad Placement Tracking para gerar IDs únicos de placement (e poder bloquear via `ad_blocklist`).

**Tamanho (`size`, 1.5.13+).** `standard` (padrão) é o banner de sempre; `large` é a faixa grande do AdMob, com até 20% da altura
da tela, entre 50 e 150 pontos. A chave `banner_size` do Remote Config, com valor válido, vence a prop. Altura que o banner
ocupa, em pontos, com o aparelho em pé e o banner na largura toda (calculada pela fórmula do SDK, não medida em aparelho):

| Largura da tela | `standard` (iOS) | `large` |
|-----------------|------------------|---------|
| iPhone 375 | 59 | 117 |
| iPhone 393 | 61 | 123 |
| iPhone 402 | 63 | 126 |
| iPhone 430 | 67 | 134 |
| iPhone 440 | 68 | 138 |
| iPad | 90 | 150 |
| Android 360 | (nota) | 113 |
| Android 412 | (nota) | 129 |

Nota: no Android com a `react-native-google-mobile-ads` 17.3 ou mais nova, `standard` e `large` são o mesmo tamanho grande (ela
trata os dois nomes igual). Lá a prop só faz diferença com uma versão mais velha (aí o `standard` é 56 e 64).

O lugar do banner fica guardado enquanto o anúncio carrega, com a altura da tabela, então o conteúdo não pula; se a 1ª carga
não tiver anúncio, o espaço sai. (No iPhone isso só vale a partir da 1.5.14: antes o banner tinha tamanho zero até o anúncio
chegar.) Para reservar a faixa já no 1º render, antes de a lib confirmar que há anúncio, use as alturas da tabela.

**Banner que abre grande (recolhível).** O banner abre por cima da tela e a pessoa minimiza na seta; fechado, fica na altura da
tabela. Já era o padrão e vale nos dois tamanhos, no iPhone e no Android. `placement` diz em que ponta da tela o banner está
(`bottom`, o padrão, ou `top`), e é para lá que ele fecha: o Google só aceita as duas pontas, nunca no meio do conteúdo. Pelo
Remote Config, `banner_collapsible_enabled: false` desliga e `banner_collapsible_min_interval_seconds` põe um intervalo mínimo
entre dois deles. O Google não recomenda pedir o recolhível em todo banner (atrapalha quem usa) e, para a atualização automática
desse formato, sugere 180 s ou mais: um bom ponto de partida para o intervalo. Nem todo pedido volta recolhível: só a demanda
do próprio Google tem esse formato, e rede de mediação mostra o banner comum. No iPhone o SDK só abre o banner que já está no
lugar dele quando o anúncio chega; antes da 1.5.14, num banner de pé de tela, ele vinha recolhível e não abria. Para testar, o
bloco de teste recolhível do Google no iPhone é `ca-app-pub-3940256099942544/8388050270` (o `TestIds.BANNER` não abre).

**`expo-utils/utils/safe-banner-ad` (desde a 1.5.6):** o banner reserva o espaço enquanto carrega, então o anúncio entra sem mover o conteúdo (orientação do AdMob: reservar o espaço ao carregar a tela). Se a 1ª carga não tiver anúncio (no fill), o `BannerAd` sai da árvore e não sobra espaço em branco; nova tentativa só quando o componente montar de novo. Depois do 1º anúncio, falha de refresh é ignorada e o anúncio anterior continua na tela. As props `size` e `placement` e as chaves `banner_*` valem só para o `banner-ad`. (A 1.5.5 deixava o banner com altura 0 até carregar: o anúncio entrava empurrando o conteúdo e um refresh que falhava escondia o anúncio carregado. Não use a 1.5.5.)

## 📬 Gerenciamento de Tópicos FCM

### Tópicos inscritos automaticamente

```typescript
// meu-app                          ← todos os usuários
// meu-app-br                       ← por país (regionCode)
// meu-app-lang-pt                  ← por idioma (languageCode)
// meu-app-purchase-free            ← estado da assinatura (1 por vez, troca sozinho)
// meu-app-purchase-trial_started   ← marco: já iniciou um trial (acumula, nunca sai)
// meu-app-purchase-converted       ← marco: passou do trial para pago (acumula, nunca sai)
```

### Estado da assinatura: `meu-app-purchase-{status}`

Um tópico por aparelho: a cada mudança a lib sai do anterior e entra no novo. O mesmo valor vai na
user property `rc_status` do Analytics.

| Status | Quando |
|--------|--------|
| `free` | Nunca comprou |
| `trial` | Em trial com renovação ligada — é onde cai quem acabou de iniciar o trial |
| `trial_cancelled` | Cancelou o trial (renovação desligada) e ainda tem acesso até o fim dele |
| `billing_issue` | Falha na renovação: a cobrança foi recusada. Vale na carência (ainda com acesso) e até 60 dias depois de perder o acesso, enquanto a loja segue tentando cobrar. Inclui a cobrança do fim do trial |
| `intro` | Preço introdutório com renovação ligada |
| `active` | Pagante com renovação ligada (inclui quem converteu do trial) |
| `cancelled` | Pagante que desligou a renovação e ainda tem acesso |
| `trial_expired` | O trial acabou sem virar pago |
| `expired` | O período pago acabou (ou a falha de cobrança passou de 60 dias) |
| `refunded` | Reembolsado |

Ordem das regras: falha de cobrança vence tudo → renovação desligada (`unsubscribeDetectedAt`) →
tipo do período (`TRIAL` / `INTRO` / pago). Com mais de um entitlement ativo, decide a assinatura
que vence por último; um vitalício só decide quando não há assinatura ativa.

### Marcos: `meu-app-purchase-trial_started` e `meu-app-purchase-converted`

Acumulam: o aparelho entra uma vez e **nunca sai**.

- `trial_started`: o aparelho viu um trial, ativo ou já expirado.
- `converted`: depois do trial, o aparelho viu um período pago **ativo** e sem falha de cobrança.
  Carência e cobrança do fim do trial que falhou não contam.

O histórico do trial fica no aparelho (`@expo_utils_rc_milestones`), porque o `customerInfo` deixa
de mostrar o trial depois da conversão. Quem reinstala ou troca de aparelho depois de converter,
sem restaurar backup, não entra nos marcos.

### Quando o tópico muda

No boot e a cada `customerInfo` novo do RevenueCat — ou seja, **só quando o app abre**. Quem
cancela o trial nas configurações da loja e não abre mais o app continua em `trial`. Configure no
RevenueCat as **App Store Server Notifications** e as **Google Real-time Developer Notifications**:
sem elas, cancelamento e falha de cobrança demoram a chegar ao SDK mesmo com o app aberto.

- Em simulador iOS (sem APNS) a lib pula os tópicos, mas grava `rc_status` e os marcos.
- A cada sessão a lib reinscreve o aparelho no tópico atual e nos marcos (1x, sem evento):
  backup restaurado traz o armazenamento do app com um token FCM novo, que não está em tópico nenhum.
- Compras sandbox (TestFlight, testadores) também entram nos tópicos — são os aparelhos do time.
- Os eventos de transição (`rc_trial_start`, `purchase`, `rc_cancellation`, `rc_billing_issue`…)
  vêm da integração Firebase do RevenueCat, pelo servidor. A lib não loga de novo.

### Uso Manual

```typescript
import Utils from "expo-utils/utils/Utils";
import type {RcStatus} from "expo-utils";

// Atualizar agora (rckey = chave RevenueCat). Sem o 3º argumento, busca o customerInfo no RevenueCat.
await Utils.updateRCStatusMessagingTopic(appConfig, rckey);
await Utils.updateRCStatusMessagingTopic(appConfig, rckey, customerInfo);

// Só o status
const status: RcStatus = Utils.getRevenueCatStatus(await Purchases.getCustomerInfo());
console.log(status); // "active", "free", "trial_cancelled", etc.
```

### Segmentação de Push Notifications

Use **topic conditions** para combinar idioma + status e enviar push localizado:

```javascript
// Firebase Admin SDK (servidor)

// Free users que falam português (BR, PT, AO...)
admin.messaging().send({
    condition: "'meu-app-purchase-free' in topics && 'meu-app-lang-pt' in topics",
    notification: { title: 'Oferta Especial!', body: 'Assine com 50% de desconto!' }
});

// Free users que falam inglês (US, GB, AU...)
admin.messaging().send({
    condition: "'meu-app-purchase-free' in topics && 'meu-app-lang-en' in topics",
    notification: { title: 'Special Offer!', body: 'Subscribe with 50% off!' }
});

// Cancelou o trial e ainda tem acesso: oferta antes de o trial acabar
admin.messaging().send({
    condition: "'meu-app-purchase-trial_cancelled' in topics && 'meu-app-lang-pt' in topics",
    notification: { title: 'Fica com o premium', body: '50% de desconto no 1º mês.' }
});

// Falha na renovação — todos os idiomas
admin.messaging().send({
    topic: 'meu-app-purchase-billing_issue',
    notification: { title: 'Payment issue', body: 'Update your payment info.' }
});

// Iniciou trial e nunca pagou (inclui quem ainda está no trial)
admin.messaging().send({
    condition: "'meu-app-purchase-trial_started' in topics && !('meu-app-purchase-converted' in topics)",
    notification: { title: 'Volte para o premium', body: 'Seu desconto de boas-vindas ainda vale.' }
});

// Todos os brasileiros (qualquer status)
admin.messaging().send({
    topic: 'meu-app-br',
    notification: { title: 'Novidade!', body: 'Confira a nova atualização.' }
});
```

> O FCM aceita até **5 tópicos** por condição, com `&&`, `||` e `!`. Com tópicos por idioma, 12
> idiomas = 12 envios (em vez de dezenas por país). **Nunca use `!` sozinho**: `!('x' in topics)`
> atinge todos os aparelhos do projeto Firebase, inclusive os de outros apps e os sem tópico.

## 🔔 Pedido de notificação

### `push_prompt`: o diálogo do sistema ou um convite do app (1.5.16+)

O sistema só pergunta 2 vezes no Android (13 em diante) e 1 no iPhone. Com o `push_prompt` no Remote Config, a lib mostra antes um convite do app, e o diálogo do sistema só sai quando a pessoa toca no botão: quem toca em "Agora não" não gasta a pergunta, e o convite pode voltar a cada entrada no app. Quando o sistema não pergunta mais, o mesmo convite leva aos ajustes de notificação do celular. Sem a chave, nada muda: o diálogo do sistema sai na abertura, como sempre.

| `type` | Como é |
|--------|--------|
| `native` (padrão) | o diálogo do sistema, direto |
| `notification` | aviso no alto (ou embaixo) da tela, com a cara de uma notificação; o app continua usável, e o aviso sai sozinho em 10 s |
| `bottomsheet` | folha de baixo, que fecha arrastando |
| `fullscreen` | tela inteira |
| `dialog` | cartão com imagem ou ícone, no meio, embaixo ou no alto da tela (`position`) |
| `dialog-text` | só texto, igual ao diálogo do sistema, e no lugar em que o celular põe o dele (Xiaomi, embaixo; Android puro, no meio) ou onde o `position` disser. No iPhone é o próprio alerta do sistema, no tema do celular ou no do `theme`; com uma opção que ele não tem (tempo, cor, ícone, X, outra posição ou outro fundo), a lib desenha um igual, de vidro, com os botões do sistema. Texto, cor, ícone, posição e fundo que o app definiu para outro formato não entram: ponha junto do `type` os que quiser mudar |

```json
"push_prompt": {
  "type": "bottomsheet",
  "not_now_hide_seconds": 5,
  "colors": {"button": "#FFD400", "icon_background": "#0B57D0"},
  "texts": {
    "pt": {"title": "Ative as notificações", "message": "Receba as novidades do {app}."},
    "en": {"title": "Turn on notifications"}
  }
}
```

Não há linha nova no app: quem desenha é o `AskForReviewOverlay`, que o `ExpoUtilsLayout` e o `_layout` padrão já montam.

**Opções** (todas opcionais; lista com os padrões em `PushPromptConfig`, `utils/types.ts`):

| Grupo | Chaves |
|-------|--------|
| "Agora não" | `not_now_enabled` (tem ou não) · `not_now_hide_seconds` (some depois de N s; padrão 5, `dialog-text` 0) · `not_now_delay_seconds` (só pode ser tocado depois de N s, com a contagem no botão) · `not_now_limit` (depois de N toques o convite vem sem ele) · `not_now_text` |
| Fechar | `dismissible` (toque fora, arrastar e Voltar) · `close_button` (X) · `auto_hide_seconds` (fecha sozinho) |
| Quando aparece | `show_on` (`entry` toda entrada no app, `open` só ao abrir do zero, `manual` só quando o app chama) · `show_delay_seconds` · `min_opens` · `min_interval_hours` · `min_away_seconds` · `max_shows` · `screens` · `when_blocked` (`skip`: não convida quem só liga nos ajustes) |
| Textos | `title`, `message`, `button_text` e os de quem só liga nos ajustes (`settings_title`, `settings_message`, `settings_button_text`); por língua em `texts`; `{app}` vira o nome do app. Sem nada, os da lib, em 12 línguas. `language` força uma língua (app que só tem português) |
| Visual | `image_url` (https), `image_height`, `image_fit` · `icon` (`bell`, `app`, `none`) · `colors` e `colors_dark` · `theme` · `title_size` e `message_size` · `position` (aviso: `top` ou `bottom`; diálogos, 1.16.0+: `center`, `bottom`, `top` ou `auto`, que segue o celular) · `buttons_layout` · `corner_radius` · `background_effect` (`none`, `blur` ou `glass`) · `overlay_opacity` (escuro atrás) · `overlay_blur` (desfoque atrás, de 0 a 100) |

- **Quem vence, campo a campo:** a chamada do app, o Remote Config, o que o app definiu, o padrão da lib. Valor inválido conta como ausente.
- **Vez dele na abertura:** depois do formulário do UMP e do ATT (em qualquer `dialogOrder`), do splash e da tela cheia da entrada. **Nenhum anúncio espera pelo convite**, nem o formulário e o ATT que os liberam: é ele que espera, até 4 s pelo intersticial que está carregando e, na volta ao app, o app open. O `askForPushPermission` chamado no meio da abertura também espera o formulário e o ATT.
- **Anúncio na tela do iPhone, ou diálogo da abertura sem resposta, por mais de 3 min:** o convite daquela entrada não abre, para não ficar por cima; o da próxima entrada, sim. No `askForPushPermission`, quem pergunta nesse caso é o diálogo do sistema.
- **Anúncio que abre com o convite na tela** (com o aviso no alto, a pessoa continua usando o app): o convite sai da frente e volta quando o anúncio fecha.
- **Os segundos contam com o convite à vista** ("Agora não", `auto_hide_seconds`, `time_ms`): param com um anúncio por cima e com a pessoa fora do app.
- **`entry` não conta como entrada** a volta de um link, da loja, dos ajustes ou de uma compra que o próprio app abriu. App que sai por outro caminho que não o `Linking` avisa com `noteAppExit()`.
- `pushDialogOnOpen: false` continua valendo: o convite só aparece sozinho se o `show_on` disser `entry` ou `open`.

**Receitas** (o valor do `push_prompt`; dá para juntar umas com as outras). Para ver na tela sem pedir nada ao sistema: `showPushPromptPreview({...})`.

| Para ficar assim | Valor |
|--|--|
| o diálogo do sistema, direto | `{"type": "native"}` |
| aviso no alto · embaixo | `{"type": "notification"}` · `{"type": "notification", "position": "bottom"}` |
| folha de baixo | `{"type": "bottomsheet"}` |
| folha de vidro no iPhone e com blur no Android | `{"type": "bottomsheet", "background_effect": "glass"}` |
| folha com blur nos dois | `{"type": "bottomsheet", "background_effect": "blur"}` |
| folha de cor cheia, com o app desfocado atrás | `{"type": "bottomsheet", "overlay_blur": 40}` |
| tela inteira, com a imagem de ponta a ponta no alto | `{"type": "fullscreen", "image_url": "https://…", "image_height": 380}` |
| cartão no meio · embaixo · no alto | `{"type": "dialog"}` · `{"type": "dialog", "position": "bottom"}` · `{"type": "dialog", "position": "top"}` |
| cartão solto embaixo, com a imagem de ponta a ponta | `{"type": "dialog", "position": "bottom", "corner_radius": 38, "image_url": "https://…", "image_height": 204}` |
| o alerta do sistema, com os nossos textos | `{"type": "dialog-text"}` |
| igual ao alerta do sistema, com X e contagem | `{"type": "dialog-text", "close_button": true, "not_now_delay_seconds": 5}` |
| "Agora não" que fica · que some em 8 s · preso por 5 s, com contagem · sem ele | `{"not_now_hide_seconds": 0}` · `{"not_now_hide_seconds": 8}` · `{"not_now_delay_seconds": 5}` · `{"not_now_enabled": false}` |
| "Agora não" até a pessoa tocar nele 3 vezes | `{"not_now_limit": 3}` |
| X no lugar do "Agora não" | `{"close_button": true, "not_now_enabled": false}` |
| botões lado a lado (folha, tela inteira e cartão) | `{"buttons_layout": "row"}` |
| ícone do app no lugar do sino · sem ícone | `{"icon": "app"}` · `{"icon": "none"}` |
| outras cores, no claro e no escuro | `{"colors": {"button": "#FFD400", "button_text": "#1B1D22"}, "colors_dark": {"background": "#101010"}}` |
| no máximo uma vez por dia, da 2ª abertura em diante | `{"min_interval_hours": 24, "min_opens": 2}` |

**Imagem:** no `fullscreen` e no `dialog` ela vai de ponta a ponta, no alto. No `bottomsheet`, entra com margem e cantos redondos, abaixo da alça. O `notification` e o `dialog-text` não têm imagem.

**Botões** (1.16.0+): os do sistema, e o X também, com a cor de `colors.button`.

| | iPhone (SwiftUI) | Android (Material 3) |
|--|--|--|
| principal | o de vidro, do iOS 26 em diante; antes, o cheio | `Button` |
| "Agora não" | só o texto | `TextButton` |
| os dois do `dialog-text` | os do alerta do sistema; com `colors.button`, cheios dela | os do pedido de permissão; com `colors.button`, cheios dela |
| X | redondo, com o desenho do sistema; de vidro por cima da imagem | `IconButton`; com fundo por cima da imagem |

- **Texto comprido:** a letra diminui até 60% para caber numa linha; se nem assim couber, quebra em duas. Os do `dialog-text` só quebram, como os do sistema.
- **Binário de antes do Expo 58.1.4 no iPhone, e do 58.1 no Android** (o OTA leva a lib nova para ele também): os botões são desenhados pela lib, com as mesmas medidas. No iPhone, até o 58.0 o SwiftUI não aparecia na camada em que o convite fica, e até o 58.1.3 arrastar a partir do botão podia contar como toque; no Android, o app podia cair e o toque se perdia.
- **Arrastar a partir de um botão** (folha e aviso) fecha como em qualquer outro ponto, e não conta como toque nele.

**Vidro e blur** (1.16.0+; `background_effect` é o fundo do convite; `overlay_blur` desfoca o app atrás dele):

| | iPhone, iOS 26 em diante | iPhone antes disso | Android 12 em diante | Android mais antigo |
|--|--|--|--|--|
| `glass` | o vidro do sistema (Liquid Glass) | blur | blur | cor cheia |
| `blur` | blur | blur | o app inteiro desfocado atrás e o convite translúcido | cor cheia |
| `overlay_blur` | sim | sim | sim | não |

- **Android:** quem desfoca é o `BlurBehind`, que o `ExpoUtilsLayout` e o `_layout` padrão já põem em volta das telas. Layout próprio sem ele fica na cor cheia: `<BlurBehind><Stack /></BlurBehind>`. O aviso (`notification`) não desfoca o app, que continua em uso, e fica na cor cheia.
- **iPhone:** usa o `expo-glass-effect` (vem com o expo-router) e o `expo-blur`, se estiverem no binário; sem eles, cor cheia. Na tela inteira o vidro vira blur.
- **Cores:** com `glass` ou `blur`, `colors.background` tinge o efeito. Ela e a `colors.message` só valem se vierem junto dele ou de quem manda mais: as que o app definiu para o convite de cor cheia não entram (o fundo taparia o vidro, e o cinza da mensagem sumiria nele).
- **Escuro atrás, sem `overlay_opacity`:** com vidro ou blur é mais leve que os 50% de sempre, para o fundo não ficar cinza. No iPhone, 20% no tema claro e 48% no escuro, como no alerta do sistema; no Android, 25% e 40%.

**No app:**

```tsx
import {askForPushPermission, enablePushNotifications, getPushPermission, setPushPromptDefaults, showPushPromptPreview, whenPushPromptSettled} from "expo-utils";

// O que é deste app (ou a prop pushPrompt do ExpoUtilsLayout). Antes do Utils.prepare. O Remote Config vence.
setPushPromptDefaults({type: "bottomsheet", image: require("./assets/push.png"), waitFor: () => primeiraTela});

// No lugar do Utils.requestPushPermission(), que continua sendo sempre o diálogo do sistema.
const result = await askForPushPermission({placement: "onboarding"}); // "granted" | "already_granted" | "denied" | "blocked" | "not_now" | "dismissed" | "error"

// Botão "Ativar" que o próprio app desenha: direto ao sistema ou aos ajustes.
const on = await enablePushNotifications({placement: "home_card"});

await getPushPermission();     // "granted" | "can_ask" | "blocked" | null (não deu para ler)
await whenPushPromptSettled(); // o que o app abre depois do convite da entrada
showPushPromptPreview({type: "dialog-text", permission: "blocked", locale: "es"}); // só para ver: não pede, não conta, não registra
```

**iPhone, por cima de tudo:** o convite usa o `FullWindowOverlay` do `react-native-screens` (todo app com expo-router já tem) e aparece também sobre as telas `modal`.

**iPhone (Apple 5.1.1(iv), P-001 do `POLICY-CHECKS.md`):** a tela antes do pedido não pode ter botão "Permitir" nem saída que adie o pedido, e a Apple já recusou app nosso por isso. Por isso o botão padrão no iPhone é "Continuar". O "Agora não" e o fechar por fora continuam ligados: para tirar os dois só no iPhone, use uma condição do Remote Config com `not_now_enabled: false` e `dismissible: false`.

**Analytics:** `push_prompt_show`, `push_prompt_action` e `push_prompt_result` (formato, tela, o que a pessoa tocou, em quanto tempo e quantas vezes já viu) e a user property `push_status`. Ver `docs/ANALYTICS-EVENTS.md`.

## ⭐ Sistema de Avaliações

### Função `askForReview()`

Dispara o pedido de review conforme `review_type` do Remote Config (`store-review` | `popup` | `popup-store` | `popup-always` | `popup-store-always` | `dialog`; o `popup-store`, desde a 1.5.10, é o popup cujo botão abre a loja, com o tutorial da Play no Android). Uma função só, para botão e para tela. Quem já tocou em "Avaliar agora" (`@user_rated`): o popup de novo com `popup-always`/`popup-store-always`; nos outros tipos, o pedido nativo da loja (desde a 1.5.11; antes não aparecia nada).

```typescript
import {askForReview} from "expo-utils/utils/ask-for-review";

// Usa RC `review_show_delay` (ou 0 se ausente)
await askForReview();

// Override local: espera 3s (ignora o RC neste call)
await askForReview(undefined, undefined, 3000);

// Com textos/imagem custom + delay
await askForReview(
    {title: "...", message: "...", notNow: "...", rateNow: "..."},
    require("./assets/review.png"),
    5000,
);
```

| Parâmetro   | Tipo                 | Padrão | Descrição |
| ----------- | -------------------- | ------ | --------- |
| `texts`     | `AskForReviewTexts?` | —      | Textos do dialog (modo `dialog`) |
| `image`     | `any?`               | —      | Imagem do popup (modo `popup`) |
| `showDelay` | `number?`            | RC / `0` | **ms antes do review aparecer**. Se omitido → `remoteConfigUtils.review_show_delay` → `0` |

> **Não confundir** com `delay` do `AskForReviewOverlay` / `review_type_delay` do RC — esses controlam só o tempo até habilitar o botão **"Agora não"** no popup, não quando o card abre.

### Função openReviewURL()

Abre automaticamente a tela de avaliação da loja apropriada usando os dados já configurados no projeto:

```typescript
import Utils from "expo-utils/utils/Utils";

// Usar configurações automáticas (recomendado)
await Utils.openReviewURL();

// Forçar abertura no navegador
await Utils.openReviewURL(false);

// Verificar se abriu com sucesso
const success = await Utils.openReviewURL();
if (success) {
    console.log("Review aberto com sucesso!");
}
```

### Parâmetros

| Parâmetro           | Tipo      | Padrão | Descrição                                            |
| ------------------- | --------- | ------ | ---------------------------------------------------- |
| `preferNativeStore` | `boolean` | `true` | `true` = abre loja nativa, `false` = abre no browser |

### Dados Utilizados Automaticamente

**🤖 Android:** `Application.applicationId` (detectado automaticamente)  
**🍎 iOS:** `Application.applicationId` → busca automática do App ID via iTunes API

### Comportamento por Plataforma

**🤖 Android:**

- **Loja nativa**: `market://details?id=PACKAGE&showAllReviews=true`
- **Browser**: `https://play.google.com/store/apps/details?id=PACKAGE&showAllReviews=true`
- Detecta package automaticamente via `Application.applicationId`

**🍎 iOS:**

- **Loja nativa**: `itms-apps://itunes.apple.com/app/viewContentsUserReviews/id=APP_ID?action=write-review`
- **Browser**: `https://apps.apple.com/app/apple-store/id=APP_ID?action=write-review`
- **App ID detectado automaticamente** via iTunes API usando o bundle ID

### Busca Automática do App ID (iOS)

O expo-utils busca automaticamente o App ID do iOS fazendo uma requisição para:

```
https://itunes.apple.com/lookup?bundleId=SEU_BUNDLE_ID
```

**✅ Vantagens:**

- **Zero configuração** necessária
- **Busca automática** via iTunes API oficial
- Na verificação de update obrigatório (`checkForRequiredUpdateDialog`), faz fallback para `ios_app_id` do Remote Config se a busca automática falhar

### Retorno

- `Promise<boolean>` - `true` se abriu com sucesso, `false` se houve erro

## 🚦 Ads Somente Após o Release na Loja

### Função disableAdsIfBuildIsNewerThanStore()

Kill switch de ads por versão de loja, **fail-closed**: os anúncios só permanecem ligados com a versão da loja **confirmada** e o build local **menor ou igual** à da loja. Build mais novo que a loja (App Review, TestFlight, teste interno), app ainda **não publicado** (review da 1ª versão!), erro de rede ou timeout → ads **OFF**. Fail-open não cobriria justamente a 1ª submissão — app sem versão na loja mostraria ads durante o review.

### Ligada por padrão (desde a 1.5.4)

A checagem **roda por padrão** no boot, dentro do `prepare()`, logo após os remote configs globais serem populados. Para desligar num app, ponha `false` no plugin do expo-utils:

```json
{
    "expo": {
        "plugins": [["expo-utils", {"disableAdsIfBuildIsNewerThanStore": false}]]
    }
}
```

A flag é lida em **runtime** (como `disableWarnings`/`disableLogs`). O gate roda dentro do `prepare()`, **depois** do `setupGlobalConfigs` (que reseta os globals de ads — por isso um gate rodando por fora, em paralelo ao boot, é sobrescrito) e é **aguardado** antes do `setAppIsReady` — assim os banners (que leem `global.isAdsEnabled` uma única vez, no mount) já montam com o veredito final. Não pendura o boot: a consulta tem timeout de 5s e nunca rejeita. Com `false`, nada roda automaticamente. Até a 1.5.3 era o contrário: só rodava com `true`.

### Chamada Manual

Também dá para chamar direto, **depois** do `Utils.prepare()` (que popula os remote configs globais — se chamar antes, o `setupGlobalConfigs` sobrescreve o resultado). É memoizada (roda 1x por sessão) e resolve `true` quando os ads foram bloqueados:

```typescript
import Utils from "expo-utils/utils/Utils";

const adsBlocked = await Utils.disableAdsIfBuildIsNewerThanStore();
```

### Como Funciona

1. Lê a versão instalada de `Application.nativeApplicationVersion`.
2. Busca a versão publicada na loja:
    - **🍎 iOS**: iTunes lookup — tenta primeiro a storefront do usuário (`country=<regionCode>`, onde o app certamente existe, já que foi de onde ele instalou) e cai para a consulta global (storefront US)
    - **🤖 Android**: página do app no Play Store (o campo de versão dos dados da página, gravado com rótulo ou por posição — a 1.5.12 lê os dois; até a 1.5.11 só lia o primeiro)
    - **Válvula**: `ios_store_version` / `android_store_version` do Remote Config (bloco `utils`) — vale a **maior** entre ela e a versão lida da loja (desde a 1.5.12). Funciona com o lookup fora do ar e também por cima dele: no lançamento gradual do Play a página segue mostrando a versão antiga até os 100%. Só sobe a versão — build mais novo que as duas continua sem ads
3. **Fail-closed**: sem versão da loja confirmada, ou com build local **maior** que a loja, desliga tudo — `global.isAdsEnabled = false`, `is_ads_enabled: false` nos remote configs globais e `global.adsDisabledByStoreGate = true`. `LoadAdsManager`, app-open e `BannerAdComponent` param de exibir ads.

### Comportamento

| Cenário | Resultado |
|---|---|
| Build 1.0.1, loja 1.0.0 (review/TestFlight de update) | ads OFF |
| Build == loja (produção normal) | ads ON |
| App **não publicado** (review da 1ª versão; lookup vazio, sem chave no RC) | ads OFF |
| App não publicado, `ios_store_version: "1.0.0"` no Remote Config | ads ON (válvula de emergência/override) |
| Lançamento gradual no Play (página ainda na versão antiga), `android_store_version` = versão nova no Remote Config | ads ON na versão nova (desde a 1.5.12; antes a página vencia) |
| Play mostra "Varia de acordo com o dispositivo" (página sem versão), sem chave no RC | ads OFF + evento `expo_utils_warn` (`getStoreVersion: Play sem versão: varies`) — use a válvula |
| Sem rede / timeout / erro no lookup | ads OFF (sem rede o AdMob não serviria mesmo) |
| Dev/simulador (app não publicado) | ads OFF — em dev os ads já vêm OFF por padrão; para ver ads use o toggle do dev menu ou a chave no RC |

> 💡 `global.adsDisabledByStoreGate === true` indica que foi **o gate** que bloqueou os ads (flag própria — o `prepare()` não mexe nela). Útil, por exemplo, para esconder o espaço reservado do banner na UI.

## 🎁 Conteúdo Promocional

O expo-utils inclui um sistema completo de conteúdo promocional para promover outros apps ou conteúdos. Suporta 5 tipos de exibição, todos configuráveis via bloco `utils` do Firebase Remote Config.

### Tipos de Exibição

| Tipo | Componente | Descrição |
|------|-----------|-----------|
| `bottom-sheet` | `PromotionalContent` | Modal 65% da tela, slide-up, drag-to-dismiss |
| `card-banner-bottom` | `PromotionalContent` | Card compacto no bottom, swipe + X para fechar |
| `notification` | `PromotionalContent` | Card estilo notificação iOS, slide top/bottom, swipe-to-dismiss |
| `fullscreen` | `PromotionalContent` | Interstitial tela inteira com timer countdown |
| `banner` | `PromotionalBanner` | View inline (não é modal), dev coloca onde quiser |

### Configuração no Remote Config (bloco `utils`)

O objeto `promotional` fica dentro do bloco `utils` do Firebase Remote Config:

```json
{
    "promotional": {
        "enabled": true,
        "type": "bottom-sheet",
        "icon": "https://exemplo.com/icone-app.png",
        "name": "Meu Outro App",
        "description": "Descrição incrível do app que você quer promover",
        "buttonText": "Baixar Agora",
        "gradientColors": ["#22C55E", "#16A34A"],
        "primaryColor": "#22C55E",
        "storeUrl": "https://apps.apple.com/app/id123456789",
        "delayMs": 5000,
        "imageUrl": "https://exemplo.com/banner.png",
        "videoUrl": "https://exemplo.com/promo.mp4",
        "bannerHeight": 200,
        "showDontShowAgain": true,
        "closeBtnDelayMs": 5000,
        "shadow": { "color": "#000", "offsetY": 6, "opacity": 0.2, "radius": 16, "elevation": 12 },
        "notificationTitle": "New from My App 🚀",
        "notificationBody": "Check out our latest feature!",
        "position": "bottom",
        "targetScreens": ["/settings", "/details"],
        "nthImpression": "1+2n"
    }
}
```

> **Backward compatibility**: a chave `appmodal` continua funcionando como fallback. Se `promotional` não existir, o sistema lê `appmodal` automaticamente.

> **Gerador de JSON**: em vez de montar à mão, use o [gerador](https://pixel-logic-apps.github.io/expo-utils/) (`docs/index.html`) — cole o link da App Store/Google Play e ele preenche nome, ícone, descrição, URLs e cores, e gera o JSON de `promotional`, `appmodal` ou `cross_promo`.

### Campos da Configuração

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `enabled` | boolean | Habilita/desabilita o conteúdo promocional |
| `type` | string | Tipo de exibição: `bottom-sheet`, `card-banner-bottom`, `notification`, `banner`, `fullscreen` |
| `icon` | string | URL do ícone do app |
| `name` | string | Nome/título do app ou conteúdo |
| `description` | string | Descrição promocional |
| `buttonText` | string | Texto do botão principal |
| `gradientColors` | [string, string] | Cores do gradiente de fundo |
| `primaryColor` | string | Cor do botão principal |
| `storeUrl` | string | URL da loja para download |
| `delayMs` | number | Delay em ms antes de mostrar (default: 5000) |
| `imageUrl` | string | URL de imagem banner (substitui o gradiente) |
| `videoUrl` | string | URL de vídeo para fullscreen (requer `expo-av`). Prioridade sobre `imageUrl` |
| `bannerHeight` | number | Altura do banner em pixels (default: 200) |
| `showDontShowAgain` | boolean | Mostrar botão "Não mostrar novamente" |
| `closeBtnDelayMs` | number | Milissegundos antes do botão X aparecer no fullscreen (default: 5000) |
| `shadow` | object | Configuração de sombra: `{ color, offsetX, offsetY, opacity, radius, elevation }` |
| `notificationTitle` | string | Título do header (tipo notification). Fallback: `name` |
| `notificationBody` | string | Subtítulo do header (tipo notification). Fallback: `description` |
| `position` | string | Posição: `"top"` ou `"bottom"` (tipo notification, default: bottom) |
| `notificationCompact` | boolean | Se `true` (default), notification inicia compacto (só header) e expande ao clicar |
| `targetScreens` | string[] | Rotas onde o promotional deve aparecer (ex: `["/settings", "/details"]`). Se omitido, aparece em qualquer tela |
| `nthImpression` | string | Expressão CSS nth-child para controlar em quais visitas aparece. Ex: `"1"` (só 1x), `"2n"` (a cada 2), `"1+2n"` (visitas 1,3,5...) |

### Uso no Código

Coloque `PromotionalContent` no `_layout.tsx` (root layout) e passe o pathname para `usePromotional`. O hook auto-triggera com base em `targetScreens`, `delayMs` e `nthImpression`:

```typescript
import { usePathname } from 'expo-router';
import PromotionalContent, { usePromotional } from 'expo-utils/utils/modal-promotional-content';

export default function RootLayout() {
    const pathname = usePathname();
    const { visible, hide } = usePromotional(pathname);

    return (
        <>
            <Stack />
            <PromotionalContent visible={visible} onClose={hide} />
        </>
    );
}
```

### Banner Inline

Para o tipo `banner`, use o componente `PromotionalBanner` — é uma View inline (não modal) que o dev posiciona onde quiser:

```typescript
import { PromotionalBanner } from 'expo-utils/utils/modal-promotional-content';

function MinhaScreen() {
    return (
        <View>
            {/* Aparece somente se type === "banner" e enabled === true */}
            <PromotionalBanner />

            {/* Com estilo customizado */}
            <PromotionalBanner style={{ marginHorizontal: 16, marginTop: 8 }} />

            {/* Modo large: card com imagem de fundo */}
            <PromotionalBanner size="large" height={250} />

            {/* Sem botão fechar */}
            <PromotionalBanner showClose={false} />
        </View>
    );
}
```

**Props do PromotionalBanner:**

| Prop | Tipo | Default | Descrição |
|------|------|---------|-----------|
| `size` | `"small" \| "large"` | `"small"` | Small = row compacta, Large = card com imagem |
| `showClose` | `boolean` | `true` | Mostrar/ocultar botão de fechar |
| `height` | `number` | `200` | Altura do banner no modo large |
| `colors` | `Partial<ModalColors>` | — | Cores customizadas |
| `style` | `ViewStyle` | — | Estilo adicional do container |
| `t` | `(key: string) => string` | — | Função de tradução |

### Customização de Cores

```typescript
<PromotionalContent
    visible={visible}
    onClose={hide}
    colors={{
        overlayBackground: "rgba(0,0,0,0.7)",
        modalBackground: "#1F2937",
        handleColor: "rgba(255,255,255,0.5)",
        titleText: "#FFFFFF",
        descriptionText: "#9CA3AF",
        primaryButtonText: "#FFFFFF",
        secondaryButtonText: "#9CA3AF",
    }}
/>
```

### Suporte a Internacionalização

Use a prop `t` para traduzir textos dinâmicos com o pattern `%{key}`:

```json
{
    "promotional": {
        "name": "%{app_name}",
        "description": "%{app_description}",
        "buttonText": "%{download_button}"
    }
}
```

```typescript
import { useTranslation } from 'sua-lib-i18n';

function MyScreen() {
    const { t } = useTranslation();
    const { visible, hide } = usePromotional();

    return (
        <PromotionalContent
            visible={visible}
            onClose={hide}
            t={t}
        />
    );
}
```

### Detalhes por Tipo

**bottom-sheet** (padrão):
- Modal com 65% da tela, slide-up com spring animation
- Swipe down para fechar, overlay escuro
- Gradiente com círculos decorativos ou imagem banner

**card-banner-bottom**:
- Card compacto no bottom da tela (~140px)
- Overlay leve (0.2), swipe down + botão X para fechar
- Layout horizontal: texto à esquerda, ícone à direita
- Gradient ou imagem como background do card
- Com `imageUrl`: overlay de gradiente para legibilidade, ícone em container branco elevado

**notification**:
- Card estilo notificação do iOS com duas seções
- Header branco: ícone pequeno + `notificationTitle` + `notificationBody` + "now"
- Body: imagem de fundo (terrazzo padrão ou `imageUrl`) + gradiente overlay + título + CTA + ícone grande
- `notificationCompact: true` (default) — inicia compacto (só header), expande ao clicar com spring animation
- `notificationCompact: false` — abre já expandido com header + body
- `position: "top"` — slide de cima para baixo, swipe up para fechar
- `position: "bottom"` — slide de baixo para cima, swipe down para fechar
- Safe area respeitada em ambas posições

**fullscreen**:
- Interstitial tela inteira com fade-in
- Timer countdown visível no canto superior direito
- Botão X aparece somente após `closeBtnDelayMs` com fade-in
- Sem `imageUrl`/`videoUrl`: gradient + ícone + texto + botões
- Com `imageUrl`: imagem full-screen, tap abre storeUrl, sem botões
- Com `videoUrl`: vídeo full-screen auto-play loop (requer `expo-av`), tap abre storeUrl. Se `expo-av` não instalado, fallback para `imageUrl`

**banner** (PromotionalBanner):
- View inline, não usa Modal
- `size="small"`: layout compacto horizontal: ícone + texto + botão CTA
- `size="large"`: card com imagem de fundo, título, descrição, CTA e ícone elevado
- Botão X para dismiss (configurável via `showClose`, salva no AsyncStorage se `showDontShowAgain`)
- Pressable inteiro abre `storeUrl`

### Características

- ✅ **5 tipos de exibição** - bottom-sheet, card, notification, fullscreen e banner inline
- ✅ **Swipe para fechar** - Arraste para baixo para dispensar (bottom-sheet e card)
- ✅ **Timer countdown** - Botão X aparece após timer no fullscreen
- ✅ **Animações suaves** - Spring animations nativas
- ✅ **Banner ou Gradiente** - Escolha entre imagem ou gradiente animado
- ✅ **"Não mostrar novamente"** - Persiste preferência no AsyncStorage
- ✅ **Safe Area** - Respeita insets do dispositivo
- ✅ **Cores customizáveis** - Todas as cores podem ser sobrescritas
- ✅ **Backward compatible** - `appmodal` e nomes antigos continuam funcionando
- ✅ **Auto-traduções** - 31 idiomas para textos de UI (botão CTA, "não mostrar", "agora", etc.). Textos do remote config têm prioridade; se não definidos, usa tradução automática baseada no locale do device
- ✅ **Fullscreen Video** - Suporte a vídeo fullscreen via `videoUrl` (requer `expo-av`)

---

## 🔁 Modal de Retenção (trial cancelado, falha de pagamento, vencido…)

Oferta para quem cancelou, teve falha de pagamento ou deixou a assinatura vencer, no mesmo formato da Retention
Messaging da App Store: imagem (ou o ícone do app), título, texto, bullets opcionais, a linha da data e os cartões de
oferta. Planos: `docs/PLANO-RETENCAO-TRIAL-CANCELADO.md` e `docs/PLANO-RETENCAO-OFERTAS.md`.

**Status (08/10/2026):** a interface de todos os segmentos e ofertas está pronta, e o `showRetention()` confere as
ofertas na loja, abre o modal e **compra de verdade** (desconto, vitalício, assinatura, assinar de novo, win-back) ou
abre o resgate do código. Ainda **não existe** a detecção que abre sozinha (volta ao primeiro plano, `max_shows`,
intervalo): em produção o modal só abre quando o app chama `showRetention()`.

- **Formato**, igual nas duas plataformas (`retention.style` no Remote Config ou `style` na chamada):
  `bottomsheet` = folha embaixo, da altura do conteúdo (toque fora, arrastar para baixo ou voltar fecham);
  `fullscreen` = folha da altura da tela, com o conteúdo no meio e os botões no rodapé (no iOS é a folha nativa
  `pageSheet`). Sem nada: `fullscreen` no iOS e `bottomsheet` no Android. Árabe da direita para a esquerda, só no modal.
- **Segmentos:** `trial_cancelled`, `cancelled`, `billing_issue` (ilustração de cartão com alerta), `expired`,
  `trial_expired` e `free`. Linha da data: fim do teste (`trial_cancelled`) ou do período pago (`cancelled`).
- **Ofertas:** a 1ª da lista é o botão principal (com o cartão dela acima, quando tem); a 2ª vira um cartão tocável
  abaixo do botão, com botão próprio; as outras são ignoradas. "Agora não" sempre embaixo.
- Depois de "Reativar"/"Atualizar pagamento", o modal mostra "Já reativei"/"Já atualizei", que confere de novo no RevenueCat.
- Compra: spinner no botão tocado e os outros desligados; comprou → fecha; cancelou → volta ao normal; pendente ou
  falhou → "Pagamento pendente…" / "Não deu para concluir a compra. Tente de novo." acima do botão, e o modal continua.
- Vitalício comprado com falha de pagamento: aviso "Cancele a assinatura antiga para não ser cobrado de novo", com o
  botão que abre as assinaturas da loja.
- Não precisa de linha nova no app: o `ExpoUtilsLayout`, o `AskForReviewOverlay` e o `PromotionalContent` já montam o
  modal. App sem nenhum desses três: `<RetentionModalSlot />` no `_layout`.

| Tipo (`type`) | Botão | Cartão |
| --- | --- | --- |
| `resubscribe` | Reativar (trial/assinatura cancelados) · Atualizar pagamento (`billing_issue`) · Assinar de novo (vencidos) | só nos vencidos: preço por período |
| `discount` / `winback` | Quero o desconto / Voltar com desconto | preço novo, riscado, selo −50%, "nos 3 primeiros meses", "depois R$ 19,90/mês" |
| `subscription` | Assinar | preço por período |
| `lifetime` | Comprar vitalício | "Pague uma vez, use para sempre", preço (riscado e selo com `compare_product_id`) |
| `offer_code` | Usar código | o código em fonte monoespaçada + "válido na loja" |

### Abrir com compra de verdade

```typescript
import {showRetention} from "expo-utils";

// Segmento do RevenueCat (rc_status) + a lista de ofertas do Remote Config para ele:
const {request, reason, skipped} = await showRetention();
// Ofertas do app (nomes de retention.offers, as embutidas, o próprio tipo ou objetos no formato do Remote Config):
await showRetention({offers: ["resubscribe", "lifetime"]});
// Teste: segmento forçado (abre mesmo com Premium) e produto anterior trocado
await showRetention({segment: "expired", offers: ["resubscribe", "lifetime"], productIdentifier: "monthly"});
// Formato só desta abertura (sem ele: retention.style do Remote Config e, sem esse, o padrão da plataforma)
await showRetention({style: "bottomsheet"});
```

- Não abre (`reason`): `disabled` (`retention.enabled: false`), `rc_unavailable`, `not_retention_segment` (pagante,
  trial normal…), `premium` (Premium ativo e segmento não forçado), `no_offers` (sem lista), `no_valid_offers` (a loja
  não tinha nenhuma; o motivo de cada uma em `skipped`), `error`. Nunca lança.
- Cada oferta é conferida na loja e para em 2 válidas; a que a loja não tem é pulada (evento
  `retention_offer_unavailable`) e vale a próxima. Preço sempre da loja. Regras por tipo (iOS × Android) na seção 14 do
  `docs/PLANO-RETENCAO-OFERTAS.md`.
- Também exportados: `resolveRetentionOffers`, `purchaseRetentionOffer`, `redeemRetentionCode`,
  `findRetentionPreviousProduct`. Eventos `retention_*`: `docs/ANALYTICS-EVENTS.md`.
- No `expo-utils-lab`: bloco "Retenção — compra de verdade (loja de teste)" e `expoutilslab://retencao?live=<cenário>`.

### Testar sem loja (pré-visualização)

```typescript
import {showRetentionPreview} from "expo-utils";

showRetentionPreview();                                         // trial cancelado, variante do Remote Config
showRetentionPreview({variant: "premium_kept", locale: "ar"});  // Premium até o fim, em árabe
showRetentionPreview({segment: "billing_issue", offers: ["resubscribe", "lifetime_deal"]});
showRetentionPreview({segment: "expired", offers: ["discount_50", {type: "lifetime", compare_product_id: "lifetime"}], locale: "en"});
showRetentionPreview({segment: "billing_issue", offers: ["resubscribe", "lifetime_deal"], state: "lifetime_notice"}); // aviso pós-compra
showRetentionPreview({style: "bottomsheet"});                   // bottom sheet também no iOS (fullscreen: a folha cheia no Android)
```

Dados falsos (R$ 19,90/mês; 50% por 3 meses = R$ 9,90; vitalício R$ 59,90 contra R$ 99,90; USD fora do português) e
nenhuma chamada ao RevenueCat: os botões só registram no log (`[expo-utils] retention preview: …`) e seguem o fluxo.
Ofertas por nome (`resubscribe`/`winback` embutidas, as de `retention.offers` do Remote Config, as de exemplo
`discount_50`/`lifetime_deal`/`promo_code` ou o próprio tipo) ou como objeto no formato do Remote Config. No menu de
dev: **Simular trial cancelado**. No `expo-utils-lab`: bloco "Retenção — casos" e `expoutilslab://retencao?case=<id>`.

### Remote Config (bloco `utils`, opcional)

Sem a chave `retention`, fica desligado. A lib não tem regra própria de "quem vê o quê": cada segmento mostra só a lista
dele, na ordem; segmento sem lista não vê nada. Nomes de campo em inglês.

```json
{
    "retention": {
        "enabled": true,
        "style": "bottomsheet",
        "segments": {
            "trial_cancelled": {"offers": ["discount_50", "resubscribe"], "max_shows": 2, "min_interval_hours": 12, "reminder_hours_before_end": 24},
            "billing_issue": {"offers": ["resubscribe", "lifetime_deal"], "max_shows": 3, "min_interval_hours": 24},
            "expired": {"offers": ["winback", "discount_50", "lifetime_deal"], "max_days_after_expiration": 60},
            "free": {"offers": ["lifetime_deal"], "after_paywall_dismissals": 3}
        },
        "offers": {
            "discount_50": {"type": "discount", "ios_offer_id": "retention_50", "android_offer_tag": "retention-50"},
            "lifetime_deal": {"type": "lifetime", "product_id": "lifetime_retention", "compare_product_id": "lifetime"},
            "promo_code": {"type": "offer_code", "ios_code": "COMEBACK50"}
        },
        "image_url": "https://…/retencao.png",
        "texts": {"pt": {"billing_issue.title": "…", "offers.lifetime_deal.cta": "…"}}
    }
}
```

- **Oferta sem `product_id`:** vale para a MESMA assinatura que a pessoa tinha. **Com `product_id`:** aquele produto.
  `subscription` = uma assinatura específica pelo preço normal. `resubscribe` e `winback` não precisam estar em `offers`.
- **Textos** (`texts.<língua>`): `<segmento>.title|body|bullets|date`, `offers.<nome>.cta|title|period|terms|badge|hint`,
  `notice.title|body|cta`, `purchase.error|pending` e `dismiss`. As chaves da fase 1 (`header`, `body`, `bullets`, `cta`) continuam valendo no
  `trial_cancelled`. Ordem: Remote Config na língua → lib na língua (12 línguas) → Remote Config `en` → lib `en`.
- **Variáveis:** `{app}`, `{price}`, `{original_price}`, `{discount}`, `{period}`, `{date}`, `{code}` e `{per}` ("/mês").
  Preço com `Intl.NumberFormat` na língua da pessoa.
- **Variante** (`trial_cancelled` e `cancelled`): `is_opted_out_trial_enabled: true` → "Você ainda tem o Premium até o
  fim…"; falso ou ausente → "Os anúncios voltaram".
- **Limites da Apple** (testados nas 12 línguas, com `{app}` de 20 caracteres e preços reais): título e cada bullet até
  66 caracteres, texto até 144.
- **`style`:** `bottomsheet` ou `fullscreen`, nas duas plataformas. Sem ele (ou com o `"sheet"` da fase 1), o padrão de
  cada uma: `fullscreen` no iOS, `bottomsheet` no Android. Os eventos `retention_*` do modal levam o `style`.
- O formato da fase 1 (`max_shows`, `reminder_hours`) continua aceito. As regras de exibição
  (`max_shows`, `min_interval_hours`…) só vão valer com a detecção automática; o `showRetention` não as lê.

---

## 💬 Alert.alert nativo (Expo UI)

O app continua chamando `Alert.alert(título, mensagem?, botões?, opções?)` do `react-native`, sem mudar nada. Com o
`NativeAlertSlot` montado, a lib desenha o diálogo pelo Expo UI: no **iOS**, o `Alert` do SwiftUI
(`@expo/ui/swift-ui`); no **Android**, o `AlertDialog` do Material 3 (`@expo/ui/jetpack-compose`). Código em
`utils/native-alert.ts` (fila e mapeamento), `utils/native-alert-slot.tsx` e `utils/native-alert-dialog.ios.tsx` /
`.android.tsx`.

**Status (27/10/2026):** compila e passa nos testes da lib; ainda não foi visto no aparelho (o que conferir antes de
publicar está no playbook, seção 4.2.2).

- **Um diálogo de cada vez.** Alertas seguidos entram numa fila, e um alerta aberto dentro do `onPress` de outro aparece
  depois dele (no Android o RN abria o 2º por cima do 1º; no iOS o próximo espera meio segundo depois de o anterior
  fechar). Cada botão chama o `onPress` uma vez só.
- **Botões no Android:** sem botões, um "OK"; 1 botão vai no Confirm; 2, o 1º no Dismiss e o 2º no Confirm; 3, os dois
  primeiros no Dismiss e o 3º no Confirm (mais de 3 são cortados, como no RN). `destructive` sai na cor de erro do
  Material 3; `cancel` não muda nada, como no RN. A mensagem longa rola.
- **Botões no iOS:** `cancel` e `destructive` viram o `role` do botão do SwiftUI, e a Apple pode reordenar os botões pelo
  role. Sem botões, o "OK" do sistema, traduzido, como o RN. Dois `cancel` no mesmo alerta: só o último fica `cancel`
  (o iOS aceita um só, e o RN faz o mesmo).
- **Cor no Android:** a paleta do Material 3 (fundo e botões do diálogo) sai do `seedColor` do AppStrings, passado ao
  Host; sem ele, a cor dinâmica do aparelho (papel de parede). No iOS, o alerta é o do sistema.
- **`cancelable` e `onDismiss`:** só no Android, como no RN. O padrão é `false` (só fecha por botão); com `true`, voltar e
  toque fora fecham e chamam o `onDismiss`. No iOS o alerta não fecha tocando fora. `userInterfaceStyle` e `isPreferred`
  são ignorados nesse caminho (nenhum app usa).
- **Quando o Alert do RN desenha (com os mesmos argumentos):** alerta antes de o layout montar (boot), app sem nenhum
  slot montado e erro ao carregar ou desenhar o diálogo (vira `expo_utils_warn`; depois de um erro, o resto da sessão
  fica no Alert do RN). O `Alert.prompt` nunca passa pela lib.
- **Binário sem o módulo nativo `ExpoUI` não é coberto:** o diálogo é importado no topo, como o `glass-button.tsx`
  (botões do review e da retenção), e o `@expo/ui` lança no carregamento sem o módulo; o app cai no boot (já era assim
  desde a 1.5.1, pelo glass-button).
- **Nenhuma linha nova no app:** o `AskForReviewOverlay` monta o slot, e o `ExpoUtilsLayout` sempre renderiza o overlay.
  App sem nenhum dos dois (ex.: só com o `PromotionalContent`): `<NativeAlertSlot />` (de
  `expo-utils/utils/native-alert-slot`) no `_layout`.
- **Sem rebuild no SDK 57:** o `@expo/ui` vem com o expo-router 57, então o módulo nativo já está no binário. No SDK 58 o
  expo-router deixou o `@expo/ui` opcional: declare o `@expo/ui` no app antes de gerar o binário. A OTA com esta lib
  chega a todo binário da mesma versão do app (o Hot Updater escolhe pela versão), e no binário sem o módulo o app cai
  no boot.

---

## 🔌 Integrações Opcionais

### TikTok Ads SDK

Configuração no bloco `utils` do Firebase Remote Config:

```json
{
    "tiktokads": {
        "token": "seu_token",
        "appid": "seu_app_id",
        "tkappid": "seu_tiktok_app_id",
        "isdebug": false
    }
}
```

**Eventos rastreados automaticamente:**
- `launch_app` - A cada abertura do app
- `install_app` - Na primeira instalação

### HotUpdater (Updates OTA)

O `initHotUpdater` (chamado pelo `ExpoUtilsLayout` e pelo template do `_layout`) confere o OTA com `updateStrategy: "appVersion"` e baixa. Com `shouldForceUpdate`, a abertura espera o download e reinicia ainda no splash. Sem ele, a abertura só espera a checagem: o download segue com o app aberto e vale na próxima abertura (até a 1.5.13 ela esperava o download inteiro, que não tem limite de tempo). Funciona com as **duas gerações** do `@hot-updater/react-native` e descobre sozinho qual está instalada (`hotUpdaterGeneration()`: `checkForUpdate` estático = v0):

| | v0 (0.35/0.36, padrão do `--hot-updater`) | v1 (1.1.3+, `--hot-updater-v1`) |
|---|---|---|
| Servidor | Worker v0, URL terminada em `/api/check-update` | Worker v1 **novo** (D1 próprio), URL = raiz dele |
| `Strings.ts` | `hotUpdaterUrl` | `hotUpdaterUrl` + `hotUpdaterApiKey` (a `HOT_UPDATER_API_KEY` do `hot-updater init`, vai no `x-api-key`) |
| Plugin no `app.json` | `["@hot-updater/react-native", {"channel": "production"}]` | `["@hot-updater/expo", {"channel": "production"}]` (o `@hot-updater/react-native` 1.x não tem plugin) |

```typescript
await initHotUpdater(appStrings.hotUpdaterUrl, {apiKey: appStrings.hotUpdaterApiKey});
// v1 com instância própria do app (HotUpdater.init no módulo dela): a lib usa essa e não cria outra
await initHotUpdater(hotUpdater);
```

- **Nunca lança** e é no-op em `__DEV__`. No v1, URL de servidor v0 (`/api/check-update`) ou chave ausente viram aviso (`expoUtilsWarn`) e o OTA **não roda** — o servidor v0 não atende binário v1, e vice-versa.
- `getHotUpdater()`: no v0, o próprio `HotUpdater`; no v1, a instância em uso. `getRunningBundleId()`: o pacote que está **rodando** (lido no init — no v1 o `getBundleId()` passa a devolver o pacote baixado assim que o download termina, antes de reiniciar).
- `transitionKind: "USE_BUILTIN"` (v1): o `updateBundle()` apaga os pacotes baixados na hora e o app volta ao embutido no próximo início.
- Migrar um app para o v1 = binário novo apontando para um servidor v1 novo; o v0 continua no ar para os binários antigos (guia "Move from v0 to v1" do hot-updater.dev).

### Trendings Tracker

Configuração no bloco `utils` do Firebase Remote Config:

```json
{
    "trends_tracking_url": "https://trendings.app/api"
}
```

Rastreia instalações automaticamente na primeira abertura do app. Se `trends_tracking_url` não estiver definido, usa o fallback `https://trendings.app/api`.

### Microsoft Clarity

Configuração no bloco `utils` do Firebase Remote Config:

```json
{
    "clarity_id": "seu_project_id"
}
```

## 🔧 Dependências e Compatibilidade

### Dependências Principais Incluídas

**🔥 Firebase (v24–27, API Modular + Remote Config dual-path)**

- `@react-native-firebase/app` - Core Firebase
- `@react-native-firebase/analytics` - Analytics e eventos
- `@react-native-firebase/auth` - Autenticação
- `@react-native-firebase/firestore` - Banco de dados
- `@react-native-firebase/messaging` - Push notifications
- `@react-native-firebase/remote-config` - Configurações remotas

**📱 Expo Utilities**

- `expo-application` - Informações do app
- `expo-insights` - Monitoramento de crashes
- `expo-store-review` - Solicitação de avaliações
- `expo-tracking-transparency` - Permissões de rastreamento iOS
- `expo-updates` - Atualizações OTA

**💰 Monetização**

- `react-native-google-mobile-ads` - Sistema de anúncios Google
- `react-native-purchases` - Compras in-app e assinaturas

**🔧 Utilitários**

- `@react-native-async-storage/async-storage` - Armazenamento local
- `react-native-fbsdk-next` - Facebook SDK
- `@microsoft/react-native-clarity` - Analytics Microsoft
- `expo-navigation-bar` - Contraste da barra de navegação do Android (`enforceContrast: false`; o edge-to-edge já vem do RN ≥ 0.86 — o `react-native-edge-to-edge` foi descontinuado)

### Sistema de Peer Dependencies

O `expo-utils` usa **peer dependencies** para não duplicar bibliotecas:

✅ **Sem Duplicação**: Usa as mesmas versões do seu projeto  
✅ **Imports Dinâmicos**: Carrega apenas quando necessário  
✅ **Fallbacks Seguros**: Funciona mesmo sem algumas dependências  
✅ **Bundle Otimizado**: Não adiciona peso desnecessário

### Resolvendo Erros TypeScript

Se aparecerem erros como `Cannot find module 'expo-splash-screen'`:

**Opção 1 - Instalar dependência (Recomendado):**

```bash
npm install expo-splash-screen
```

**Opção 2 - Usar tipos mock:**

```json
// tsconfig.json
{
    "compilerOptions": {
        "typeRoots": ["./node_modules/@types", "./node_modules/expo-utils/types"]
    }
}
```

## 📋 Configuração Avançada

### Configuração Completa appConfig

```javascript
const appConfig = {
    expo: {
        slug: "meu-app",
        android: {
            package: "com.meuapp.app",
        },
        ios: {
            bundleIdentifier: "com.meuapp.app",
        },
        plugins: [
            [
                "react-native-fbsdk-next",
                {
                    appID: "1234567890",
                    clientToken: "abc123...",
                    displayName: "Meu App",
                },
            ],
            [
                "react-native-purchases",
                {
                    androidApiKey: "goog_xxx",
                    iosApiKey: "appl_xxx",
                },
            ],
            [
                "react-native-google-mobile-ads",
                {
                    androidAppId: "ca-app-pub-xxx~xxx",
                    iosAppId: "ca-app-pub-xxx~xxx",
                },
            ],
            // Plugin expo-utils é opcional, apenas para configurações avançadas
            // ["expo-utils", { "disableWarnings": true }]
        ],
    },
};
```

### AppStrings e AdUnits

Os Unit IDs de anúncios e a chave RevenueCat são definidos **localmente** no projeto (não no Remote Config). Crie o arquivo `src/constants/Strings.ts`:

```typescript
import type {AppStrings} from "expo-utils";

const appStrings: AppStrings = {
    rckey: "appl_SuaChaveRevenueCatAqui", // ou "goog_xxx" para Android
    hotUpdaterUrl: "https://SEU-WORKER.workers.dev/api/check-update", // v1: raiz do Worker v1
    hotUpdaterApiKey: "", // só Hot Updater v1: a HOT_UPDATER_API_KEY do servidor
    adUnits: {
        appOpen: "ca-app-pub-xxx/xxx",
        banner: "ca-app-pub-xxx/xxx",
        interstitial: "ca-app-pub-xxx/xxx",
        rewarded: "ca-app-pub-xxx/xxx",
    },
};

export default appStrings;
```

**Interfaces:**

```typescript
export interface AdUnits {
    appOpen?: string;
    banner?: string;
    interstitial?: string;
    rewarded?: string;
}

export interface AppStrings {
    rckey?: string;            // Chave RevenueCat (appl_ ou goog_)
    adUnits?: AdUnits;         // Unit IDs do AdMob
    hotUpdaterUrl?: string;    // Servidor do Hot Updater (v0: …/api/check-update; v1: raiz do Worker v1)
    hotUpdaterApiKey?: string; // Só Hot Updater v1: chave de cliente (x-api-key)
    metaInstallReferrerKey?: string;
    [key: string]: any;        // Campos extras opcionais
}
```

Os `adUnits` são carregados automaticamente em `global.adUnits` pela função `prepare()`. O `rckey` é usado para configurar o RevenueCat e atribuições.

### Configurações Remotas Firebase (RemoteConfigUtilsType)

Estrutura do bloco `utils` no Remote Config, acessível via `global.remoteConfigUtils`:

```typescript
interface RemoteConfigUtilsType {
    is_ads_enabled: boolean;        // Master toggle de anúncios
    min_version: number;            // Versão mínima obrigatória
    ios_app_id: string;             // Fallback App ID iOS
    review_type?: string;           // "store-review" | "popup" | "popup-store" | "popup-always" | "popup-store-always" | "dialog"
    review_type_delay?: number;     // ms até habilitar "Agora não" no popup
    review_show_delay?: number;     // ms antes do review aparecer (askForReview; override: showDelay)
    repeat_ads_count?: number;      // Ações antes de mostrar anúncio
    taichi_events?: string[];       // Ausente = 60 marcos; [] = sem emissões; lista = subconjunto
    ad_blocklist?: string[];        // Placement IDs bloqueados
    promotional?: PromotionalConfig; // Config de conteúdo promocional
    push_prompt?: PushPromptConfig; // Pedido de notificação: o diálogo do sistema ou um convite do app (1.5.16+)
    debug_screen_enabled?: boolean; // Tela de debug, com 5 toques na versão (1.17.0+). Padrão: ligada
    debug_screen_password_md5?: string; // Outra senha para ela: md5("expo-utils:" + senha)
    tiktokads?: { token: string; appid: string; tkappid: string; isdebug: boolean };
    clarity_id?: string;
    trends_tracking_url?: string;
}
```

## 🧪 TypeScript e Tipagem

### Interfaces Principais

```typescript
import type {
    AppConfig,
    AppStrings,
    AdUnits,
    RemoteConfigUtilsType,
    FacebookConfig,
    RevenueCatKeys,
    PromotionalType,
    PromotionalConfig,
} from 'expo-utils';

const myConfig: AppConfig = {
    expo: {
        slug: "meu-app",
        plugins: [...]
    }
};

const revenueCatKeys: RevenueCatKeys = {
    androidApiKey: "goog_xxx",
    iosApiKey: "appl_xxx"
};
```

### Declarações Globais Necessárias

```typescript
// No _layout.tsx de cada app
import type {RemoteConfigUtilsType} from "expo-utils/utils/types";

declare global {
    var remoteConfigUtils: RemoteConfigUtilsType;  // Tipado — configs do expo-utils (bloco "utils")
    var remoteConfigScreens: any;                  // Livre — configs de telas do app (bloco "screens")
    // global.remoteConfigs (os dois blocos juntos) já vem declarado pela lib
    var isAdsEnabled: boolean;
    var adUnits: any;
}
```

## 🎁 Recursos Incluídos

### Templates Prontos

- `_layout.tsx` - Layout principal com inicialização completa
- `index.tsx` - Tela inicial básica
- `Strings.ts` - Template de constantes do app (copiado para src/constants/)
- `AGENTS.md` - Instruções para agentes de IA (copiado para raiz do projeto)
- `CLAUDE.md` - Ponteiro `@AGENTS.md` para o Claude Code (copiado para raiz do projeto)
- `POLICY-CHECKS.md` - Regras de review que já derrubaram build, com app/versão/data da rejeição (copiado para `.claude/` do projeto e **ressincronizado** a cada install; a REGRA 6 do `AGENTS.md` manda ler antes de todo build de submissão)
- `google-services.json` - Placeholder Firebase Android
- `GoogleService-Info.plist` - Placeholder Firebase iOS
- `babel.config.js` - Config com Hot Updater plugin

### Configurações Automáticas

- `eas.json` - Configuração básica EAS Build
- `app.json` - Plugins pré-configurados
- `experiments.buildCacheProvider` - EAS Build cache
- **`extra.eas.projectId` NÃO é preenchido** — é por-projeto no EAS; um valor fixo faria um app novo apontar pro projeto EAS de outro app. Rode `eas init` (ou o primeiro `eas build`) pra linkar o app a um projeto real.
- `eas-build-cache-provider` - Adicionado às devDependencies
- `.easignore` - Ignora ios/, android/, bun.lock, etc.
- `.gitignore` - Atualizado com ios/, android/, bun.lock
- SKAdNetwork IDs - Lista completa para iOS
- Permissões - Rastreamento e notificações
- Hot Updater - babel.config.js, .env, .env.hotupdater
- Remove bloco `updates` do app.json (não necessário com Hot Updater)

### Utilitários de Desenvolvimento

- Sistema de warnings configurável
- Imports dinâmicos com fallbacks
- Verificação de dependências automática
- Estrutura de projeto organizada

## 🐞 Tela de debug (1.17.0+)

**5 toques seguidos na versão do app**, e a senha, abrem uma tela com tudo o que serve para achar um defeito. O **Exportar tudo** abre a folha de compartilhar com um arquivo de texto só: todos os dados, inteiros, e o log. Quem toca uma vez não vê nada.

| Aba | O que tem |
| --- | --- |
| **Dados** | **App:** versão, versão na loja, tela, IDs. **OTA:** qual pacote está rodando, quando foi publicado e a mensagem do deploy. **Anúncios:** ligados ou não e por quê, blocos, a conta de cada um, redes de mediação, consentimento. **Notificações:** permissão, token do FCM, tópico. **Compras**, **Remote Config** inteiro, tudo o que está **guardado no aparelho**, o **aparelho** e o **erro que fechou o app** |
| **Log** | As últimas 3.000 linhas desta abertura: console, erros, promise sem `catch`, telas, rede, eventos do Analytics, anúncios (com a cascata das redes) e o app indo e voltando |
| **Erros**, **Anúncios**, **Eventos**, **Rede** | O mesmo log, separado. Em Anúncios fica também o botão do inspetor de anúncios do Google |

**No app, a única linha é o toque na versão:**

```tsx
import {debugTap, VersionLabel} from "expo-utils";

// React Native: o VersionLabel já traz o texto ("v1.2.0 (34)") e o toque
<VersionLabel style={styles.versao} />
<VersionLabel style={styles.versao}>Versão {versao}</VersionLabel>

// Compose                                              // SwiftUI
<Text modifiers={[clickable(debugTap, {indication: false})]}>…   <Text modifiers={[onTapGesture(debugTap)]}>…
```

**O app pode pôr mais coisa lá dentro:**

```tsx
import {addDebugSection, debugLog, noteAd} from "expo-utils";

// Uma seção na aba Dados e no arquivo, lida na hora
addDebugSection("Calendário", async () => ({versao: 3, linhas: (await lerCalendario()).length}));
// Uma linha no log. O console.log também entra, sozinho
debugLog("app", "baixou o calendário", {linhas: 12});
// Só para quem usa o BannerAd do react-native-google-mobile-ads direto: os outros anúncios já entram
<BannerAd
    unitId={id}
    onAdLoaded={(data) => noteAd("banner", id, {type: "loaded", data})}
    onAdFailedToLoad={(error) => noteAd("banner", id, {type: "error", error})}
    onAdImpression={() => noteAd("banner", id, {type: "impression"})}
    onAdClicked={() => noteAd("banner", id, {type: "clicked"})}
    onPaid={(data) => noteAd("banner", id, {type: "paid", data})}
    …
/>
```

- **Só olha.** Não pede permissão, não pede nem atrasa anúncio, não muda nada no app e não manda nada para lugar nenhum: o arquivo só sai quando a pessoa toca em Exportar.
- **Senha:** a mesma em todo app, já dentro da lib, e pedida uma vez a cada abertura do app. Aqui só existe o hash, porque o repositório é público: nunca escreva a senha em código, documento ou commit. Para trocar sem soltar versão, `debug_screen_password_md5` no bloco `utils`: `printf 'expo-utils:%s' 'SENHA' | md5`.
- **Ela só segura curioso:** é curta, e o hash está à vista. Por isso chave, senha e token de acesso saem como `[oculto]`, na tela e no arquivo, também para quem entra, e o corpo das chamadas de rede não é guardado. O que esconde é o nome do campo (`senha`, `token`, `api_key`, `…_key`…) ou a cara do valor. O token do FCM aparece de propósito: é com ele que se manda uma notificação de teste para aquele celular.
- **Desligar:** `"debug_screen_enabled": false` no bloco `utils`.
- **App Store:** a regra 2.5.19 proíbe função escondida ou sem explicação. Ao enviar, explique a tela nas notas da revisão ("5 taps on the app version open a diagnostics screen"). O revisor só abre com a senha: escrevê-la ali é decisão do dono do app.
- **Versão em SwiftUI numa tela que abre como janela** (`presentation: "modal"`): ponha um `<DebugSlot />` nessa tela. Com o `VersionLabel` não precisa.
- **Texto pequeno, ou perto de um anúncio:** aumente a área do toque com `padding` antes dele (no SwiftUI, mais `contentShape(shapes.rectangle())`), senão o dedo erra a versão.
- **Pegar o arquivo pelo Mac** (o Exportar grava no cache do app antes de abrir a folha):
  - simulador: `ls "$(xcrun simctl get_app_container <udid> <bundle id> data)/Library/Caches"/debug-*.txt`
  - emulador: `adb root` e `adb pull /data/data/<pacote>/cache/`
- **O que não tem:** o log nativo (logcat, Console do Mac), o que aconteceu antes desta abertura (fora o último erro de JavaScript que fechou o app) e a queda no código nativo, que só o Crashlytics vê.

## 🚨 Suporte a Warnings e Logs

Para suprimir warnings e/ou logs do expo-utils, adicione a configuração no seu `app.json` (opcional):

```json
// app.json
{
    "expo": {
        "plugins": [
            [
                "expo-utils",
                {
                    "disableWarnings": true, // Suprime warnings
                    "disableLogs": true, // Suprime console.log (opcional)
                    "firebaseLogLevel": "error", // Cala o log nativo do Firebase iOS (opcional)
                    "analyticsAdSupport": false, // Desliga IDFA/AdSupport no Analytics iOS (default: true)
                    "analyticsOnDeviceConversion": false // Desliga on-device conversion (default: true)
                }
            ]
        ]
    }
}
```

**Configurações disponíveis:**

- `disableWarnings: true` - Suprime todos os warnings (`console.warn`) do expo-utils (runtime)
- `disableLogs: true` - Suprime todos os console.log do expo-utils (útil em produção, runtime)
- `firebaseLogLevel: "error"` - **Opt-in.** Cala o log **nativo** do Firebase SDK no iOS (ex.: `[FirebaseAnalytics][I-ACS...]`). No **prebuild** o plugin gera/mergeia `react-native.app_log_level` num `firebase.json` na raiz do projeto — você **não precisa criar esse arquivo na mão**. Valores: `"error" | "warn" | "info" | "debug"` (ou `true` = `"error"`). Preserva outras chaves do `firebase.json` e não sobrescreve um `app_log_level` definido manualmente. _Não_ silencia os logs `RNFB...[Line N]` (esses são debug-only e somem em release).
- `analyticsAdSupport` - **Ligado por padrão** (apps ads-first). No **prebuild** injeta `$RNFirebaseAnalyticsEnableAdSupport = true` no `Podfile` iOS → linka `AdSupport.framework`, dando ao Firebase Analytics acesso ao IDFA (demografia/interesses no iOS, como no Android). ⚠️ Coleta IDFA em **produção**: precisa de ATT (expo-utils já pede) + IDFA declarado no privacy manifest/App Store. Inócuo em apps com AdMob (IDFA já coletado). **Desligue num app sem ads** com `"analyticsAdSupport": false`. Precisa `prebuild --clean` + rebuild.
- `analyticsOnDeviceConversion` - **Ligado por padrão.** No **prebuild** injeta `$RNFirebaseAnalyticsGoogleAppMeasurementOnDeviceConversion = true` no `Podfile` iOS → adiciona o pod `GoogleAdsOnDeviceConversion` (resolve o log `[FirebaseAnalytics] Failed to initiate on-device conversion measurement... dependency does not support this feature`). Desligue com `"analyticsOnDeviceConversion": false`. _Obs.:_ feito via Podfile (não via config plugin do `@react-native-firebase/analytics`, que **não existe na v24** e quebraria o prebuild). Precisa `prebuild --clean` + rebuild.
- `mediation` - **Ligado por padrão com 4 redes**: **AppLovin, Meta Audience Network, Unity Ads e Pangle**. O catálogo tem outras 5 disponíveis que **só entram se você pedir pelo nome** — `liftoff` (alias `vungle`), `mintegral`, `bidmachine` (alias `appodeal`), `moloco` e `bigo` —, para o build não engordar sozinho quando o catálogo crescer. No **prebuild** injeta os adapters no `android/app/build.gradle`, os repositórios Maven de Mintegral/Pangle no `android/build.gradle` e os pods no `ios/Podfile` — nada de mexer em Podfile/Gradle na mão nem plugin local no app. As versões vêm de `data/mediation_adapters.json` (as do RNGMA 17.4.0) e são **pinadas**: cada pod exige um `Google-Mobile-Ads-SDK ~> X` e o RNGMA pina o dele (16.x: 13.5.0; 17.4.0: 13.10.0). Onde o pod novo não serve ao RNGMA 16.x (hoje o Pangle, que do 8.2.0.7 em diante exige `~> 13.6`), o plugin lê o RNGMA instalado e usa sozinho a versão antiga (`compat` no catálogo). Desligue com `"mediation": false`, escolha as redes com `"mediation": ["applovin", "meta"]` ou troque versão com `"mediation": {"applovin": "13.6.3.0"}` (string vale pras duas plataformas; use `{"ios": "…", "android": "…"}` pra separar).

**SDK da rede vem junto:** no Android quase todo adapter declara o SDK da rede no POM — **menos o da Unity** ("This build does not contain the UnityAds SDK"): sem o SDK o app vai só com o adapter e a Unity fica com **0% de match** no bidding (visto num APK de produção em 06/10/2026). Desde 07/10/2026 o catálogo acrescenta `implementation("com.unity3d.ads:unity-ads:4.20.1")` logo após o adapter (`android.extraArtifacts` em `data/mediation_adapters.json`; versão = a do "built and tested with" do adapter 4.20.1.0). Trocar a versão do adapter da Unity troca a do SDK junto (`4.21.0.0` → `4.21.0`). App que já declarava o SDK numa chave própria (ex.: `"unity-sdk": {"android": {"artifact": "com.unity3d.ads:unity-ads", "version": "4.19.0"}}`) pode tirar a chave — se ficar, sai **uma** linha só e a versão do app.json vence a do catálogo. No iOS todo pod já puxa o SDK pelo CocoaPods. Conferir de novo ao subir versão: `node scripts/check-mediation-poms.js` (lê os POMs no Google Maven e os podspecs no CocoaPods, e confere a restrição `Google-Mobile-Ads-SDK` da versão escolhida para o RNGMA 16.x e para o 17.4; não roda nos testes).

**O build confere o SDK de cada rede (desde a 1.5.3):** com a mediação ligada, o plugin acrescenta uma conferência que **para o build** se alguma rede ligada ficar sem o SDK dela — no Android, uma task do Gradle antes do Release (`expoUtilsConferirSdksDaMediacaoRelease`, olha as dependências resolvidas); no iOS, o `post_install` do Podfile (olha os pods instalados). Mensagem: `[expo-utils] Mediação sem o SDK da rede: Unity Ads (com.unity3d.ads:unity-ads)…`. O SDK esperado de cada rede está no catálogo (`android.sdk`, `ios.sdkPod`). Rede definida inteira no app.json pode informar os dois campos; sem eles ela entra, mas não é conferida (o prebuild avisa). Desligue com `"mediationSdkCheck": false`.

**Rede fora do catálogo:** defina inteira no `app.json` — não precisa mexer na lib. Vale para qualquer ad source do AdMob, e definição só de uma plataforma é aceita (injeta só nela):

```jsonc
["expo-utils", {
  "mediation": {
    "applovin": "13.6.3.0",                                  // do catálogo
    "moloco": {                                              // rede nova
      "android": {"artifact": "com.google.ads.mediation:moloco", "version": "4.11.0.0"},
      "ios": {"pod": "GoogleMobileAdsMediationMoloco", "version": "4.9.0.0"}
    },
    "mintegral_privado": {                                   // com repositório próprio
      "android": {"artifact": "com.exemplo:adapter", "version": "1.0.0", "mavenRepo": "https://repo.exemplo.com/maven"}
    }
  }
}]
```

Antes de fixar a versão do **pod**, confira a restrição `Google-Mobile-Ads-SDK ~> X` dele contra o GMA que o RNGMA do app pina (16.x: **13.5.0**; 17.0–17.2: 13.6.0; 17.4.0: **13.10.0**) — foi assim que o Pangle 8.2.0.7+ (que exige `~> 13.6`) derrubaria o `pod install` no RNGMA 16.x. Requer `react-native-google-mobile-ads >= 16.4.0` e `prebuild --clean` + rebuild. No Android o plugin também exclui automaticamente a cópia do TikTok Business SDK que o Pangle embute quando o app tem `expo-tiktok-ads-events` (senão o build morre em `checkReleaseDuplicateClasses`). ⚠️ **Adapter no build não serve ad sozinho**: cada rede precisa de conta própria + grupo de mediação configurado na UI do AdMob; sem isso só pesa o build. **Custo medido** em app real (APK release universal): 127,5 MB sem mediation → 140,5 MB com 6 redes → 148,8 MB com 9. As 4 do default ficam em torno de **+9 MB**.
- `firebaseDisableSPM` - **Automático pela versão do RNFirebase do app** (não precisa pôr no `app.json`). Com o RNFirebase **v24–26** injeta `$RNFirebaseDisableSPM = true` no `Podfile`: do v25 em diante o Firebase iOS vem por Swift Package, e com `useFrameworks: "static"` (que o CLI configura) o `pod install` **aborta**: _"[react-native-firebase] SPM + static linkage is not supported"_. Com o RNFirebase **v27+** não injeta: o Firebase iOS 13 só existe por Swift Package (exige `useFrameworks: "dynamic"`) e a global é que faz o `pod install` falhar. `true`/`false` força um dos dois.
- `umpDebugGeography` / `umpTestDeviceIds` - **Opt-in, só para QA.** Força o formulário de consentimento do UMP a aparecer fora da Europa: `"umpDebugGeography": "EEA"` (ou `"REGULATED_US_STATE"`, `"OTHER"`, `"DISABLED"`) + `"umpTestDeviceIds": ["<id do device no log do SDK>"]`. Em produção deixe fora do app.json.
- `usageDescriptions` - **Ligado por padrão.** No **prebuild** injeta no `Info.plist` as purpose strings de privacidade que SDKs comuns exigem (`expo-image`/`expo-video`/`expo-file-system` e o `FBSDKShareKit` referenciam a galeria) — resolve o **ITMS-90683** ("Missing purpose string") na submissão à App Store. Adiciona `NSPhotoLibraryUsageDescription`, `NSPhotoLibraryAddUsageDescription` e `NSCameraUsageDescription` **só se você ainda não definiu** (preserva o que está no `app.json` `ios.infoPlist`). Texto base em **inglês**; a tradução por idioma vem do `--languages` (via `expo.locales` → `InfoPlist.strings`). Desligue tudo com `"usageDescriptions": false`, ou por chave: `"usageDescriptions": { "NSCameraUsageDescription": false }` (ou passe uma string pra trocar o texto). **Android não tem equivalente** — o ITMS-90683 é só do iOS.
- `androidR8KeepRules` - **Ligado por padrão.** No **prebuild** Android acrescenta ao `android/app/proguard-rules.pro` (bloco `expo-utils-r8-keep-rules`) três regras do R8 com o construtor vazio: `-keep class * extends androidx.room.RoomDatabase { void <init>(); }`, `-keep class * extends androidx.work.InputMerger { void <init>(); }` e `-keep public class * extends androidx.glance.appwidget.action.ActionCallback { void <init>(); }`. O SDK 58 liga o R8 no Release, e o AGP 9 deixou de manter o construtor vazio de uma classe mantida por `-keep class A`. O WorkManager que o `play-services-ads` traz (com o Room) ainda escreve as regras sem o construtor: sem este bloco o app **fecha ao abrir** ("Failed to create an instance of ... WorkDatabase") e os jobs do WorkManager falham. O Glance (widgets, ex.: voltra) cria os callbacks dos botões do mesmo jeito. Regra de biblioteca que o app não tem não casa com nada. Desligue com `"androidR8KeepRules": false` (não desligue o R8 para contornar).

**Nota**: O plugin expo-utils é completamente opcional. O projeto funciona normalmente sem ele.

## ⚠️ Notas Importantes sobre iOS

### Ordem de Permissões

O iOS tem um comportamento específico com diálogos de permissão:

1. **Diálogos são exibidos "out of process"** - fora do processo do app
2. **Quando um diálogo aparece, o app entra em estado `inactive`** (no iOS 26 e anteriores)
3. **O ATT só aparece com o app `active` e sem outro pedido de permissão pendente.** Fora disso o iOS descarta o
   pedido em silêncio: o retorno chega em milissegundos como `not-determined`, igual a "nunca perguntado", e a doc da
   Apple manda pedir de novo. O `expo-tracking-transparency` pede uma vez só.

No Android, o RN guarda um listener de permissão só. Um 2º pedido feito antes de o 1º diálogo pausar a Activity troca o
listener e a resposta do 1º se perde. Se o 1º era do Expo (ex.: `expo-location`), a promessa nunca resolve e todo pedido
do Expo depois dela fica parado até a próxima abertura; uma tela que espera essa promessa fica sem responder ao toque.

**Regra do expo-utils (uma só, para ATT e notificação, iOS e Android — `utils/permission-gate.ts`):**
- Ordem: UMP → ATT → notificação, depois do 1º frame (`Utils.handleReady`). É a padrão; o app pode mudar com `dialogOrder`
  (seção "Diálogos na abertura").
- Pede com o app ativo (`AppState === 'active'`). Se não estiver (alerta de outro pedido na frente, diálogo do app,
  tela dividida no iPad), espera o evento de "ficou ativo" do AppState — nunca um temporizador.
- Lê o status antes (ATT e notificação no Android, leituras que não penduram) e nunca pede o que já foi respondido. A
  notificação no iOS pede direto: a leitura dela (`getNotificationSettings`) às vezes não voltava e a notificação não era
  pedida naquela abertura; já respondida, o iOS devolve a resposta sem mostrar nada.
- Pedido descartado (ATT volta `undetermined`) ou cancelado (Android: negado sem o diálogo aparecer) → pede de novo no
  próximo "ficou ativo", até 3 vezes por abertura. A próxima abertura tenta de novo.
- Um pedido por vez, na trava única (abaixo), e a notificação só é pedida **depois do fim do ATT** (resposta ou 3
  pedidos perdidos), sem limite nessa espera: mesmo com o ATT na tela além do limite, ou com o app fora de `active` e os
  dois esperando o mesmo "ficou ativo", a notificação não sai junto nem antes dele.
- Todo pedido tem limite de tempo, e a cadeia espera no máximo 20s: se a resposta não vem, ela segue (Facebook,
  atribuição, TikTok e o diálogo de update não travam). ATT concedido depois disso avisa o Facebook
  (`setAdvertiserTrackingEnabled(true)`) e recoleta os identificadores da atribuição.
- Com o ATT pendente (sem resposta e o UMP ainda rodando antes dele, ou nova tentativa armada), o anúncio de abertura
  não aparece naquela volta ao app. Com o UMP depois de outro diálogo (`dialogOrder`), também não com o formulário dele
  pendente (da consulta até a resposta).
- Telemetria: `consent_flow` traz `att_attempts` e `push_attempts` (ver `docs/ANALYTICS-EVENTS.md`).

**Pedido de permissão do app: `Utils.withPermissionPrompt`.** Todo pedido do app que possa sair na abertura passa pela
mesma trava de ATT e notificação da lib:

```ts
import {Utils} from "expo-utils"; // ou {withPermissionPrompt}

const {status} = await Utils.withPermissionPrompt(() => Location.requestForegroundPermissionsAsync());
```

- Uma permissão de cada vez, nos dois sistemas. Quem pede primeiro vai primeiro: sem ordem fixa e sem reserva de lugar.
  Com a home pedindo localização ao montar, a ordem fica localização → ATT → notificação. Com `appDialogsAfterOpen: true`
  (opção do prepare), o pedido espera os diálogos da abertura: com `dialogOrder: ["att", "push", "ump"]`, ATT →
  notificação → localização (na Europa, ATT → notificação → formulário do UMP → localização).
- Espera a vez e o app ativo (por evento, sem temporizador), roda `fn` e solta a trava. `Utils.requestPushPermission()`
  já passa por ela.
- Em `fn` vai só o pedido, sem rede nem outra permissão dentro.
- O limite é de 20s no Android e 60s no iOS, e só corre com o app ativo: com o diálogo tirando o app de `active`
  (Android e iOS 26), ele não corre e nada sai por cima. No limite a trava solta para o próximo pedido.
  - iOS: quem pediu continua esperando a resposta de verdade por mais 60s (com o app ativo). No iOS 27 o alerta não tira
    o app de `active`: se a pessoa deixar o alerta aberto além dos 60s, o próximo pedido sai por cima dele (como sem a
    trava), e o "Permitir" que vier depois vale. Sem resposta nem assim (promessa pendurada), rejeita. Exceções: com
    `appDialogsAfterOpen`, o pedido do app espera a resposta do ATT e da notificação da abertura; com o UMP depois de
    outro diálogo, o formulário também (seção "Diálogos na abertura", "Limites").
  - Android: estourar com o app ativo é promessa pendurada; ela **rejeita**: trate como "sem permissão", com
    `try/catch`.

**Sem espera fixa.** Até a 1.5.6 a lib segurava o splash 3s, esperava mais 2s até a cadeia, e o ATT esperava 1s e "até
4s pelo `active`, depois pede mesmo assim". Os 3s eram para o ATT (às vezes o app abria e o prompt não aparecia), mas
eram gambiarra: o splash não bloqueia o ATT (o alerta do iOS aparece por cima dele) e nenhuma espera garante o app
ativo — elas só afastavam, por acaso, o pedido da lib do alerta de localização e do ATT que a home pede ao montar.
Não recoloque espera fixa no app nem na lib. Pedido de ATT próprio do app não é necessário, porque a lib já pede. Se ficar,
passe por `withPermissionPrompt`: fora da trava, ele pode ser descartado pelo iOS se sair com outro alerta na tela.

### Ordem de Inicialização de SDKs

O Facebook SDK **DEVE** ser inicializado antes do RevenueCat para que `getAnonymousID()` funcione corretamente. O expo-utils já gerencia essa ordem automaticamente.

## 🔄 Compatibilidade Firebase v24–27

Compatível com a **API modular** do React Native Firebase v24+ e com a API de instância do **v25** (Remote Config sem `setConfigSettings`/`setDefaults` modulares). No **v27** (SDK 58) o Firebase iOS 13 só vem por Swift Package: frameworks **dinâmicos** no iOS e Kotlin ≥ 2.4.0 no Android — o `--fix-ios-build` e o plugin (`$RNFirebaseDisableSPM`) escolhem a configuração pela versão instalada no app:

✅ Não usa métodos deprecated  
✅ Imports modulares otimizados  
✅ Inicialização moderna  
✅ Sem warnings de compatibilidade

```typescript
// Exemplo de uso moderno automático
import {getAnalytics, logEvent} from "@react-native-firebase/analytics";
import {getRemoteConfig, fetchAndActivate} from "@react-native-firebase/remote-config";

// Tudo já configurado automaticamente pelo Utils.prepare()
```

## 📖 Exemplos de Uso Completo

### Projeto Básico com Anúncios

```typescript
// _layout.tsx
import Utils from 'expo-utils/utils/Utils';
import appStrings from '../constants/Strings';
import appConfig from '../../app.json';

export default function RootLayout() {
    const [appIsReady, setAppIsReady] = useState(false);

    useEffect(() => {
        global.isAdsEnabled = !__DEV__;
        Utils.prepare(setAppIsReady, appConfig, appStrings);
    }, []);

    return appIsReady ? <Stack /> : null;
}

// Qualquer tela
import LoadAdsManager from 'expo-utils/utils/LoadAdsManager';
import BannerAdComponent from 'expo-utils/utils/banner-ad';

function MinhaScreen() {
    const showAd = async () => {
        await LoadAdsManager.showInterstitial();
    };

    return (
        <View>
            <Button onPress={showAd} title="Mostrar Anúncio" />
            <BannerAdComponent />
        </View>
    );
}
```

### Projeto com Monetização Completa

```typescript
// src/constants/Strings.ts
import type {AppStrings} from "expo-utils";

const appStrings: AppStrings = {
    rckey: "appl_SuaChaveRevenueCatAqui",
    adUnits: {
        appOpen: "ca-app-pub-xxx/xxx",
        banner: "ca-app-pub-xxx/xxx",
        interstitial: "ca-app-pub-xxx/xxx",
        rewarded: "ca-app-pub-xxx/xxx",
    },
};
export default appStrings;

// _layout.tsx
import appStrings from "../constants/Strings";

useEffect(() => {
    global.isAdsEnabled = !__DEV__;
    Utils.prepare(setAppIsReady, appConfig, appStrings);
}, []);

// Verificação de premium
import AsyncStorage from "@react-native-async-storage/async-storage";

const checkPremium = async () => {
    const isPremium = await AsyncStorage.getItem("@isPremium");
    if (isPremium === "true") {
        // Usuário é premium - não mostrar anúncios
    }
};
```

### Uso das Traduções

```typescript
import { getLocalizedMessages } from 'expo-utils';

function UpdateScreen() {
    const messages = getLocalizedMessages();

    return (
        <View>
            <Text>{messages.updateRequired}</Text>
            <Text>{messages.updateMessage}</Text>
            <Button title={messages.updateNow} />
        </View>
    );
}
```

### Abertura de Tela de Avaliação

```typescript
import Utils from "expo-utils/utils/Utils";

// Uso simples - detecta tudo automaticamente
await Utils.openReviewURL();

// Forçar abertura no browser
await Utils.openReviewURL(false);
```

## 🤝 Contribuição

Este projeto é mantido pela [Pixel Logic Apps](https://github.com/Pixel-Logic-Apps). Contribuições são bem-vindas!

## 📄 Licença

ISC License - veja o arquivo LICENSE para detalhes.

---

**💡 Dica**: Execute `npx expo-utils-install --new` em um projeto novo para ver toda a magia acontecer!
