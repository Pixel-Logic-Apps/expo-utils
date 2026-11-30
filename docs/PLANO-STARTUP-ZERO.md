# Plano do startup quase zero e do splash animado

Data: 20/10/2026, atualizado em 21/10/2026. Status: **análise**, sem ok para codar. Nada foi implementado no repo nem nos
apps. A medição rodou no `expo-utils-lab` com mudanças temporárias, já desfeitas (conferido com `cmp` e `sha256`). Cada
proposta passou por um revisor cético; o que foi medido e o que não foi está na
[seção 10](#10-o-que-foi-verificado-e-o-que-não-foi).

**Alvo (21/10/2026):** tudo isto entra na **próxima versão da lib**, que sobe para o Expo 58 com todas as dependências
atualizadas e binário novo em cada app. Nada é para resolver por OTA nos binários atuais. A pesquisa de libs novas, Hot
Updater 1.1 e Firebase para essa versão está na [seção 13](#13-próxima-versão-da-lib-o-que-as-libs-novas-mudam).

## Em português simples

- **Cold start:** abrir o app com o processo morto (quem toca no ícone depois de um tempo).
- **1º frame:** o primeiro desenho do app depois do splash. No Android é o `Displayed` do logcat e o TTID do Android vitals.
- **Tela útil:** a home pronta para usar. Vem depois do 1º frame quando a home espera rede, anúncio ou paywall.
- **Espera fixa:** um `setTimeout` que segura o splash sem esperar nada de verdade.
- **OTA forçado:** bundle do Hot Updater publicado com `-f`. Hoje a lib baixa e recarrega o app ainda no splash.
- **Cache do Remote Config:** os valores que o Firebase já guardou no aparelho na abertura anterior.
- **Overlay do splash:** uma tela em JS idêntica ao splash nativo, que entra no lugar dele e pode animar.

## 1. Resumo

Medido no build release do `expo-utils-lab` (emulador Android Pixel_10a, Android 17, 10 aberturas a frio intercaladas):

| | 1º frame (mediana) | Faixa |
| --- | --- | --- |
| Hoje (lib 1.5.1) | **4.621 ms** | 4.079–4.911 |
| Sem as 3 esperas (ablação) | **625 ms** | 456–819 |
| Proposto com a regra do dono: Remote Config fresco do Firebase antes de mostrar | **~1,6 s** (soma das fases medidas) | — |
| Proposto com remote próprio na borda (13.8) | **~0,9 s** (estimado; ~0,6 s com a busca começando no nativo) | — |

**Regra do dono (21/10/2026):** o app só aparece com todas as configurações do Remote Config da abertura carregadas da
rede; nada aparece e some (4.3). Por isso a 2ª espera abaixo **fica**, e o ganho do plano no lab é de ~3,0 s (4,6 → ~1,6 s),
não de ~4,0 s. O que falta tirar dela vem de encurtar a ida à rede (13.8).

As 3 esperas tiradas na ablação:

1. `setTimeout(3000)` no `Utils.handleReady`, antes do `SplashScreen.hideAsync()`: **3.012 ms medidos**. O commit
   (`0bf2d78`, 22/06/2026) não registra motivo, mas o motivo existia: o ATT (dito pelo dono em 06/11/2026 — às vezes o
   app abria e o ATT não aparecia). **Correção (07/11/2026): "sem motivo" estava errado.** Era gambiarra para o ATT: o
   splash não bloqueia o ATT e a espera só afastava, por acaso, o pedido da lib do alerta de localização e do ATT da
   home. A causa e a correção estão na seção 4.6 (portão de permissões, lib 1.5.7).
2. `await fetchAndActivate` do Remote Config com intervalo 0, ou seja rede em toda abertura: **~990 ms medidos**.
3. `await initHotUpdater` antes do `prepare`: 7 ms no lab, que tem URL de placeholder. Nos workers reais o check custa
   **335–638 ms de mediana** (curl do Mac, rede fixa) e, com bundle novo, a lib espera o download inteiro e recarrega.

Leituras honestas desse número:

- É o melhor caso: emulador num Mac M4, home de botões de teste, OTA de placeholder, push já concedido, sem gate da loja e
  sem fontes. A ablação foi atalho de medição, não código publicável (ver as condições na seção 4).
- O que sobra (~600 ms) é nativo + avaliação do bundle (~430 ms) e o boot local da lib (~150 ms). Esse é o piso sem mexer
  em nativo. Em aparelho real ele é maior; **não foi medido** em aparelho, em iOS nem em 4G.
- "Zerar" não existe: o que dá para tirar são as esperas artificiais e a rede do caminho crítico. O 1º frame fica no piso
  de nativo + JS.
- A **tela útil** depende de cada app: spinner do TSE no `expo-resultado`, catálogo do `expo-bobbie-goods`, intersticial e
  paywall no cold start de quatro apps. A lib não zera isso sozinha (seção 6).

O splash animado proposto não precisa de arte nova nem de dependência: um overlay em JS desenha os **mesmos recursos**
que o `expo-splash-screen` já gera em todo app (`splashscreen_logo` no Android, `SplashScreenLogo` no iOS) e troca de lugar
com o nativo sem emenda. Com o boot rápido, ele **pula** a animação (sair animando atrasaria o conteúdo); com o boot lento
(1º install, rede ruim, aparelho fraco), o logo anima até a home ficar pronta.

## 2. Linha do tempo medida

Mediana de cada fase (ms), bateria principal intercalada, n=10 por cenário.

| Fase | Hoje | Sem as 3 esperas |
| --- | ---: | ---: |
| Nativo, do toque ao início do bundle JS | 288 | 272 |
| Avaliação do bundle até o `_layout` + 1º render (null) | 173 | 155 |
| Hot updater (placeholder no lab) | 7 | 1 |
| Remote Config | 1.022 (rede) | 75 (cache) |
| Resto do `prepare` + render da Stack | 51 | 46 |
| **Espera fixa do `handleReady`** | **3.012** | 0 |
| Do `hideAsync` ao 1º frame | 68 | 41 |
| **Total até o 1º frame** | **4.621** | **625** |

As fases somam 589 ms no "depois" porque mediana de partes não soma a mediana do total. Réplicas do "depois": 573 e
752 ms (o host estava carregado; ruído de ±200 ms). Compilação AOT completa (`-m speed`) não mudou nada (593/651 ms).

1ª abertura depois de instalar, sem cache de nada e sem OTA (hoje, mediana dos marcadores nas 4 aberturas pós-instalação
do lab): nativo 477 ms, JS até o 1º render 345 ms, Remote Config na rede com criação do Firebase Installation 1.581 ms,
render 77 ms, espera fixa 3.005 ms, 1º frame em **5.567 ms**. Com o desenho final (rede só neste 1º install, sem a espera
fixa), estimado: home pronta em ~2,5 s, com o splash animado cobrindo de ~0,85 s até lá. Num app com servidor de OTA real,
hoje soma ainda o check (0,3–1,1 s); no desenho final ele sai do caminho. A saída de renderizar com a config embutida no
build (~0,97 s estimado) foi descartada pela regra do dono de 21/10/2026 (4.3): a 1ª abertura também espera a config da
rede. Com um remote próprio sem Installation (13.8), estimado ~1,3 s.

1ª abertura sem cache **com** OTA forçado (estimado: os marcadores medidos acima + check medido do Mac + bundle a 10 Mbps +
reload + 2º check): hoje ~9,1 s no `expo-titulo-eleitor` (2,31 MB) e ~12,1 s no `expo-eleicao` (5,71 MB). Proposto, com o
OTA valendo na próxima abertura: ~2,5 s (~1,3 s com remote próprio). Proposto esperando o OTA (orçamento de 5 s) e
recarregando antes do `prepare`: ~6,0 s no titulo e ~9,0 s no eleicao. É a decisão 4 da seção 8.

Fora do lab:

- `expo-resultado` (logcat de release em emulador, 03/10, salvo no repo): TTID de **5,9–6,5 s**. Divisão: ~0,5 s até o JS,
  1,5–2,2 s de OTA + Remote Config, 0,5–1,3 s do gate da loja, ~3,15 s de espera fixa. Num dos cold starts a 1ª janela
  desenhada foi o intersticial da home (+6,2 s), seguido de um app-open; a home ficou livre ~19,6 s depois do processo.
- `expo-eleicao` (logcat de QA, emulador carregado): ~10 s do processo até o splash sumir na 1ª abertura.

No Android a espera inteira entra no TTID oficial: o `expo-splash-screen` 57 segura o desenho da Activity com um
`OnPreDrawListener` que devolve `false` até o `hide` (`SplashScreenManager.kt:64-72`). No iOS a métrica da Apple para no 1º
frame, que já é o splash, e não vê a espera; o usuário vê.

## 3. O que segura o splash hoje

Na ordem em que acontece (lib 1.5.1; o caminho do splash é o mesmo da 1.1.14 em diante):

| # | Passo | Onde | Custo | Por que existe |
| --- | --- | --- | --- | --- |
| 1 | Avaliação de todos os imports do `_layout` | `ExpoUtilsLayout.tsx`, `templates/RootLayout.tsx` | ~130 ms medidos (bundle inteiro) | Regra de imports no topo; o Metro do Expo 57 não tem modo lazy |
| 2 | `await initHotUpdater` | `ExpoUtilsLayout.tsx:47`, `Utils.ts:165-184` | check 335–638 ms (curl); teto 5 s | `0bf2d78` trocou o disparo sem await por await |
| 3 | `await updateBundle()` mesmo sem force + reload | `Utils.ts:175-179` | zips de 2,3–27 MB; download sem teto | Fluxo manual; o modo auto do SDK baixa em 2º plano quando não é force |
| 4 | `await fetchAndActivate` com intervalo 0 | `Utils.ts:537-586` | ~990 ms medidos; teto 10 s | O banner lê `global.isAdsEnabled` uma vez no mount |
| 5 | `Purchases.configure` na fila atrás do Remote Config | `Utils.ts:451-452` | atrasa RevenueCat ~1 s | Herança da 1.0.20, quando a `rckey` vinha do Remote Config |
| 6 | `await reportConfigIntegrity` | `Utils.ts:458` | poucos ms | O AGENTS.md exige o evento no startup, não o await |
| 7 | Gate da loja (opt-in, só no `expo-resultado`) | `Utils.ts:386-405` | 0,5–1,3 s medidos; até 10 s no iOS | Esconder ads no App Review |
| 8 | **`setTimeout(3000)`** antes do `hideAsync` | `Utils.ts:920-926` | **3.012 ms medidos** | O ATT (dono, 06/11/2026); gambiarra, saiu na 1.5.7 (4.6) |
| 9 | +2.000 ms até UMP/ATT/push/fase 2 | `Utils.ts:925` | não segura o splash | Mesma gambiarra do ATT; saiu na 1.5.7 (4.6) |

Achados que pioram o quadro:

- **No teto de 10 s, o Remote Config descarta o cache e liga os ads pelo `DEFAULT`** (`Utils.ts:580-583`). Em rede lenta,
  um kill switch `is_ads_enabled: false` em vigor deixa de valer naquela sessão.
- **Todo OTA publicado é forçado**: os 10 pares app×plataforma com bundle respondem `shouldForceUpdate: true` para quem
  está no JS da loja. Quem instala agora baixa o bundle e recarrega no splash (titulo 2,3/2,9 MB, eleicao 5,2/5,7 MB,
  urna-v2 19,3 MB no iOS, resultado 11,6 MB, eye-identifier 26,4/26,9 MB).
- O worker do `expo-bobbie-goods` responde **HTTP 400** a toda checagem do SDK 0.36 (rota com `/cohort`): o OTA desse app
  está morto, e cada abertura ainda paga ~150 ms.

## 4. Plano

Ordem por ganho/risco. Os itens 1 a 7 são JS da lib: chegam a cada app quando ele atualiza o `expo-utils` e podem ir por
OTA, **desde que o binário tenha os módulos nativos que a versão nova importa** (o `expo-eleicoes-v2` já teve splash preso
por OTA de lib nova).

**Calendário:** o 2º turno é 25/10. Nada de boot novo nos apps eleitorais (`expo-resultado`, `expo-eleicao`,
`expo-eleicoes-v2`, `expo-titulo-eleitor`, `expo-urna-v2`, `expo-divulgacand`) antes de 26/10.

### 4.0 Medir antes (pré-requisito)

- Baseline de campo já, sem código: Play Console › Android vitals › tempo de inicialização dos apps eleitorais e do
  `expo-urna-v2`. O TTID de lá inclui os 3 s (medido: `TotalTime` ≈ `Displayed` logo depois do hide).
- Evento `boot_timing` via `logUtilsEvent`: ms de `js_start → ota_done → rc_done (+cfg_fresh) → ready → splash_hidden →
  consent_done`, mais tipo de rede, `launch_kind` e `boot_variant`. Registrar em `docs/ANALYTICS-EVENTS.md`.
- Tornar o lab uma bancada válida: worker de OTA próprio (nunca os de produção), `settings` com blocos publicado no
  `local-desenv`, formulário do UMP configurado no AdMob do lab, e a chave `goog_` (a da Test Store fecha o app em release).
- Publicar cada mudança de boot com rollout parcial do hot-updater (`-r 10 → 50 → 100`) para ter grupo de controle.

### 4.1 Tirar só o `setTimeout(3000)` e consertar o app-open (P)

- `handleReady`: `if (bootDone) return; bootDone = true; SplashScreen.hideAsync().catch(() => {})` e a cadeia de
  consentimento como hoje. **Os +2.000 ms e os +1.000 ms do iOS ficam** (ver 4.6; saíram depois, na mesma 1.5.7, com o
  portão de permissões). Hoje um `hideAsync` rejeitado sem
  `catch` pararia UMP, ATT, push e a fase 2 da sessão inteira.
- Ganho **medido**: −3,0 s por abertura. No lab, 4,62 s → ~1,6 s (subtração dos marcadores).
- **Junto**, o app-open: hoje, no Android, ele aparece depois de qualquer diálogo do sistema ou intersticial, porque o RN
  0.86 manda `background` no `onHostPause`. No logcat do `expo-resultado`, de 10 app-opens, 6 vieram logo após responder
  uma permissão (3 delas pedidas pela própria lib), 3 ao fechar um intersticial e só 1 numa volta real. O SDK ainda avisou
  3 vezes de anúncio mostrado com o app em 2º plano. Com o splash saindo 3 s antes, o pedido de push e o app-open passam a
  ser a 1ª coisa depois da home. Conserto:
  - token de "transição induzida" marcado antes de pedido de permissão, anúncio de tela cheia, compra, review e
    `Linking.openURL` da lib, consumido no próximo `active` (e uma API pública para os prompts do app);
  - trava única de tela cheia, compartilhada com o `LoadAdsManager`;
  - `AppState.currentState === 'active'` conferido antes de qualquer `show()`;
  - anúncio pré-carregado (validade de 4 h), nunca carregar e mostrar na volta.
  Só "N s em 2º plano" não basta: o patch do `expo-eleicao` já usa 30 s em 2º plano, trava de tela cheia e pré-carga, e
  mesmo assim o AdMob manteve o app restrito por App Open sobre o conteúdo (08/10).
- Condições: re-conferir `AppState` logo antes do `requestTrackingPermissionsAsync`; o shim `compat-130` do
  `eleicoes-ota-130` repete os 3 s fora da lib; atualizar o playbook (§4.2.1, "3s de splash + 2s"), o JSDoc do
  `handleReady` e o README na mesma tarefa.

### 4.2 Mudanças baratas, sem mudar semântica (P)

- `Purchases.configure` e a fase 1 da atribuição **antes** do `await` do Remote Config (a fase 1 já espera o RC sozinha).
  O RevenueCat começa ~1 s antes (medido: online × offline no `expo-eleicao`).
- `reportConfigIntegrity` sem await.
- URL do OTA com `YOUR-WORKER`, vazia ou que não seja `https` = sem OTA (nenhuma chamada ao SDK), como o `usableRcKey`.
- Hot updater com `onError` → `expoUtilsWarn`, `onNotifyAppReady` → evento de rollback, e um resolver próprio que guarda o
  status HTTP (no RN o erro do SDK chega com mensagem vazia: o 400 do bobbie e o 500 do D1 somem hoje).

### 4.3 Remote Config fresco antes de mostrar o app (M)

**Regra do dono (21/10/2026), imprescindível:** o app só aparece depois de carregar **todas** as configurações do Remote
Config daquela abertura. Nada pode aparecer e sumir: anúncio que liga e depois desliga, botão que aparece e depois some.
Isso descarta o "cache primeiro" que estava aqui (renderizar com a config salva e buscar a nova depois) e a 1ª abertura
renderizada com a config embutida. A espera pela rede fica no caminho crítico, por decisão; o trabalho passa a ser
deixá-la curta e fechar os furos.

A lib de hoje já faz quase isso (espera o `fetchAndActivate` antes do `setAppIsReady`), com um furo: no teto de 10 s ela
resolve o `DEFAULT`, que liga os anúncios em produção (`Utils.ts:580-583`), e mistura o `screens` do cache com o `utils`
do `DEFAULT`.

Desenho:

1. A busca sai o mais cedo possível: no import do módulo da lib, e não no 1º effect (~0,1 s). Com o OTA fora do caminho
   (4.4), ela deixa de esperar o check do Hot Updater. Melhor ainda: começar no nativo, junto com a abertura do processo,
   em paralelo com os ~430 ms de nativo + bundle (13.8).
2. O splash fica até a resposta chegar ou até o teto (decisão do dono; hoje 10 s). O splash animado (4.5) cobre a espera.
3. Resposta ok: ativar, ler tudo, renderizar e guardar como "última config boa".
4. Falha ou teto: renderizar com a última config boa (no 1º install, com a config embutida no build) e **anúncios
   desligados na sessão**. A opção estrita `adsRequireFreshConfig` vira o padrão: nada liga sem config fresca.
5. **A config fica congelada durante a sessão.** Valor publicado com o app aberto vale na próxima abertura; nada de
   `onConfigUpdate` aplicando no meio da sessão. Exceção possível, por decisão do dono: o kill switch dos anúncios valer
   na hora, o que faz anúncio sumir da tela.
   - Ir para o 2º plano e voltar não é abertura nova: nada muda na tela, e uma cópia baixada na saída só vale na próxima
     abertura do zero (ou como reserva). Quem deixa o app dias em 2º plano continua com a config daquela abertura.
   - É assim hoje: a lib lê a config uma vez por processo (`getRemoteConfigUtils` memoizado, sem listener) e o banner lê
     `global.isAdsEnabled` uma vez no mount (`banner-ad.tsx:9`). Fazer anúncio mudar na hora é só na lib (todo anúncio passa
     por ela). Fazer botão e tela mudarem na hora exigiria mexer em cada app, que lê o `remoteConfigScreens` nos próprios
     arquivos (no `expo-eleicao`, 6 entre telas e paywall), e traria o "aparece e some" que a regra proíbe.
   **Saiu, voltou e a config mudou** (sem fechar o app; análise de 21/10/2026). Exemplo: enquanto a pessoa estava fora,
   o dono desligou os anúncios e escondeu um botão. Comportamentos possíveis na volta:

   | Na volta | O que a pessoa vê | Bom | Ruim | Onde mexe |
   | --- | --- | --- | --- | --- |
   | 1. Nada muda até fechar o app de vez (o plano; é assim hoje) | o app como deixou | nada pisca; nada nos apps | a mudança demora a chegar em quem deixa o app em 2º plano (às vezes dias); anúncio desligado por problema continua aparecendo para essas pessoas | só a lib |
   | 2. Muda tudo na hora | banner e botão somem na frente dela | chega a todos em segundos | é o "aparece e some" que a regra proíbe; pode mudar paywall aberto; cada tela de cada app tem de reagir | a lib e cada app |
   | 3. Só desliga anúncios na hora | o banner some; o resto fica | o kill switch pega todo mundo | exceção pequena à regra; religar só na próxima abertura | só a lib |
   | 4. Muda em silêncio (a tela atual fica, o resto já usa a nova) | nada some na tela atual; a próxima tela já vem sem o botão | nada some na frente dela; chega rápido | incoerente ao voltar para a tela anterior; cada app tem de ler a config ao montar cada tela | a lib e cada app |
   | 5. Fora há mais de N minutos = reabre do zero com o splash | splash e a tela inicial já com a config nova | config nova sem nada sumir; respeita a regra | perde onde estava (tela, texto, rolagem); a volta espera a rede (~1–1,6 s); ruim no meio de compra ou cadastro | só a lib |

   Ajuda o caso 1: com muito tempo em 2º plano, o Android e o iOS costumam encerrar o processo, e a próxima abertura já é do
   zero. Recomendação: 1 com 3; o 5 se tudo tiver de chegar em quem fica muito tempo fora; o 2 e o 4 não.

   **Escolha do dono (21/10/2026): 1 e 2.** Desenho proposto, a confirmar: a lib oferece os dois modos e o app escolhe;
   o 1 é o padrão (já é o comportamento de hoje). O 2 pede:

   - na lib: buscar a config na volta e avisar as telas (um hook que re-renderiza quando a config muda);
   - em cada app: trocar as leituras diretas da config por esse hook. Arquivos que leem a config hoje (grep de 21/10/2026):
     eleicao 22, eleicoes-v2 20, fakeit 17, eye-identifier 17, divulgacand 11, bobbie 7, teaformen 7, resultado 6,
     heritage 6, titulo 5, urna-v2 5, omni 4, myvoicezoo 1;
   - para não ferir a regra, uma **cortina**: na volta depois de N minutos fora, cobrir o app com o splash, buscar, aplicar e
     descobrir; a pessoa continua na mesma tela, já com a config nova. Volta antes de N minutos = modo 1.

   Em aberto (decisão 16): o 1 como padrão e o 2 por app; a cortina no 2; o valor de N.

   **Parametrizar em vez de decidir agora** (sugestão do dono, 21/10/2026). O comportamento na volta vira parâmetro do
   bloco `utils` do Remote Config, por app (o pldev já publica por `app.id`), e muda sem build novo:

   | Parâmetro (proposta) | Valores | Padrão |
   | --- | --- | --- |
   | `resume_config` | `off` (modo 1: nada muda até fechar o app), `apply` (modo 2: aplica na volta), `curtain` (modo 2 com a cortina em toda volta), `curtain_on_change` (busca em toda volta sem cobrir nada; só quando a config mudou, a cortina cobre, aplica e sai), `on_leave` (busca e aplica escondido quando a pessoa SAI; na volta confere de novo e só usa a cortina se mudou depois da saída) | `off` |
   | `resume_config_after_min` | minutos fora para a volta buscar a config | a decidir |
   | `resume_curtain_max_ms` | teto da cortina; passou, ela sai sem mudar nada | a decidir (~2.000) |
   | `resume_ads_off` | `true`: desligar anúncios vale na volta, mesmo com `off` (o modo 3) | `false` |
   | `boot_config_timeout_ms` | teto da espera na abertura (hoje 10 s fixos no código); sem conexão nenhuma não espera: abre com a última config boa e sem anúncios; depois de ~8 s o splash mostra "Conectando…" | ~30 s (o dono: "bem mais de 10 s") |

   O dono esperava que já fosse assim (21/10/2026): "o usuário sai do app e volta rapidão já deveria ver as atualizações"
   (anúncio desligado, texto trocado). Hoje não é: a volta rápida é a mesma sessão (o processo fica na memória), e a lib só
   busca no boot (`preparePromise`; o único `AppState` do `Utils.ts` é do fluxo de consentimento). Só parece funcionar quando
   o sistema encerrou o processo em 2º plano e a volta virou abertura do zero. Para ter isso: `resume_config_after_min = 0`
   com `curtain_on_change` (recomendado: nada aparece na quase totalidade das voltas; quando mudou, a pessoa vê o app por
   menos de 1 s antes da cortina cobrir). Buscar em toda volta multiplica os pedidos: no remote próprio estático é de graça;
   no Firebase pode esbarrar no limite de buscas (a doc diz que intervalo baixo é para desenvolvimento).

   **Teste real de 21/10/2026** (expo-utils-lab, emulador Android em modo de desenvolvimento, remote próprio com 0,3 s de
   atraso, banner de teste real do AdMob; vídeos e roteiros em `~/appdata/startup-zero-2026-10-20/evidencias/volta-real/`):

   | Modo | Config mudou com a pessoa fora | Do toque à tela nova |
   | --- | --- | --- |
   | `off` | nada muda | — |
   | `apply` | a tela volta antiga e troca na frente da pessoa | ~0,35 s (busca) |
   | `curtain_on_change` | a tela volta antiga por ~0,4 s, a cortina cobre, remonta e sai | ~1,2 s (busca ~0,4 + troca ~0,76) |
   | skeleton | a tela volta antiga por ~0,5 s, vira esqueleto e volta nova | ~1 s (busca ~0,48 + troca ~0,47) |
   | `on_leave` | mudou com o app ABERTO: aplicou escondido na saída (o React desenhou com `AppState = background`) e a volta já veio nova; mudou com o app FORA: na volta, cortina (~0,63 s de troca) | 0 na cena A, ~1 s na B |

   Achados do teste: (1) depois de remontar a árvore, o expo-router volta sozinho para a rota; um `router.replace` abria
   uma 2ª cópia da tela com animação. (2) O esqueleto tem de cobrir também o banner, senão o anúncio fica à vista e some
   depois. (3) No `on_leave`, o Android mostra durante a animação de abrir a foto da tela tirada na saída (com a config
   antiga) por ~0,2 s e depois troca para a tela de verdade. Para não aparecer nem isso, a lib cobriria o app com o splash ao
   sair, e aí toda volta mostraria o splash na animação (como apps de banco). iOS não testado: o simulador deste Mac não
   abre até rodar `sudo xcodebuild -runFirstLaunch` (Xcode 27.1 instalado com os pacotes de sistema do 27.0).

   **Cloudflare de verdade × Firebase simulado** (21/10/2026, mesmo emulador e mesmos roteiros). O remote próprio é um
   Worker só de arquivo estático, `volta-lab` (`https://volta-lab.bruno-vmartins2.workers.dev/volta-config.json`,
   separado dos sites): `cache-control: public, max-age=0, must-revalidate`, ETag com 304, 0,15–0,16 s por pedido do Mac
   com conexão nova (borda GRU). A troca de config no teste não é deploy (~19 s): v1/v2/v3 estão enviadas como versões e
   `cf/cf_switch.sh` aponta 100% do tráfego para uma delas com uma chamada à API (1,5–2,5 s até a borda servir o arquivo
   novo). O Firebase é um mock do Mac (`server.py`, porta 8788) com o 1 s que o `fetchAndActivate` levou no lab; sem
   credencial do `local-desenv`, nada foi publicado no Remote Config.

   | Busca na volta, no app | Cloudflare de verdade | Firebase simulado |
   | --- | --- | --- |
   | sem mudança, ~4 s fora (conexão aberta) | 0,08–0,13 s | 1,02–1,05 s |
   | com mudança, ~11 s fora | 0,22–0,30 s; 1 vez em 9, 1,0 s (causa não confirmada; talvez conexão nova) | 1,02–1,05 s |
   | 1ª busca da sessão (DNS + TLS) | 0,69 s | — |

   Na tela: no `apply` com Cloudflare a tela antiga aparece por ~0,25 s; com Firebase, o anúncio e o botão Premium ficam
   ~1 s à vista e depois somem, o que a regra 4.3 proíbe. Na cortina e no esqueleto, a tela antiga fica o mesmo tempo antes
   de a cobertura entrar. No `on_leave`, as duas fontes terminaram a busca já com o app em 2º plano (até a de 1 s) e a
   volta veio nova. Vídeos crus do aparelho (`volta-android-<fonte>-<modo>.mp4`) em `~/Downloads/claude/`.

   **Teste em RELEASE, só o "aplica ao sair" (21/10/2026).** O dono decidiu focar só nesse modo (sem cortina, sem
   skeleton) e medir em release. Build `./gradlew :app:assembleRelease` com a chave da Test Store do RevenueCat esvaziada
   (ela fecha o app em release; o teste da volta não usa RevenueCat — o SDK nativo tem
   `DangerousSettings.forceAllowTestStoreInReleaseBuilds()`, mas o react-native-purchases 10.10.1 não expõe isso no JS).
   Em release a busca no Cloudflare foi de 375 ms na 1ª vez (a frio, com DNS+TLS) e 67–171 ms depois; o Firebase simulado,
   ~1 s. Roteiros `run_android_leave.sh` (só a cena boa) e `run_android_fast.sh` (volta rápida) em `volta-real/`.

   Duas perguntas do dono, respondidas no aparelho:
   - **O "fantasma" da tela antiga na volta tem como desligar?** Tem. Na volta, o Android mostra por ~0,2 s a **foto**
     que tirou da tela ao sair (a tela ANTIGA, com anúncio e botão Premium), e só então aparece a tela nova — mesmo o
     app já tendo trocado a config escondido. `Activity.setRecentsScreenshotEnabled(false)` (API 33+) desliga essa foto:
     medido em release, com ela desligada a tela antiga NÃO pisca; entra um quadro em branco rápido e a nova surge, então
     o anúncio/Premium velhos nunca reaparecem. No lab está em `MainActivity` (extra `labNoSnapshot` do deep link); na lib
     seria um config plugin (`withMainActivity`/`withMainApplication`) ou um módulo nativo mínimo que o `ResumeRoot` liga.
     O quadro em branco pode ser pintado com a cor do splash (polimento). Antes da API 33 só havia `FLAG_SECURE`, que
     também tira a foto mas bloqueia screenshot no app inteiro — não serve.
   - **E se a pessoa sai e volta muito rápido?** O "escondido" só funciona se a busca da saída terminar antes de ela
     voltar. Se voltar antes (rede lenta / Firebase ~1 s), a busca termina com o app já ATIVO e a troca acontece na frente
     dela (medido em release: Firebase, volta em 0,3 s → vê v1 por ~0,5 s e troca para v2 na tela; `estado=active` no log).
     Com o Cloudflare (~0,1 s) a janela é de ~0,1 s, então na prática nunca pega. É mais um ponto a favor do remote rápido.
     Mitigação possível: na volta, se a busca da saída ainda está em curso (`busy`), cobrir com a cortina até ela terminar
     (vira o `curtain_on_change` nesse caso de borda) — mas o dono tirou a cortina do escopo por ora.

   Vídeos de release (aparelho cheio, câmera lenta no fim) em `~/Downloads/claude/volta-release-*.mp4`.

   **Custo de adaptar os apps** (contagem de 21/10/2026, leituras de `remoteConfigScreens`/`remoteConfigUtils`/
   `remoteConfigs`/`isAdsEnabled` fora de import e comentário):

   | App | Arquivos | Leituras na hora de desenhar/chamar | Cópias fixas no topo do arquivo |
   | --- | ---: | ---: | ---: |
   | eleicao | 20 | 50 | 0 |
   | fakeit | 17 | 58 | 0 |
   | eye-identifier | 17 | 41 | 0 |
   | eleicoes-v2 | 20 | 58 | 1 (`API_URL` em `src/constants/Constants.ts:7`) |
   | titulo-eleitor | 5 | 10 | 0 |
   | resultado | 6 | 10 | 0 |

   Como quase tudo lê o `global` na hora, há dois jeitos de aplicar na volta:

   - **Remontar o app debaixo da cortina** (para `curtain` e `curtain_on_change`): a lib troca os globais, remonta a árvore
     (troca de `key`) e volta para a rota em que a pessoa estava. As telas saem com a config nova sem mudança tela por tela.
     Custo por app: uma linha (o HOC nos layouts próprios) e revisar as cópias fixas. Perde rolagem, texto digitado e o
     histórico do "voltar"; os efeitos de montagem rodam de novo (dados recarregam). Não testado: a remontagem com o
     expo-router e a volta para a mesma rota.
   - **Hook tela por tela** (obrigatório para `apply`, que não tem cortina): mantém rolagem e texto; o trabalho é
     proporcional aos arquivos da tabela.

   O app declara no código que está pronto (uma prop do `ExpoUtilsLayout` ou do HOC); sem isso, a lib trata `apply`/
   `curtain`/`curtain_on_change` como `off`. Os parâmetros novos levam `@section`/`@label`/`@default` em
   `RemoteConfigUtilsType`, para o pldev montar o formulário. Publicar config com frequência custa pouco em execução: cada
   volta faz um pedido pequeno (quase sempre "não mudou"), e a remontagem só acontece quando mudou (~0,1–0,3 s estimado,
   debaixo da cortina).

   A cortina, quando ligada: o mesmo splash da abertura (fundo e logo do app), só na volta depois de
   `resume_config_after_min`; dura a busca (~0,2–0,3 s com remote próprio, ~1 s com o Firebase) ou até o teto; sai com um
   fade de ~0,15 s, e a pessoa continua na mesma tela. Se subir já na saída, o seletor de apps mostra o logo no lugar da
   tela, como nos apps de banco; se subir só na volta, pode aparecer 1 ou 2 quadros da tela antiga antes (a testar). Saídas
   induzidas (permissão, anúncio de tela cheia, compra, review, link) não contam como saída, como no conserto do App Open
   (4.1), e nada se aplica com uma compra em andamento.
6. Banner: corrigir o ramo que falta em `banner-ad.tsx:40-47` e `safe-banner-ad.tsx:45-51` (`global.isAdsEnabled ===
   false`). Com a regra, nenhum banner monta antes da config fresca.

Fatos do RNFB que continuam valendo, conferidos no fonte:

- `fetchConfig` no fundo **lança TypeError no RNFB 24** (o mínimo do peer; omni, urna-v2, eleicoes-v2, heritage,
  eleicoes-ota). Medido com bun contra o arquivo real. Consertado na 25.0.0 (23/06/2026).
- No iOS com RNFB ≤ 26.2.0, **qualquer** chamada nativa do Remote Config lê o getter `configSettings`, que cancela o fetch em
  voo. Consertado na 26.3.0 (20/08/2026); o setter continua cancelando, então gravar `settings` uma vez, antes do fetch
  (seção 13.3).
- `ensureInitialized()` nunca: no Android ele faz `Tasks.await(fetchAndActivate)` na thread única `v_native` e trava todos
  os módulos nativos por até 60 s. No Android, `fetchConfig` também segura a única thread do executor do RC: usar
  `fetchAndActivate`.

Quanto custa a espera (medido no lab, emulador): **~1,0 s por abertura** com o Firebase (1.022 ms; o fetch REST sozinho
leva ~0,47 s do Mac) e **1,58 s na 1ª abertura** (criação do Firebase Installation + fetch). Para encurtar sem quebrar a
regra: começar a busca no nativo e/ou trocar por um remote próprio na borda da Cloudflare (~0,15 s medido do Mac, sem
Installation). Ver 13.8.

`cfg_integrity` ganha `cfg_fresh` (a config da sessão veio da rede?) e `cfg_ms` (quanto a espera custou).

O que não dá para evitar: com a regra, toda abertura espera uma ida e volta à rede. O piso é essa ida e volta, não o
cache.

**Gate da loja** (só o `expo-resultado` liga): gravar o veredito positivo por versão nativa, com TTL; as 2 URLs do iOS em
paralelo; lookup em paralelo ao RC; aceitar o 2º formato da página do Play (`[[["x.y.z"]],[[[`, que o regex atual não
casa no `expo-fakeit`). Ganho medido no `expo-resultado`: 0,5–1,3 s por abertura.

### 4.4 OTA fora do caminho crítico (M, risco médio-alto)

Se sustenta com condições. O SDK já aplica na próxima abertura a frio por padrão, e o staging é atômico. Política em 8
regras:

0. **Gate pela versão nativa** do `@hot-updater/react-native`, gravada pelo plugin no prebuild (o JS não detecta; o OTA
   troca o JS do SDK). A faixa **0.36.14–0.36.17** tem um bug de rollback falso: push FCM com o app fechado sobe o
   ReactHost em headless, marca o launch e, se o processo morre, o próximo launch reverte um bundle bom e o põe no crash
   history (gronxb/hot-updater#1468, corrigido na 0.36.18). Estão nela: `expo-eleicao` (0.36.16), `expo-bobbie-goods`
   (0.36.17) e o lab (0.36.14). Esses só mudam depois de binário com ≥0.36.19; até lá, comportamento de hoje.
1. Abertura comum: nenhuma espera. Checagem no effect do layout raiz, depois do 1º commit, memoizada, uma operação OTA por
   vez.
2. UPDATE, com ou sem `-f`: baixar logo após a checagem (URLs assinadas valem 60 s; passou de 45 s, checar de novo) e
   aplicar no próximo cold start. **Nunca recarregar por UPDATE com a UI na tela.** O `-f` vira "baixar já".
3. ROLLBACK: com o splash na tela, aplicar e recarregar; com a UI na tela, não chamar `updateBundle` (no Android o reset para
   o embutido apaga a pasta do bundle em uso e as imagens ainda não carregadas somem) e deixar para a próxima abertura.
4. Bundle OTA ainda não provado saudável: esperar a checagem antes do `prepare`, teto ~1.500 ms. Sem isso, um bundle que
   quebra no mount crasha antes da resposta e entra em loop (inferência sobre números medidos: home a ~548 ms no lab,
   resposta do check a 335–943 ms depois do effect). O rollback nativo só protege até o 1º commit, que já acontece hoje
   antes do `prepare`; "saudável" = `handleReady` + checagem da sessão respondida + ≥10 s sem crash.
5. 1ª abertura após instalar, **decisão do dono**: (a) checagem + download com orçamento (~5 s) e reload antes do
   `prepare`; ou (b) aceitar que a 1ª sessão roda o JS da loja (meses mais velho: atribuição, `first_open`, link-in-bio e a
   regra "primeira gravação vence" do RevenueCat rodam nele).
6. ON_NEXT_RESUME só opt-in (≥30 min em 2º plano; nunca com paywall, compra, anúncio ou trabalho não salvo).
7. Telemetria (`ota_check`, `ota_staged`, `ota_applied`, `ota_rollback`, com a versão nativa) e o guard de URL.

Ganho: 0,34–1,12 s por abertura (curl do Mac; não medido no app) e, na 1ª abertura com OTA, o download de 2,3–27 MB e o
reload. Operação: parar o `-f` por hábito e o alvo aberto (`-t '>=1.0.0'`); para conferir um OTA no aparelho passam a ser
2 aberturas a frio.

Em 21/10/2026 os peers e o CLI da lib foram travados em `>=0.35.3 <1`: o `latest` do npm virou 1.1.1 em 20/10/2026, e um
app novo resolvia a 1.x, que não tem o plugin no mesmo pacote nem o `HotUpdater.checkForUpdate` estático. Na próxima
versão da lib o alvo é a 1.1.1+, e com ela as regras 0 e 2 caem e a 7 fica mais simples (seção 13.2).

### 4.5 Splash animado (M, opt-in)

Especificação na [seção 5](#5-splash-animado). Entra depois de 4.1, 4.3 e 4.4. Com a regra do dono (4.3), toda abertura espera a ida à rede do Remote
Config: com o Firebase (~1,0 s) o splash anima em quase toda abertura; com remote próprio e a busca começando no
nativo (13.8), o boot pode ficar rápido o bastante para pular a animação. Vale também no 1º install, em rede ruim e em aparelho
fraco.

### 4.6 Cadeia de consentimento sem os +2.000 ms (risco alto)

> **Feito em 07/11/2026 (lib 1.5.7, `utils/permission-gate.ts`), com o desenho aprovado pelo dono.** Saíram todas as
> esperas fixas (3 s do splash, 2 s, 1 s e "4 s e pede mesmo assim"), nos dois sistemas, sem tique curto no lugar: uma
> regra só para ATT e notificação — pede com o app `active` (senão espera o evento do AppState); relê o status antes de
> cada pedido; pedido descartado/cancelado pede de novo no próximo "ficou ativo", até 3 por abertura; limite de 20 s por
> pedido e para a cadeia; um pedido por vez. No Android, "negado sem o app sair de `active`" = diálogo cancelado pelo
> sistema → nova tentativa; promessa pendurada → limite. App open não sai com o ATT pendente; ATT concedido depois do
> limite avisa o FB e recoleta a atribuição. Telemetria: `att_attempts`/`push_attempts` no `consent_flow`. Os apps não
> mudaram nesta etapa (o ATT próprio deles pode ficar: se atropelar, a lib pede de novo). Fica para depois:
> `waitConsentFlowDone()`, teto no `mobileAds().initialize()` e a fila com a localização dos apps. O texto abaixo é o
> plano original.

Os 5 s fixos (3 + 2) faziam, por acaso, um papel que nenhum código assumiu: separar os pedidos de permissão que a **home**
faz no mount dos pedidos da lib.

- iOS: pela doc da Apple, o ATT não aparece com outro pedido pendente ou com o app fora de `active`; ele volta
  `notDetermined` e "o app precisa chamar de novo". O `requestTrackingWhenActive` confere o `AppState` uma vez, antes dos
  1.000 ms, e nunca tenta de novo. O `expo-resultado` pede localização 0,46 s após montar; o `expo-eleicao` pede o próprio
  ATT em 1,5 s. Risco de 2.1.
- Android: os timers do JS congelam com a Activity pausada, então hoje o push da lib só sai depois que o diálogo do app
  fecha (medido no logcat do resultado). Sem timer, os dois pedidos se sobrepõem, o Android cancela o 2º e o RN guarda um
  listener só: promessas penduradas (lido no fonte, não reproduzido).

Desenho: portões por evento (`active` antes de começar e logo antes de cada pedido), nova tentativa do ATT no próximo
`active` quando vier `notDetermined`, um tick curto **não-zero** antes do `POST_NOTIFICATIONS` no Android (ele congela com
a Activity pausada, e isso é de propósito: documentar no AGENTS.md, senão o próximo agente tira), `waitConsentFlowDone()`
exportado para os apps, teto no `mobileAds().initialize()` e initialize mesmo quando o UMP falha. Na mesma entrega, tirar
o ATT próprio de `expo-eleicao`, `expo-eleicoes-v2`, `eleicoes-ota` e `expo-eye-identifier`. Só com iPhone e Android 13+
medidos em instalação limpa. Ganho: ~2 s antes em UMP/ATT/push/fase 2, **fora** do 1º frame.

### 4.7 Bundle e nativo (P/M, ganho de ms)

| Item | Veredito | Por quê |
| --- | --- | --- |
| Stub do SDK web do RevenueCat no Metro | **fazer** | `react-native-purchases` avalia no boot um UMD de ~1 MB que só serve a Expo Go/Rork/web. HBC −28,3% medido; nenhum caminho nativo usa (13 versões conferidas). Helper de Metro que compõe o `resolveRequest` do app, exclui a web e tem guarda de versão. O zip do OTA encolhe junto |
| Firestore/Auth fora dos peers e do `forceStaticLinking` | **fazer** | Só o `expo-teaformen` usa. No iOS são ~600 inicializadores estáticos (gRPC/abseil) e o Auth faz swizzle do AppDelegate no `configure`. Tirar explicitamente; o CLI respeitar `optional` quebraria o bundle (29 dos 46 peers `optional` são importados no topo) |
| `glass-button` por plataforma | fazer, barato | −89 módulos no Android; não ajuda o iOS |
| R8 só de shrink, com os keeps conhecidos | fazer pela Play (fev/2027), não por startup | No `expo-eleicao`: APK −21%, DEX 84,8 → 42,8 MB. O `optimize` só opt-in (um app Expo 54 crashou no `setOptions` do splash) |
| Tree shaking + `inlineRequires` | não agora | Experimental, crash aberto em release Android com worklets (expo#41620); ~20 ms estimados |
| Baseline Profile | não | AOT completo medido não ganhou nada no emulador |
| Tirar `FacebookInitProvider`/`AudienceNetworkContentProvider` | não | 9–19 ms medidos na main thread; sem o provider o `FBAppEventsLoggerModule` lança no boot e perde o `fb_mobile_activate_app` |

## 5. Splash animado

### 5.1 Como funciona

1. O nativo segue igual (o sistema mostra o splash no toque; nada em JS anima antes do processo existir).
2. No 1º render do JS, o overlay monta por baixo do nativo, idêntico a ele. No Android o desenho da janela está bloqueado,
   mas o Fresco carrega o logo e dispara `onLoad` mesmo assim (lido no fonte; o `react-native-bootsplash` 4.7.5 dependia
   exatamente disso).
3. No `onLoad` válido do logo, o nativo é escondido **sem fade**. A troca é invisível porque os pixels são os mesmos.
4. **Caminho de pulo:** se a home ficar pronta até ~250 ms depois do `onLoad`, o overlay desmonta e o nativo sai direto. Em
   boot rápido não há animação nenhuma, e o conteúdo não atrasa.
5. Senão, o logo entra num loop (≥250 ms depois do hide, para não cruzar com o fade do launch screen) e sai quando o
   conteúdo está montado: saída padrão ≤300–350 ms, com o conteúdo visível desde o começo dela.

### 5.2 Geometria e recursos (o que o `expo-splash-screen` 57 gera)

| | Android 12+ e < 12 | iOS |
| --- | --- | --- |
| Logo | `<Image source={{uri: 'splashscreen_logo'}} fadeDuration={0}>` 288×288 dp em −48/−48 | `<Image source={{uri: 'SplashScreenLogo'}}>` W×W pt, W = `ios.imageWidth ?? imageWidth ?? 100` |
| Recorte | View 192×192 dp, `borderRadius: 96`, `overflow: hidden` | nenhum (logo maior que a tela vaza igual ao storyboard) |
| Fundo | `PlatformColor('@color/splashscreen_background')` | `PlatformColor('SplashScreenBackground')` |
| Posição | centro da janela inteira (edge-to-edge), sem SafeArea | centro da janela, sem SafeArea, iPad incluído |
| Dark | `values-night`, resolvido pelo contexto da Activity | colorset e imageset com aparência, resolvidos pela UIImageView |

Nome de recurso inexistente vira bitmap transparente 1×1 e ainda dispara `onLoad`: checar `nativeEvent.source.width > 1`.
A config (largura, cores) vem do `Constants.expoConfig` embutido no binário, nunca do `app.json` importado no JS (muda por
OTA e pode divergir dos recursos nativos).

### 5.3 Animações (presets)

O loop é **uma** `Animated.timing` com easing periódico `(1 − cos 2πt) / 2` e `useNativeDriver`, dentro de `Animated.loop`
(com `sequence`/`parallel` dentro, o loop volta para o JS e trava com o boot ocupado). A saída é outra timing 0→1 com
interpolações de vários pontos. Sem Reanimated: ele não é peer da lib.

| Preset | Enquanto carrega | Saída |
| --- | --- | --- |
| `fade` (padrão sugerido) | opacidade 1 → 0,85, ciclo de 1,8 s | logo cresce 12% e some em 320 ms |
| `zoom` | respira 1 → 1,04, ciclo de 1,6 s | recua, cresce 10× e o fundo some em 700 ms (opção) |
| `pulse` | pulsa 1 → 1,07, ciclo de 1,1 s | estoura para 1,35 e some em 380 ms |
| `rise` | flutua 4 dp, ciclo de 1,6 s | logo sobe 24 dp e a cortina sobe em 520 ms |
| `none` | — | comportamento de hoje |

Com "Reduzir movimento" ligado: sem loop, fade de 200 ms.

### 5.4 Correções que a revisão exigiu

- **Barras do Android 12+:** o sistema escolhe a cor dos ícones da status bar pela luminância do fundo do splash; o app não.
  `expo-fakeit` (#161420) e `expo-eye-identifier` (#1A91FB) no modo claro, `expo-eleicao` e `expo-bobbie-goods` (fundo
  branco) no modo escuro trocariam os ícones na troca. O overlay define o `barStyle` pela luminância do fundo enquanto
  estiver visível.
- `setOptions({duration: 0, fade: false})` reaplicado no **mount** do overlay: lab, eleicao, titulo-eleitor e o template
  chamam `setOptions({duration: 150, fade: true})` no próprio `_layout`, que roda depois dos imports da lib. No Android
  `fade` é ignorado e a saída é sempre um alpha de `duration` ms. Nunca chamar `setOptions` colado no `hide` (no API < 31
  cada chamada cria uma view nova).
- `preventAutoHideAsync()` no import do módulo do overlay (o `expo-eye-identifier` não chama, e o expo-router esconderia
  antes do logo carregar).
- Saída só com conteúdo montado. No teto de 30 s, indicador + `expoUtilsWarn`, nunca revelar a raiz vazia.
- OTA forçado com o nativo já escondido pisca (o nativo não volta em reload). Resolvido pela regra 2 do 4.4 (nada de reload
  com a UI na tela); no próximo binário, `windowBackground` = `@color/splashscreen_background` e root view do iOS com
  `SplashScreenBackground`.
- Samsung One UI 4 (Android 12/12L) desenha o ícone do sistema pela metade: geometria ×0,5 ou sem troca antecipada.
- Logo maior que o círculo de 192 dp (`expo-bobbie-goods` com ~102 dp de raio; `expo-fakeit` com arte opaca e
  `imageWidth` 600): o splash do sistema já corta; para casar em qualquer fabricante, diminuir o `imageWidth` (binário).
- Kill switch e preset vêm do JS (prop/`appStrings`/Remote Config para o próximo boot), nunca só do `Constants`, que vem do
  binário. Começar **opt-in por app**: um defeito aqui atinge a abertura de todos.
- Overlay fixo como último filho, já como `Animated.View` desde o mount, com dono único (ExpoUtilsLayout > HOC > entry). Não
  copiar o `AnimatedSplashOverlay` do template do Expo 57: ele esconde no `onLayout` (antes do logo), tem cor e tamanho
  fixos e remonta a imagem.

### 5.5 Integração

- `ExpoUtilsLayout` (resultado, bobbie): passa a devolver `<>{appIsReady ? filhos : null}<SplashOverlaySlot/></>`.
- Layouts próprios (fakeit, eleicao, urna-v2, titulo, lab): HOC `withExpoUtilsSplash(RootLayout)` no export, mais remover
  o `setOptions` próprio e, no urna-v2, o `hideAsync` dentro do render. O `expo-eye-identifier` precisa subir a lib
  (1.1.20) e montar o `handleReady`. Não é "uma linha" em todos.
- `AppRegistry.setWrapperComponentProvider` só funciona num entry próprio no `main` do `package.json` (é lido antes de o
  `_layout` ser avaliado) e, em dev, também embrulha o LogBox.

### 5.6 Testes visuais obrigatórios

Build release, gravação a 60 fps, comparação quadro a quadro do último frame do nativo com o 1º do overlay (logo, fundo e
barras). Android API 29/30, 31, 32, 33, 35 e 36, gestos e 3 botões, tablet, um Samsung; iPhone e iPad em retrato, paisagem
e Split View; claro e escuro; apps de fundo claro (lab), escuro (fakeit), colorido (eye) e com dark divergente (eleicao,
bobbie). Cenários: launcher, push (12L e 13+), warm start com "Não manter atividades", 1º launch, rede lenta, OTA forçado,
caminho de pulo, app sem `handleReady`, StrictMode sem overlay duplicado.

## 6. Por app

Tempos marcados como estimativa não foram medidos. Rede: curl do Mac em rede fixa (piso).

| App | Lib | Hoje até a home | O que pesa | Primeiro passo |
| --- | --- | --- | --- | --- |
| `expo-resultado` | 1.3.0 | **5,9–6,5 s medidos** (emulador) | OTA aguardado; OTA forçado de 11,6 MB na 1ª abertura; gate da loja 0,5–1,3 s; 3 s fixos; spinner do TSE sem cache; intersticial + avaliação a cada carga; app-open depois de cada diálogo | Depois de 25/10: lib nova + gate com cache; tirar o `-f` do bundle de 03/10 ou publicar binário; cache do último resultado |
| `expo-eleicao` | 1.3.0 + patch | 5–8 s (estimado) | OTA 0,5–0,6 s (forçado 5,2/5,7 MB); hot-updater nativo 0.36.16 (faixa do bug); ATT próprio na home em 1,5 s, por cima do splash; abas buscam TSE e notícias no boot | Depois de 25/10: tirar o ATT da home; abas só no foco; binário com hot-updater ≥0.36.19 |
| `expo-titulo-eleitor` | 1.2.5+ | 5–7,5 s (estimado) | OTA 0,6 s (forçado 2,3/2,9 MB); 3 s fixos; intersticial no foco da Início; `NativeAdCard` chama `mobileAds().initialize()` antes do UMP | A home não precisa do RC: candidato a 1º frame direto com cache |
| `expo-urna-v2` | 1.3.0 | 3–5,5 s (estimado) | OTA 0,6–1,05 s (forçado 19,3 MB no iOS); `hideAsync` num timer de 1 s dentro do render; Aviso Importante em toda abertura; hot-updater 0.31.4 abaixo do peer | Tirar o timer do render; aviso só na 1ª abertura |
| `expo-fakeit` | 1.5.1 (working tree; loja na 1.1.10) | loja sem espera fixa | A migração 1.5.1 **ganha** os 3 s; 5 fontes carregadas em série depois do `prepare`; intersticial, onboarding e paywall no cold start; splash 600 pt opaco | Não publicar a migração com os 3 s; fontes pelo plugin `expo-font` |
| `expo-bobbie-goods` | 1.4.0 (working tree; Play na 1.0.11) | 4–5,5 s (estimado); tela útil ≥15 s para não-premium | Worker do OTA responde 400; ~35 MB por cold start (db.json de 16 MB ×2, community ×2; metade pelo NativeTabs, metade pela home); hot-updater nativo 0.36.17; logo passa do círculo de 192 dp | Consertar o worker antes de publicar; galeria paginada e só no 1º foco |
| `expo-eye-identifier` | 1.1.20 | 2,5–5 s (estimado; não monta o `handleReady`) | OTA forçado de 26,4/26,9 MB (GIFs no bundle); RC sem memo (1 fetch por banner) e teto de 60 s; paywall em toda abertura; ATT e intersticial disparados pela aba Histórico no boot | Subir a lib; tirar os GIFs do bundle |
| `expo-eleicoes-v2` | 1.1.14 | 5–7 s (estimado) | OTA aguardado (forçado iOS 4,8 MB); prepare com teto próprio de 8 s; 3 s fixos; ATT na home em 1,5 s; intersticial no 1º foco | Depois de 25/10: subir a lib; tirar o ATT da home |
| `expo-myvoicezoo` | 1.0.26 | 3–6 s até o jogo (estimado) | ATT + push aguardados no `prepare` a partir do dia 2; RC sem teto; 1 s fixo; jogo WebGL de ~5 MB revalidado a cada abertura (`max-age=0`) | Cache imutável nos assets versionados; WebView no 1º render |
| `expo-heritage` | 1.0.26 | 1,5–3,5 s (estimado) + prompts no 1º launch iOS | ATT + push aguardados no `prepare`; RC sem teto em JS (60 s nativo) | `requestPermissions=false` e ATT depois da 1ª tela |
| `expo-teaformen` | 1.0.1 | 1,5–5 s (o app corta em 5 s) | RC, FB, atribuição, ATT, push e subscribe em série; 2 leituras de depuração da coleção inteira do Firestore no feed | Tirar os `getDocs` de depuração; `rckey` Android = chave do iOS |
| `expo-divulgacand` | 1.0.9 | 2–4 s (estimado) | RC sem teto, FB, atribuição, ATT e push aguardados; 1 s fixo; intersticial no 1º foco | Teto no `prepare`; tirar o timer do render |
| `expo-omni` | 1.1.14 | 4–6,5 s (estimado) | Cópia pré-migração: OTA aguardado, RC 60 s sem memo, 3 s fixos, `PromotionalContent` e `AskForReviewOverlay` duplicados | Aplicar o upgrade |

Fora da tabela: `expo-urna` (o ativo é o `expo-urna-v2`), `eleicoes-ota` (checkout do eleicoes-v2), `eleicoes-ota-130`
(gera OTA para o binário 1.3.0 com um shim que repete os 3 s), `expo-bobbie-goods-skia` (HEAD com `alert('asdasdas')`) e as
cópias `-101`/`-sdk55`.

Padrões que valem para vários apps:

- **Monetização no cold start** é o que mais adia a tela útil de quem não é premium: intersticial no mount da home (fakeit,
  bobbie 2×, resultado, eleicoes-v2, divulgacand, titulo, urna-v2) e paywall em toda abertura (fakeit, bobbie, eye). A
  política do AdMob diz "Do not place interstitial ads on app load". É decisão do dono.
- **NativeTabs** do expo-router 57 monta todas as abas no boot e não tem lazy ("This behavior cannot be changed", doc da
  Expo). Efeito de aba invisível roda no cold start: usar o 1º foco (`useFocusEffect` com flag).
- **Prompts no mount** (localização no resultado e no eleicao; ATT próprio no eleicao, eleicoes-v2 e eye;
  `POST_NOTIFICATIONS` no bobbie) colidem com os da lib quando as esperas saem (4.6).
- **Libs ≤ 1.0.27** pedem ATT + push dentro do `prepare`: no 1º launch do iOS o splash fica até o usuário responder.

## 7. Bugs achados no caminho

| Bug | Onde | Efeito |
| --- | --- | --- |
| App-open depois de diálogo do sistema e de intersticial (Android) | `utils/appopen-ads.tsx:25` + `AppStateModule.kt:46-49` | Medido 9× numa sessão de QA; anúncio sobre o conteúdo e, 3×, `show()` com o app em 2º plano (o SDK avisa violação de política) |
| Banner sem o ramo `isAdsEnabled === false` | `banner-ad.tsx:40-47`, `safe-banner-ad.tsx:45-51` | Banner montado antes do veredito nunca desliga; premium dispara um pedido por montagem |
| UMP com erro pula o `mobileAds().initialize()` | `Utils.ts:961-984` | No lab e no logcat de QA do `expo-resultado` o UMP falha com "no form(s) configured" em todas as aberturas registradas; aí os adapters de mediação só sobem no 1º pedido de anúncio |
| `mobileAds().initialize()` sem teto em JS | `Utils.ts:973` | Segura ATT, push, FB e fase 2 (o SDK tem teto próprio de 30 s no Android) |
| Teto do Remote Config ignora o cache | `Utils.ts:580-583` | Rede lenta = ads ligados e `screens` do cache misturado com `utils` do `DEFAULT` |
| Placeholder do OTA sem guard | `Utils.ts:170` | Release do lab faz DNS condenado a cada abertura |
| Peer do hot-updater aceita a faixa do rollback falso e a 1.x | `package.json:47` | `>=0.35.3`; a 1.x foi travada em 21/10/2026 (`<1`), a faixa do rollback falso continua aceita |
| `TEST_PAYWALL_VARIANT = 'b2-removeads'` sem guarda de `__DEV__` | `expo-eleicao/src/app/_layout.tsx:28-29` | O override vence o Remote Config em produção |
| SDK do Facebook com `OAuthException 190` | logcat do `expo-eleicao` | 13 requisições falhando na 1ª sessão; os eventos da Meta podem não estar chegando (conferir no Events Manager) |
| Worker do OTA do `expo-bobbie-goods` | servidor | HTTP 400 a toda checagem do SDK 0.36 |
| Chave da Test Store do RevenueCat em release | lab | O SDK abre "Wrong API Key… The app will close now" e o splash nunca sai |

## 8. Decisões do dono

1. Os 3 s eram tempo de marca? **Respondida em 06/11/2026:** não, eram para o ATT (gambiarra). Saíram na 1.5.7 junto com
   os 2 s e o 1 s, trocados pelo portão de permissões (4.6). Tempo de marca, se um app quiser, vira opção do app
   (`minSplashMs`, padrão 0), nunca timer no caminho do consentimento.
2. O kill switch de ads precisa valer na mesma sessão (o 1º banner espera até ~0,8 s pelo veredito fresco) ou pode valer
   1 sessão depois? **Respondida em 21/10/2026:** toda a config tem de estar fresca antes de mostrar o app, e nada aparece
   e some (4.3). Fica em aberto só a exceção do kill switch no meio da sessão.
3. 1º install sem resposta do Remote Config no teto: ads off (fail-closed) ou ligados pelo `DEFAULT` como hoje?
   **Pela regra de 21/10/2026: ads off** (nada liga sem config fresca). Falta decidir o teto da espera (hoje 10 s).
4. OTA: o `-f` pode deixar de recarregar o app e passar a "baixar já, valer na próxima abertura"? E na 1ª abertura após
   instalar: esperar o OTA (até ~5 s a mais, uma vez) ou rodar o JS da loja?
5. Binário novo de `expo-eleicao` e `expo-bobbie-goods` com hot-updater ≥0.36.19 antes de mexer no OTA deles.
6. App Open continua no portfólio? Intersticial e paywall no cold start continuam? (No bobbie está marcado "não mexer".)
7. Splash: opt-in por app (recomendado) e qual preset; preferir "zerar" (pulo em boot rápido) ou "sempre animar" (+0,3–0,7 s
   até o conteúdo em boot rápido)?
8. Pode mudar o `imageWidth`/a arte do splash Android de `expo-fakeit` e `expo-bobbie-goods` (binário novo)?
9. Algum app roda A/B, Personalization ou Rollouts nos parâmetros `settings`/`utils`/`screens`?
10. Posso criar um worker de OTA e configurar o formulário do UMP só para o lab?

## 9. Como medir no destino

- **Lab, release Android:** `./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a` (o 1º build levou 9m55s;
  só JS, ~1 min), marcadores `[startup]` com `Date.now()` no logcat (`-v epoch`), `am start -W` e a linha `Displayed`;
  blocos intercalados antes/depois com reinstalação e aquecimento. O RevenueCat recusa a chave da Test Store em release:
  usar a chave `goog_` do projeto do lab ou o patch temporário `DangerousSettings.forceAllowTestStoreInReleaseBuilds()`.
  Scripts da medição: `~/appdata/startup-zero-2026-10-20/evidencias/medicao-android/bin` (copiar para o lab se for repetir).
- **Aparelhos:** um Android médio e um de entrada (um Samsung), instalados pela Play (teste interno) para virem com perfil;
  um iPhone antigo e um atual em Release com Instruments › App Launch. Em 4G, com rádio frio. n ≥ 20 intercalado, p50 e p90.
- **Campo:** evento `boot_timing`; Android vitals (tempo de inicialização, 28 dias); Organizer do Xcode.
- **Receita:** por coorte do rollout, 7 dias: `ad_revenue` por sessão, impressões por formato, D1 e D7.

## 10. O que foi verificado e o que não foi

Medido (20/10/2026):

- Cold start do lab em release no emulador Android, antes e depois da ablação (n=10 intercalado + réplicas), incluindo
  1ª abertura após instalar (n=4) e `pm clear` (n=2). As duas últimas mediram a ablação com os defaults do Remote Config, um
  comportamento que o desenho final descarta: não servem como meta.
- Check dos workers reais do hot-updater (curl, 5 rodadas cada), tamanhos dos bundles, `shouldForceUpdate` dos 10 pares.
- Fetch do Remote Config por REST (10 rodadas) e criação do Firebase Installation.
- Bundle de produção do lab (HBC, módulos) e o stub do RevenueCat (−28,3%).
- TypeError do `fetchConfig` modular no RNFB 24.1.1 real (bun).
- `imageNamed('SplashScreenLogo.png')` e a variante dark num asset catalog compilado (simulador iOS, fora do RN).
- Logcats já existentes no repo do `expo-resultado` (TTID, app-opens) e do `expo-eleicao`.

Lido no fonte, sem reprodução:

- Rollback falso do hot-updater em headless (0.36.14–0.36.17) e o ROLLBACK que apaga a pasta em uso no Android.
- Cancelamento do fetch do Remote Config no iOS pelo getter `configSettings` (RNFB ≤ 26.0).
- `onLoad` do Fresco com o desenho bloqueado; luminância das barras no Android 12+; geometria 288/192 dp.
- ATT que volta `notDetermined` com outro prompt pendente; 2º pedido de permissão cancelado no Android.

Não medido:

- iOS em qualquer cenário de tempo; aparelho Android real; rede móvel; a tela útil dos apps reais.
- A cadeia UMP → ATT → push sem os +2 s; o `mobileAds().initialize()` real (o UMP do lab falha antes).
- O handoff do overlay (nada foi implementado).

Evidências desta sessão, copiadas para fora do scratchpad: `~/appdata/startup-zero-2026-10-20/` (o `LEIAME.md` de lá
explica cada pasta: `wf1/`, `wf2/` e `wf3/` com os relatórios em JSON; `medicao-android/` e `sdk58/medir/` com runs, diffs e
scripts; `verif/` com as provas dos revisores; `artifact/` com o fonte da página). Ficaram de fora APKs, `node_modules` e
pacotes extraídos do npm, que dá para regerar.

## 11. E a SDK 58?

Conferido em 20/10/2026 (expo 58.0.16, react-native 0.88.0, Hermes 260318099.0.4): **não mexe nos ~4 s**, que são
código da lib. No fonte dos tarballs, continua igual na 58: o splash do Android segura o 1º desenho até o `hide` e ignora o
`fade`; o Metro fica com `inlineRequires: false`; o router espera até 150 ms pelo initial URL; o `AppStateModule` é idêntico
(o app-open depois de diálogo continua). Nada novo para splash animado (a geometria e os nomes dos recursos são os mesmos).

Medido (templates padrão, build release, emulador Pixel_10a, host carregado; rodadas com carga alta descartadas):

| Template | 1º frame (mediana) | APK | DEX |
| --- | ---: | ---: | ---: |
| SDK 57 (sem R8) | 414 ms (n=11) | 43,8 MB | 43,6 MB |
| SDK 58 (R8 com optimize, padrão) | 420 ms (n=22) | 34,9 MB | 9,8 MB |
| SDK 58 sem R8 | 459 ms (n=20) | 46,6 MB | 45,4 MB |

Diferença 58 − 57: +5 ms, com intervalo de confiança de −105 a +161 ms, ou seja, nada detectável. Do início do bundle ao
`_layout` a 58 tende a ser 10–25 ms mais rápida (dentro do ruído). O R8 da 58 deu −39 ms, sem significância. Dados e
scripts: `~/appdata/startup-zero-2026-10-20/evidencias/sdk58/medir/` (`analise/final.txt` e os `cmp_calmo_*`).

O que a 58 traz e não foi medido aqui: no iOS, registro de módulos mais rápido no launch (terceiros mediram em simulador
~305 ms a menos de cold launch causados pelo `@expo/ui`); no router, o boot deixa de carregar todos os `_layout`; e o
NativeTabs desenha só a aba focada no 1º render, com `activityEnabled` (opt-in) segurando os efeitos das abas escondidas.

Conferido em 21/10/2026: o ganho do iOS é o maior item de fora que a pesquisa achou, e **só existe na 58**. Num app vazio
do SDK 57, ter o `@expo/ui` instalado (que vem com o `expo-router` 57 em todo app do portfólio) leva do spawn ao 1º render
de 403 para 787 ms; com os patches, 482 ms (simulador iPhone 17, release, mediana de 9; expo#51042, 05/10/2026). O
conserto está no `expo-modules-core` 58.0.19 (#51455, #51456) e no `@expo/ui` 58.0.18 (#51459), lido nos changelogs; o
xcframework pré-compilado do `expo-modules-core` 57.0.23 não tem os símbolos novos. Então a frase "a 58 não ajuda" vale
para o Android, que foi o que mediu. No iOS falta medir, de preferência num iPhone antigo.

Custo de migrar: binário novo e loja por app; RNFB 27 obrigatório no iOS (o plugin do RNFB ≤ 26 não insere o
`FirebaseApp.configure()` no template com SceneDelegate), e ele exige SPM e frameworks dinâmicos, o contrário do que a lib
configura hoje, com custo de abertura e um conflito com o SDK do Facebook (seção 13.3); `@expo/ui` deixa de vir com o expo-router 58 e o `glass-button` da lib o importa no topo; reanimated 4.7 +
worklets 0.13, screens ≥ 4.30, RNGMA ≥ 17.3; hot-updater 0.36.19 sem teste no RN 0.88. Recomendação: as correções da lib
primeiro (vão por OTA); a 58 depois de 26/10, a partir da 58.0.16, com a lib adaptada antes.

À parte: segundo a doc da Expo e o blog do RN 0.88, app compilado com Xcode 27 sem o ciclo de vida por cenas não abre
direito no iOS 27. O Xcode 27 já está neste Mac e nenhum app tem `ios.enableSceneSupport`, que já existe na SDK 57.0.23+.
Não testado.

## 12. Ao implementar

- Regras do AGENTS.md na mesma tarefa: `docs/UPGRADE-EXPO57-EXPO-UTILS.md` (contrato de boot: `handleReady`,
  `initHotUpdater`, Remote Config, consentimento), README (a seção do template ainda é a da 1.0.26), CLAUDE.md ("Runtime
  Debugging Gotchas": gate aguardado e snapshot do banner deixam de ser verdade; `ensureInitialized` proibido; o tick
  não-zero do 4.6), `index.ts`/`index.d.ts` para API nova (`waitConsentFlowDone`, `withExpoUtilsSplash`, veredito de ads)
  e `docs/ANALYTICS-EVENTS.md` (`boot_timing`, `ota_*`, `cfg_fresh`/`cfg_age_h`, evento do splash).
- Testes bun para a lógica pura: decisão do modo do Remote Config (tabela de casos), orquestração com um RC falso que
  cancela o fetch em voo, sonda contra o RNFB 24.1.1 real, política do OTA, presets e geometria do splash.
- Aceite no `expo-utils-lab` em release, Android e iOS, com o lab já como bancada válida (4.0).

## 13. Próxima versão da lib: o que as libs novas mudam

Pesquisa de 21/10/2026, só leitura: código dos pacotes baixados do npm, notas de versão, docs e issues. Nada foi medido
em aparelho. Enquadramento do dono: a próxima versão da lib sobe para o próximo Expo SDK com todas as dependências
atualizadas e binário novo em cada app; nada é para resolver agora por OTA. Em 21/10/2026 o próximo SDK é o **58**
(58.0.16, RN 0.88.0, React 19.3.0). Não há 59 no npm, nem canary, e o RN 0.89 só tem nightlies.

Consequência para o resto do plano: mudança nativa entra no escopo, os pisos de peer podem subir (RNFB 27, hot-updater
1.1.1, RNGMA 17.3) e as restrições que vinham das versões velhas caem. Relatórios completos, com as citações
`arquivo:linha`: `~/appdata/startup-zero-2026-10-20/evidencias/pesquisa-2026-10-21/` (`hot-updater/`, `firebase/`,
`libs/`, `firebase-js/`).

### 13.1 Resumo

| Item | Efeito na abertura | Quem mediu | Veredito |
| --- | --- | --- | --- |
| Expo 58 no iOS: registro de módulos (`expo-modules-core` ≥ 58.0.19, `@expo/ui` ≥ 58.0.18) | app vazio do SDK 57 com `@expo/ui`: 787 ms; com o conserto, ~482 ms do spawn ao 1º render | terceiro, simulador iPhone 17, mediana de 9 (expo#51042) | **vale**, vem com o 58; medir num iPhone |
| Hot Updater 1.1.1 | check de ~301 para ~50 ms com cache quente; 1ª OTA depois de instalar −19% (Brotli) e reaproveita os assets embutidos | autor (09/10/2026); Brotli medido no bundle do lab | **vale** junto com o 4.4; sozinho não tira a espera |
| Remote Config do Hot Updater (1.0+) | leitura síncrona do aparelho; busca no mesmo Worker, com 304; sem Firebase Installation | ninguém | **talvez**: medir no lab |
| RNFB 27 como piso | simplifica o 4.3: somem os bugs do 24–26.2; a espera pela rede fica, pela regra do dono | lido no fonte | **vale** |
| Remote próprio na borda da Cloudflare (13.8) | a espera fresca de ~1,0 s cai para ~0,2–0,4 s; na 1ª abertura, de 1,58 s para o mesmo ~0,2–0,4 s (sem Installation) | 154 × 393–470 ms medidos do Mac; no app, estimado | **talvez**: medir no lab |
| RNFB 27 no iOS: SPM + frameworks dinâmicos obrigatórios | de 13 para ~24–51 frameworks dinâmicos, +30 a +230 ms antes do 1º frame; SDK do Facebook não linka em dinâmico (fbsdk-next#678) | estimativa | **risco: medir antes de decidir** |
| expo-router 58.0.18+ | `_layout` carregado só quando a rota pede; NativeTabs desenha só a aba focada no 1º render | ninguém | **vale** |
| Stub do SDK web do RevenueCat | HBC −28,3% | medido no lab (20/10) | **vale**: a 10.15.0 ainda avalia o UMD de 966 KB no import |
| worklets 0.13 e R8 padrão | −17,5 ms de bloqueio do JS (moto g05); R8 sem diferença significativa no template | Software Mansion; plano | vêm com o 58 |
| nitro-fetch `prefetchOnAppStart` | até a 1ª API: warm start −267 ms (iOS) e −650 ms (Android) | Margelo, autora da lib (caso Expensify) | **talvez**, só para API própria da home |
| MMKV v4 | leituras do boot (poucas no caminho crítico) | ninguém para a lib | **talvez**; antes, juntar num `multiGet` |
| Baseline Profiles | JIT do Kotlin/Java | `-m speed` no emulador não ganhou (20/10) | **talvez**: teste `verify` × `speed` num Android de entrada |
| Medição: `react-native-performance` 7, `react-native-release-profiler`, Rozenite, EAS Observe | — | — | **vale** (Observe: piloto num app) |
| Firebase em JavaScript no lugar do nativo | bundle +176 KB; só o Remote Config roda; perde Analytics, Crashlytics e push | medido (13.5) | **não** |
| Hermes V1, Static Hermes, RN 0.86–0.89, async routes no nativo, tree shaking, Re.Pack, Rock, bootsplash/Lottie, `react-native-boost`, AsyncStorage 3, Performance Monitoring, `downloadDefaults` | já está nos apps, não existe ou não acelera | — | **não** |

Escala: nenhum item de fora chega perto das 3 esperas da própria lib (−4 s no lab). Os ganhos de fora somam centenas de
ms no iOS e dezenas no Android. O custo novo do iOS (frameworks dinâmicos) é da mesma ordem do ganho do registro de
módulos.

### 13.2 Hot Updater 1.1

Linha do tempo: 1.0.0 em 11/10/2026, 1.1.0 em 19/10/2026 (brownfield), 1.1.1 em 20/10/2026 (primeira 1.1 que compila no
Android com RN 0.88, Kotlin 2.2; issue #1589). O `latest` do npm é a 1.1.1; a v0 fica na tag `v0` (0.36.19).

O que muda na abertura:

- **Sozinho não acelera.** O nativo não passou a checar sozinho num app greenfield, e a escolha do bundle na abertura é a
  mesma da 0.36 (lê o manifest e confere cada arquivo, sem hash). Enquanto a lib esperar check + download + reload antes do
  `prepare`, a espera continua. O item 4.4 continua necessário.
- **O check fica mais leve.** O servidor v1 publica um catálogo cacheável e o aparelho escolhe o update localmente, com
  `If-None-Match`/304. O autor mediu mediana de 301 ms (0.36.18) contra 50 ms (v1), com cache quente (blog de
  09/10/2026). O cache do catálogo dura 5 s + 5 s, então app de pouco tráfego vai quase sempre ao Worker; esse tempo
  ninguém mediu.
- **A 1ª OTA depois de instalar fica menor.** Reaproveita os arquivos embutidos iguais (no Android até PNG recomprimido),
  usa Brotli e baixa 16 arquivos em paralelo. No Hermes do lab (4,49 MB): zip 1,88 MB, Brotli 1,52 MB, −19,4% (medido em
  21/10/2026). O Hermes ainda vem inteiro; o patch a partir do embutido só está no repositório (PR #1604), sem release.
- **Continua igual:** aplicação na próxima abertura a frio, nenhum `ON_NEXT_RESUME`, nenhum teto global de check ou
  download, rollback automático só até o 1º conteúdo nativo (erro pego por error boundary não volta o bundle, #1366).
- **Rollback para o embutido apaga as pastas na hora nas duas plataformas**, inclusive a do bundle em uso: a regra 3 do
  4.4 vale também no iOS.
- **O bundle do OTA já sai em bytecode do Hermes**, então abrir com bundle de OTA não paga compilação de JS: o adaptador
  do Expo chama `compileHermes` quando o `jsEngine` é `hermes` (o padrão), na 0.36.19 e na 1.1.1 (`@hot-updater/expo`,
  `dist/index.mjs`, `isHermesEnabled` + `compileHermes`). O bundle de release embutido do lab começa com o número mágico do
  HBC (`c6 1f bc 03 c1 03 19 1f`). O cuidado que fica é a versão do bytecode: bundle gerado com o Hermes do RN 0.88 não roda
  num binário do RN 0.86 (alvo `-t` fechado por versão nativa).

O item 4.4 com a 1.1.1 em todos os binários:

| Regra | Com a 1.1.1 |
| --- | --- |
| 0. Gate pela faixa 0.36.14–0.36.17 | **cai** (a correção do push headless está na 1.x) |
| 1. Check depois do 1º commit, sem espera | igual (o SDK não checa sozinho); o check fica mais barato |
| 2. Baixar logo; URL assinada de 60 s | **a parte dos 60 s cai**: o artefato é resolvido dentro do `updateBundle()` e as URLs valem 1 h |
| 3. Rollback com a UI na tela fica para a próxima abertura | igual, nas duas plataformas (`transitionKind === "USE_BUILTIN"`) |
| 4. Esperar o check só com bundle não provado | igual, com o sinal pronto `getActiveUpdateState().verificationPending` no 1º render |
| 5. 1ª abertura depois de instalar | decisão do dono, mais barata: binário novo traz JS recente e a 1ª OTA encolhe |
| 6. `ON_NEXT_RESUME` só opt-in | igual (usar `isUpdateDownloaded()` + `AppState`) |
| 7. Telemetria e guarda de URL | mais simples: plugin de cliente com `onAppReady`/`onUpdateCheck`/`onBundleDownloaded`/`onUpdateError`; a guarda ganha a chave `x-api-key` |

Custo:

- Um servidor v1 por app: Worker e D1 novos, o R2 pode ser o mesmo (com credenciais S3 para assinar as URLs), chave de
  cliente no header `x-api-key`, e o banco começa vazio (republicar os bundles).
- Não há ponte entre v0 e v1. Os Workers v0 ficam no ar para os binários atuais, e OTA para eles só sai de um checkout v0
  separado.
- A API usada hoje quebra: `HotUpdater.init` devolve uma instância e o `checkForUpdate`/`reload` estáticos não existem mais
  (o try/catch de hoje desligaria o OTA em silêncio). O plugin do Expo passa a ser `@hot-updater/expo`, e a URL perde o
  `/api/check-update`.
- Peers da próxima versão: `@hot-updater/react-native`, `@hot-updater/expo` e `hot-updater` em `>=1.1.1 <2`, todos na
  mesma versão. Muda também `bin/install.js` (`--hot-updater`), `templates/Strings.ts` (URL e a chave nova) e o playbook.
- Esboço do `initHotUpdater` novo (instância no 1º render; esperar até 1,5 s só com bundle não verificado ou rollback
  pendente; senão checar sem esperar e deixar o download preparado): §7.4 do relatório `hot-updater/RELATORIO.md`. Não
  testado.

Remote Config do Hot Updater (desde a 1.0.0; PR #1486, 08/10/2026), lido no fonte do `@hot-updater/plugin-remote-config`
1.1.1 e na doc:

- Valores padrão no app; os últimos valores ativados ficam num armazenamento nativo e são lidos de forma síncrona
  (`getStorageItem` é uma chamada TurboModule síncrona), sem espera no boot.
- A busca vai ao mesmo Worker (`GET /remote-config`), com ETag/304 e intervalo mínimo padrão de 12 h; não precisa de
  Firebase Installation.
- Condições só por plataforma, canal, versão do app, % de instalações, cohort, fingerprint e data. Sem país, idioma, público
  nem A/B com análise. Limite de 60.000 caracteres de JSON; as configs de hoje (`rc-config-*.json`) têm de 0,3 a 13 KB.
- Para a lib: tiraria o Firebase Remote Config e o Firebase Installation do caminho do veredito de ads. Custa refazer o
  publicador do pldev (`rc push`), abre mão do A/B e das condições do Firebase, e o recurso tem duas semanas. Candidato a
  medir no lab com o Worker v1 próprio, não a padrão.

Brownfield (1.1.0): API nativa (iOS `HotUpdaterInstance(HotUpdaterOptions(...))`, Android
`HotUpdater.init(context, HotUpdaterOptions(...))`) para app nativo que embute React Native como XCFramework/AAR; o
código nativo confere a atualização antes de o React Native subir, com prazo. Não muda nada num app Expo greenfield: o
plugin injeta os mesmos `getJSBundleFile`/`bundleURL()`. Explicação com desenhos e prints:
https://claude.ai/artifact/86BsSaV799M1yqCyywLn2V.

Riscos: linha muito nova (11 releases em 10 dias); o E2E com RN 0.88 ainda não foi mesclado (PR #1609); a marcação do
launch no iOS com o `SceneDelegate` do template 58 não foi testada por ninguém.

### 13.3 Firebase com o RNFB 27 como piso

O que some do 4.3:

- O TypeError do `fetchConfig` (consertado na 25.0.0, 23/06/2026).
- O cancelamento do fetch por leitura no iOS (consertado na 26.3.0, 20/08/2026). O **setter** de `settings` ainda recria
  a sessão no SDK 13.0.0: gravar `settings` uma vez, antes do 1º fetch.
- O Remote Config na main thread do iOS (sai na 26.0.0, TurboModule).
- O sentinel `RNFB_MODULAR`: `rc.settings = ...` e `rc.defaultConfig = ...` são enfileirados e o fetch espera.

O que fica: `ensureInitialized` proibido (código idêntico de 24.1.1 a 27.0.0); no Android, `fetchConfig` segura a única
thread do executor do Remote Config (usar `fetchAndActivate`); e `fetchTimeMillis > 0` não prova cache, porque no iOS o
`lastFetchTime` vai no backup e o banco não (há um bug aberto em que o Remote Config fica vazio depois de restaurar,
firebase-ios-sdk#15764).

Desenho com o piso 27 e a regra do dono (4.3; não testado):

1. Uma vez na sessão, antes de tudo: `rc.settings` (intervalo 0, `fetchTimeoutMillis` = teto) e `rc.defaultConfig` com a
   config embutida no build (gerada dos arquivos do pldev, sem tokens), que só serve de reserva.
2. **Um** `await fetchAndActivate(rc)` com o teto, o mais cedo possível; o splash fica na tela até ele terminar.
3. Ok: ler os blocos e renderizar. Falha ou teto: renderizar com a última config boa (ou a embutida) e anúncios desligados.
4. Nada de `onConfigUpdate` aplicando no meio da sessão: a config fica congelada até a próxima abertura.

Com o 27 somem o sentinel `RNFB_MODULAR` e o cuidado de deixar o fetch como última chamada nativa (as escritas são
enfileiradas e o fetch espera por elas). A espera pela rede fica, porque é a regra.

Outras saídas do Firebase, conferidas:

- **Tempo real** (`onConfigUpdate`, no modular desde a 24.1.1): o SDK busca sozinho quando o template muda, mas não ativa,
  para em 2º plano, espera de 0 a 3 s aleatórios antes de buscar e nunca avisa "está em dia". Com a regra do dono, não
  serve: aplicar no meio da sessão faz coisa aparecer e sumir, e na abertura seguinte o app busca de novo de qualquer jeito.
- **`downloadDefaults`** (REST/console): só o valor padrão de cada parâmetro, sem os condicionais. O `settings` de cada app
  vem por condição `app.id`/`app.version`, então não serve; embutir dos arquivos do pldev continua o caminho.
- **Performance Monitoring:** o `_app_start` termina no `onResume()` (Android) e logo depois de o app ficar ativo (iOS),
  antes do JS e do `hideAsync`. Não vê a espera de 3 s nem o fetch: não serve de baseline.
- **SDKs nativos de 2026** (Apple 12.10 → 13.0.1, BoM 34.10 → 35.0.2): nada de init preguiçoso, nada no
  `FirebaseInitProvider`. O RNFB 27 puxa Apple 13.0.0 (só SPM) e BoM 35.0.0 (minSdk 24).

**O risco do iOS: SPM + frameworks dinâmicos obrigatórios.**

- O RNFB 27 aborta o `pod install` com `$RNFirebaseDisableSPM` e com linkagem estática ("SPM + static linkage is not
  supported"), lido em `firebase_spm.rb` do `@react-native-firebase/app` 27.0.0. A lib faz hoje exatamente as duas coisas
  (`useFrameworks: "static"` + `forceStaticLinking` em `bin/install.js:712-738`; `$RNFirebaseDisableSPM` em
  `app.plugin.js`).
- Ficar estático só é possível no RNFB ≤ 26.4.0 com Firebase iOS ≤ 12.19.0, a última no CocoaPods. O Firebase 13 sai só por
  SPM, e o trunk do CocoaPods fica só leitura em 02/12/2026. No Expo 58 o plugin do 26.4 não acha onde pôr o
  `FirebaseApp.configure()`, então a lib teria de inserir a linha. É congelar o Firebase do iOS.
- **Custo de abertura:** o lab embute hoje 13 frameworks dinâmicos (conferido no `.app`). Com o RNFB 27, estimativa de
  ~36–51, ou ~24–39 forçando estático o que não é Firebase. Num teste sintético, cada framework custou ~2,9 ms num iPhone
  14 Pro: +30 a +230 ms antes do 1º frame. É extrapolação, não medida.
- **Conflito com o SDK do Facebook:** o `react-native-fbsdk-next` 13.4.3 (sem release desde 02/02/2026) não linka com
  `use_frameworks! :linkage => :dynamic` (símbolos `RCT*` indefinidos; issue #678, aberta em 13/08/2026 por causa do
  próprio RNFB 26 em modo SPM, fechada pelo bot de inatividade em 20/09/2026; um usuário diz que continua). Todo app do
  portfólio tem o SDK do Facebook.
- Mitigações a testar: dinâmico só para o que o RNFB exige (os pods `RNFB*` e o Firebase) e estático para o resto; mergeable
  libraries do Xcode 15+ (risco de símbolo duplicado); um framework dinâmico único do Firebase (existe no RNFB 27 só como
  sonda de CI).

### 13.4 Expo 58 e as outras libs

- **iOS: registro de módulos** (13.1 e seção 11). Vem com o 58. Manter os módulos pré-compilados ligados (padrão): num app
  de 37 módulos, compilado do fonte o registro custava ~1,7 s contra ~0,6 s pré-compilado (simulador, PR #51365).
- **`expo-router` 58.0.18+:** não carrega mais todos os `_layout` no boot (PR #51124); o NativeTabs desenha só a aba focada
  no 1º render, e as outras montam logo depois (PR #48618); `activityEnabled` (experimental) faz as abas escondidas não
  rodarem efeitos. Para o `expo-bobbie-goods` (metade dos ~35 MB por abertura vem das abas): testar.
- **`@expo/ui`** deixa de vir com o `expo-router` 58: a lib tem de declarar a dependência (o `glass-button` importa no
  topo), em ≥ 58.0.18.
- **Hermes V1** já roda em todos os apps (padrão desde o RN 0.84; as chaves de desligar saíram no 0.87). Static Hermes não
  saiu. RN 0.86–0.89: nada de abertura para adotar. As flags `RCT_REMOVE_LEGACY_*` do 0.88 quebrariam os SDKs que ainda usam
  `RCT_EXPORT_MODULE` (fbsdk, RNGMA, purchases, RNFB, Clarity, screens).
- **Xcode 27** (já neste Mac): o `expo-modules-core` 58 consertou um crash no launch (`_swift_allocateMetadataPack`) de apps
  com módulos pré-compilados compilados no Xcode 27 (#51463).
- **Tirar o `expo-insights`** se ninguém olha o painel do EAS Insights: um módulo a menos no registro do iOS e uma chamada de
  rede a menos na abertura. Não medido.
- **Medição** (para o 4.0): `react-native-performance` 7.0.0 (marcas nativas; no iOS bridgeless funcionam a partir do RN
  0.87) alimenta o `boot_timing`; `react-native-release-profiler` 1.0.0-alpha (perfil de release desde antes do Hermes);
  require profiler do Rozenite (dev: quanto custa cada `import`, para achar o próximo "UMD do RevenueCat"); EAS Observe (GA
  em 25/08/2026, grátis até 100 mil eventos/mês, `sampleRate`) como piloto num app; tem crash aberto no iOS pelo swizzle do
  `URLSessionTask.resume` (#51959).

Dependências do portfólio no Expo 58 (pin do `bundledNativeModules.json` do expo 58.0.16 ou release mais nova, 21/10/2026):

| Pacote | Versão alvo | O que importa |
| --- | --- | --- |
| `@react-native-firebase/*` | 27.0.0 | 13.3; o `remote-config` 27 exige o `analytics` 27 |
| `@hot-updater/*`, `hot-updater` | 1.1.1 | 13.2 |
| `react-native-google-mobile-ads` | 17.3.1 | exige a nova arquitetura; 17.2.0 tem `useAppOpenAdManager` e "suppress app-open auto-show after another fullscreen ad" (AO-2), que encosta no bug do app-open do 4.1; os adapters de mediação da lib foram pinados contra GMA 13.5/25.4 e têm de ser revalidados |
| `react-native-purchases` | 10.15.0 | nada de abertura; continua carregando o UMD web (manter o stub) |
| `react-native-reanimated` / `react-native-worklets` | 4.7.1 / 0.13.0 | pins do 58; worklets 0.13 prepara o runtime de UI em 2º plano |
| `react-native-screens` | ~4.30.0 | pin do 58; nada de abertura |
| `react-native-fbsdk-next` | 13.4.3 | sem release desde 02/02/2026; conflito com frameworks dinâmicos (13.3) |
| `@microsoft/react-native-clarity` | 4.9.2 | exige `react-native-svg` ≥ 14 |
| `expo-tiktok-ads-events` | 0.1.6 | iniciado pelo JS; build de teste no 58 |
| `@react-native-async-storage/async-storage` | 2.2.0 | pin do 58 (a 3.x não traz nada de abertura) |
| `expo-router` / `@expo/ui` | 58.0.24 / 58.0.21 | 13.4 |

Nem todo app está no 57: `expo-eleicoes-v2` e `expo-omni` estão no 56, `expo-heritage` no 55, `expo-teaformen` e
`expo-divulgacand` no 53/54. Para esses o salto é maior.

### 13.5 Firebase em JavaScript (pergunta à parte)

Pergunta do dono: compensa tirar o Firebase nativo e usar o SDK JavaScript? **Não.** Medido num projeto Expo 57 isolado e
num ambiente RN simulado (`firebase` 13.0.0, de 07/10/2026; nada foi enviado ao Firebase, ao GA4 nem ao RevenueCat).

- **Só o Remote Config roda em JS no RN, e com três polyfills** (IndexedDB que persista, `crypto.getRandomValues`,
  `navigator.onLine`). Sem IndexedDB persistente, cada abertura cria um Firebase Installation novo (medido: 2 aberturas, 2
  criações). Analytics (`isSupported()` falso; o SDK JS é o gtag de stream web), Messaging (sem API de tópicos; a Instance
  ID API, que faria a ponte APNs → FCM pelo servidor, é desligada em 29/09/2027) e Crashlytics (não existe para RN) não têm
  caminho. Auth e Firestore funcionam.
- **O que se perderia:** `first_open` e os outros eventos automáticos (o Measurement Protocol proíbe esses nomes),
  DebugView, o `ad_impression` do AdMob (ILRD), as conversões do Google Ads, as audiências, o `$firebaseAppInstanceId` do
  RevenueCat, o crash nativo, o push com tópicos e as condições `app.id`/`app.version` do `settings`.
- **Bundle: fica maior.** O RNFB como a lib usa ocupa +99,7 KB de JS minificado (+177 KB de HBC). A troca completa daria
  +176 KB de JS e +241 KB de HBC a mais que hoje, e o HBC vai sem compressão no APK.
- **Binário:** sairiam ~2,3 MB de um APK de 73 MB (o Firebase da lib tem 1,59 MB de DEX definido, mais 1,32 MB de `.so` do
  Crashlytics) e ~5–6 MB no iOS (estimado), mas só se tudo saísse, e o primeiro item impede.
- **Startup:** o init nativo do Firebase no Android tem mediana de 24,5 ms na main thread (n=62; 51 ms na 1ª abertura),
  quase todo Crashlytics, que fica de qualquer jeito. A rede do Remote Config é a mesma pelo SDK JS ou por REST, porque os
  endpoints são os mesmos.
- **Híbrido** (só o Remote Config fora do nativo, por REST próprio ou JSON num Worker): −8 a −13 KB de JS/HBC, −70 KB de
  DEX e −4 pods no iOS. A rede só melhora com JSON em CDN (~0,12 s contra ~0,47 s, e sem Installation no 1º install).
  Com a regra do dono (4.3) esse ganho vale em **toda** abertura, porque toda abertura espera a rede: ver 13.8. É o mesmo
  nicho do Remote Config do Hot Updater (13.2).

Trocas pontuais que valem (nenhuma troca o Firebase por JS):

- **Parar de instalar Firestore/Auth nos apps que não usam** (já está no 4.7): −3,0 a −3,2 MB de DEX definido no Android,
  o dobro do Firebase que a lib usa (medido nos APKs de fakeit, heritage e lab), e −14 pods no iOS (gRPC, abseil,
  BoringSSL, leveldb).
- **`analyticsOnDeviceConversion` por app:** o `GoogleAdsOnDeviceConversion`, ligado por padrão pelo plugin, tem 2,51 MB no
  arm64 (medido com `size` nos `.a`). Desligar onde não há campanha de app iOS no Google Ads. Esse pod já causou crash na
  abertura (o RNFB 24.1.1 voltou o iOS SDK por isso) e um deadlock consertado no Firebase 13.
- O SDK JS **não resolve** o risco do RNFB 27 no iOS (13.3): Analytics, Crashlytics e Messaging continuam nativos.

### 13.6 Ordem para a próxima versão

1. **Medir antes** (4.0), agora com as ferramentas de 13.4, e o lab como bancada válida: Worker v1 próprio do Hot Updater,
   formulário do UMP e a chave `goog_`.
2. **Spike de iOS no lab, antes de qualquer outra coisa nativa:** Expo 58 + RNFB 27 (SPM, dinâmico) + `fbsdk-next`.
   Compila? Quantos frameworks entram no `.app`? Quanto custa no Instruments › App Launch num iPhone, a frio, contra o build
   estático de hoje? O resultado decide entre RNFB 27 e RNFB 26.4 estático (decisão 11).
3. **Boot da lib** (4.1, 4.2, 4.3 com a regra do dono e o desenho de 13.3, 4.4 com a 1.1.1, stub do RevenueCat, `@expo/ui`
   explícito). Antes de fechar o 4.3, a medição do remote próprio (13.8), que decide entre Firebase e remote próprio.
4. **Servidores v1 do Hot Updater**, um por app, com o v0 no ar para os binários antigos.
5. Splash adaptativo (4.5), agora com as mudanças de binário que ele pedia (`windowBackground`, cor da root view do iOS,
   `imageWidth`).
6. Consentimento sem os +2 s (4.6).
7. Itens por app (seção 6).

### 13.7 Decisões novas do dono

11. iOS: RNFB 27 (SPM + frameworks dinâmicos, custo de pré-main e o conflito com o SDK do Facebook) ou RNFB 26.4 estático
    (Firebase iOS congelado na 12.19.0)? Depende do spike de 13.6.
12. Remote Config do Hot Updater no lugar do Firebase Remote Config para o `settings`? Perde A/B, público e país, e o pldev
    muda.
13. OTA: migrar cada app para o servidor v1 e manter o v0 no ar para os binários velhos (com checkout v0 separado), ou
    congelar o OTA dos binários velhos?
14. Piloto do EAS Observe num app (custo e o crash aberto do swizzle no iOS)?
15. Remote próprio no lugar do Firebase Remote Config (13.8)? Se sim: JSON estático na Cloudflare ou o Remote Config do
    Hot Updater, e assinatura da resposta.
16. Teto da espera pelo Remote Config: o dono quer "bem mais de 10 s"; proposta de 30 s, sem esperar quando não há
    conexão e com "Conectando…" no splash depois de ~8 s. Na volta do 2º plano: modos 1 e 2, parametrizados por app
    (4.3, `resume_config`); para a volta rápida já mostrar a mudança, `curtain_on_change` com 0 minuto. Falta o número.
17. Janela curta depois de sair do app: voltou em menos de N minutos, abre direto com a config baixada na saída (13.8)?
    Sim ou não, e quantos minutos.

### 13.8 Remote próprio: a abertura fica mais rápida?

Pergunta do dono (21/10/2026): com a regra do 4.3, um Remote Config próprio, que "só lê e faz cache, tudo rápido", com
criptografia, deixaria a abertura mais rápida?

**Sim, deve ficar, porque a espera vira uma ida e volta curta.** Com a regra, o cache não acelera nada: toda abertura
pergunta ao servidor, e o cache só serve de reserva quando a rede falha. O que acelera é o servidor responder rápido e a
pergunta sair cedo.

| | Firebase Remote Config | Remote próprio na borda da Cloudflare |
| --- | --- | --- |
| Do Mac, conexão nova a cada pedido (21/10/2026, n=12) | 393 ms só a ida e volta ao servidor (resposta 404); o fetch de verdade levou ~470 ms (20/10) | 154 ms (arquivo de 84 bytes no `numerodoscandidatos.com.br`, Cloudflare); jsDelivr 119 ms |
| 1ª abertura | mais a criação do Firebase Installation, ~0,53 s (20/10) | nada a mais |
| No app (lab, emulador) | 1.022 ms por abertura e 1.581 ms na 1ª (medido em 20/10) | ~0,2–0,4 s (estimado, não medido) |
| Ganho estimado | — | ~−0,6 a −0,8 s por abertura; ~−1,2 a −1,4 s na 1ª |

No app o Firebase custa o dobro do fetch REST (1.022 × ~470 ms): o resto é o SDK (token do Installation, gravação em
disco, ativação, ponte) e a rede do emulador. Um `fetch` do JS para um arquivo estático não tem quase nada disso.

Como deixar a espera perto de zero (estimativas; medir no lab):

1. **Começar a busca no nativo**, na abertura do processo, antes do bundle JS. Ela corre junto com os ~430 ms de nativo +
   bundle (medido no lab); com ~0,15–0,3 s de ida e volta, a resposta tende a chegar antes de o JS precisar dela. Dá para
   fazer com o `react-native-nitro-fetch` (`prefetchOnAppStart`; a Margelo mediu −267 ms no iOS e −650 ms no Android até a
   1ª API, e o Android leva o Cronet de 13,7 MB) ou com um módulo nativo pequeno da lib. Com o Firebase também daria
   (chamar o fetch do SDK nativo no `onCreate`/`didFinishLaunching`), mas o JS precisaria esperar essa mesma busca, e isso
   exige código nativo próprio.
2. **Servidor na borda e resposta pequena:** JSON estático por app e plataforma (Cloudflare Pages, R2 ou static assets de
   Worker; nada consultando banco por pedido), com ETag/304. Os Workers do Hot Updater que consultam o D1 levam 335–638 ms
   (20/10): um arquivo estático é bem mais rápido.
3. **Pronto, sem escrever do zero:** o Remote Config do Hot Updater 1.x (13.2) já é isso: busca no mesmo Worker do OTA,
   ETag/304, valores guardados no aparelho, condições por versão, canal e % de instalações. Para a regra do dono, chamar
   `fetchAndActivate({force: true})` com `await` no boot.

O que se perde saindo do Firebase: condições por país, idioma e público, A/B com análise, o console e o `rc push` do pldev
(que teria de publicar no remote novo). Parte volta fácil: o país vem de graça na borda (`request.cf.country` num Worker),
a língua e a versão o app manda na URL, e a escolha por `app.id`/`app.version` do `settings` vira o nome do arquivo.

**Criptografia não pesa na velocidade.** Decifrar ~13 KB com AES-GCM em TS puro (a lib já tem `utils/aes-gcm.ts`) deve
custar de poucos a dezenas de ms no Hermes (estimado). Mas cifrar com a chave dentro do app só esconde o conteúdo de quem
olha a rede. O que impede alguém de mudar a resposta, por exemplo para desligar os anúncios com um proxy, é **assinar** o
JSON e conferir a assinatura no app. Com HTTPS, isso só importa para quem instala um certificado próprio no aparelho.

**Conferir o hash antes de baixar** (ideia do dono, 21/10/2026): o app manda a impressão digital da config que já tem, e
o servidor responde "não mudou" sem mandar nada, ou manda a config nova. Faz sentido e já existe pronto no HTTP: é o
ETag com `If-None-Match` → `304 Not Modified` (o Remote Config do Hot Updater já usa). O hash nem precisa ser calculado no
celular: o servidor manda o ETag junto com a config, e o app só devolve na próxima abertura. **Mas não acelera:** medido
do Mac no site do dono (Cloudflare), conexão nova a cada pedido, n=14 intercalado, baixar 10,6 KB ou 27 KB levou 136 ms, e
só conferir o hash levou 136/135 ms. O tempo é a ida e volta (conexão, TLS, pergunta e resposta), não o tamanho: a maior
config tem 13 KB (~4 KB comprimida), que cabe na 1ª leva de pacotes do TCP. Com a regra do 4.3 a pergunta acontece de
qualquer jeito. O 304 economiza dado e bateria, não tempo; vale usar porque é de graça.

**Parte em C para decifrar:** também não muda a velocidade (decifrar ~13 KB custa milissegundos em JS e menos em C). Em C a
chave fica mais difícil de achar do que no bundle JS, mas continua extraível por quem souber fazer engenharia reversa. Para
impedir que alguém altere a resposta, o que resolve é a assinatura: a chave pública dentro do app não é segredo.

**O que tiraria a ida e volta inteira:** só pular a pergunta, o que quebra a regra do 4.3. Uma janela curta (por exemplo,
"conferiu há menos de 1 minuto, não confere de novo") pegaria quem fecha e reabre o app em seguida, com o custo de uma
mudança publicada nesse minuto valer só na abertura seguinte. Push avisando "a config mudou" não serve sozinho: a entrega
não é garantida. Decisão do dono.

**Buscar a config quando o app vai para o 2º plano** (ideia do dono, 21/10/2026): o app baixa e guarda a config na saída,
e a próxima abertura usa essa cópia sem ir à rede. Sozinha, quebra a regra do 4.3: a cópia é fresca do momento em que a
pessoa saiu, não do momento em que ela volta (saiu às 13h com anúncios ligados, você desligou às 14h, ela abre às 15h e os
anúncios aparecem). Ajuda de dois jeitos:

1. **Como reserva** do passo 4 do 4.3: se a busca da abertura falhar, a cópia da saída é bem mais nova que a da última
   abertura. Custa um pedido a mais por saída. Vale fazer.
2. **Com uma janela curta**, por decisão do dono: saiu há menos de N minutos, abre direto com a cópia da saída. Pega quem
   troca de app e volta logo; uma mudança publicada nesse intervalo vale na abertura seguinte. Antes de decidir, medir no
   GA4 quanto tempo passa entre uma sessão e a próxima.

A busca na saída costuma terminar (~0,15 s contra os segundos que o sistema dá ao app antes de pausá-lo; no Android o
`fetch` segue com a Activity pausada, só os timers do JS param), mas não é garantida: sem rede, ou se o sistema matar o
processo antes. Por isso é reserva, nunca a fonte principal.

**Aguenta 1 milhão de usuários por dia?** (pergunta do dono, 21/10/2026) Sim, se for arquivo estático na borda. Com ~3
aberturas por usuário, são ~3 milhões de pedidos por dia, ~35 por segundo em média; um push para todo mundo pode dar
alguns milhares por segundo por alguns minutos. Isso a CDN serve do cache de cada data center, sem chegar a servidor
nenhum.

| Como servir | 1 milhão de usuários/dia (~90 milhões de pedidos/mês) | Fonte |
| --- | --- | --- |
| Arquivo estático (Pages ou static assets de Worker) | grátis e ilimitado | developers.cloudflare.com/workers/platform/pricing, atualizada em 02/10/2026 |
| Worker com lógica por pedido (país, versão) | ~US$ 29/mês: US$ 5 com 10 milhões inclusos + US$ 0,30 por milhão. O plano grátis (100 mil pedidos/dia) não chega | mesma página |
| Worker lendo o KV a cada pedido | + ~US$ 40/mês de leituras (US$ 0,50 por milhão depois de 10 milhões) | mesma página |
| Worker consultando o D1 a cada pedido | **engargala**: cada banco atende uma consulta por vez, ~1.000/s com consultas de 1 ms, e devolve "overloaded" quando a fila enche | developers.cloudflare.com/d1/platform/limits, atualizada em 21/04/2026 |

O último caso é o desenho dos servidores v0 do Hot Updater de hoje, que consultam o D1 em toda checagem (335–638 ms medidos
em 20/10); o v1 põe o catálogo em cache na borda (13.2). Ao publicar uma config nova, o deploy do Pages troca tudo de uma
vez; com R2, a publicação apaga o cache da URL.

O risco do remote próprio não é carga, é queda. Pela regra do 4.3, se o servidor cair o app abre sem anúncios para todo
mundo enquanto durar, e a Cloudflare já teve queda global: 18/11/2025, a pior dela desde 2019 segundo a própria empresa
(X, ChatGPT e milhares de sites fora do ar). Saída: um endereço de reserva em outro provedor, que o app tenta quando o
principal falha rápido. O próprio Firebase Remote Config pode ser a reserva, com o pldev publicando nos dois.

Medição que decide (lab em release; emulador e um aparelho real em 4G): (a) Firebase como hoje; (b) `fetch` do JS para um
JSON estático na Cloudflare, começando no import da lib; (c) o mesmo com a busca começando no nativo. Precisa de um arquivo
de teste num domínio do dono ou num bucket só do lab.
