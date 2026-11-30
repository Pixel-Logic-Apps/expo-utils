# Plano: anúncios com regras, no espírito dos apps grandes

Data: 27/10/2026. **Status: proposta, sem ok para codar.** Nada aqui existe no código ainda.

De onde veio: o vídeo "I reverse engineered candy crush" (@ayoships, 25/10/2026) e a engenharia reversa estática de
26 análises em 25 apps grandes (jogos e utilitários). O parecer completo, com a evidência de cada app, está em
`~/appdata/teardown-anuncios-2026-10-27/PARECER-ANUNCIOS.pdf`; os dados brutos (JSON por app, síntese e auditoria do
REA) ficam na mesma pasta.

## Em português simples

- **Oportunidade:** cada vez que o app *poderia* mostrar um anúncio (fim de consulta, troca de tela, volta ao app).
- **Portão:** a parte da lib que decide se a oportunidade vira anúncio, com números do Remote Config. Cada "não" tem
  um **motivo** (cooldown, carência, teto…).
- **Cooldown:** tempo mínimo entre dois anúncios. **Teto:** máximo por hora, sessão ou dia.
- **Carência:** período sem anúncio para quem acabou de instalar (ou voltou depois de sumir), contado em **uso** do
  app, não em relógio.
- **eCPM:** quanto mil impressões pagam. O evento `PAID` do AdMob já entrega o valor de cada impressão para a lib
  (`utils/ad-revenue.ts`); eCPM = valor × 1000.
- **Piso:** eCPM mínimo de um ad unit, configurado no console do AdMob. **Fill:** o anúncio veio.
- **Holdout:** grupo pequeno que não vê um formato, para medir quanto ele custa em retenção e assinatura.

## 1. O que os grandes fazem e o expo-utils não

Padrões que se repetem (número de apps entre os 25 analisados; detalhes e evidência no parecer):

| Padrão | Apps | expo-utils hoje |
| --- | --- | --- |
| Portão central do intersticial: cooldown, tetos, "1 a cada N", só mostra o que já carregou, motivo de cada recusa | 20 | não tem: o app decide quando chamar `showInterstitial` |
| Carência de usuário novo contada em uso, com isenção para quem rende mais | 18 | não tem |
| Rewarded no momento de necessidade, com a oferta dimensionada pelo progresso (a "pass proximity" copiável) | 15 | parcial: `showRewarded` existe, sem desbloqueio nem faixas |
| Oferta de assinatura ou de remover anúncios amarrada à contagem de intersticiais | 14 | não tem: anúncio e paywall não conversam |
| App open com regras: tempo mínimo fora, a cada N voltas, cooldown cruzado, teto diário | 14 | parcial: mostra em toda volta, com trava de 10 s depois de fechar |
| Rewarded que nunca falha: pré-carga, botão só com anúncio pronto e reserva | 13 | não tem: o rewarded carrega no toque, sem "está pronto?" |
| Vários ad units por formato com pisos diferentes (alto + garantido) | 13 | não tem |
| Cada oportunidade vira evento, com o motivo de não ter mostrado | 13 | parcial: só `AdLOADED/OPENED/AdCLOSED/AdERROR` |
| Quem acabou de ver rewarded fica sem intersticial | 10 | não tem |
| Valor do próprio usuário (eCPM das impressões) decide piso, ritmo e preço da oferta | 10 | parcial: o `ad_revenue` e os marcos do Taichi existem, sem histórico por usuário |

Números de referência dos apps (padrões do APK; o servidor de cada um pode mudar):

- **Subway Surfers:** 50 intersticiais/dia, 6/hora, 120 s entre eles, só se já carregado; 60 min de carência; quem
  viu rewarded na partida não vê o intersticial do fim.
- **Sudoku.com:** portão em ordem fixa (carência → cooldown → placement → ações), 60 s, 1º intersticial só depois de
  2 fases, cada recusa logada com o motivo.
- **Helix Jump:** 30 s OU 3 partidas desde o último (o que vier primeiro), 1º só após 30 s de app, 5 s de bloqueio
  depois do rewarded.
- **Pou:** 1 a cada 3 minijogos + 180 s; **Solitaire:** 20 s; **Cifra Club:** 150 s; **Muslim Pro:** 7 min.
- **Truecaller:** 24 h sem anúncio depois do onboarding; intersticial só nas saídas do app (abrir WhatsApp, ligar).
- **MX Player (app open):** no mínimo 10 s no fundo, a cada 3 voltas, 120 s de uso antes, 300 s entre um e outro.
- **Muslim Pro:** paywall a cada 20 intersticiais vistos; diálogo de remover anúncios perto do 3º, 8º e 13º.

## 2. Regras do desenho

- **Padrão = comportamento de hoje.** Chave ausente no Remote Config não muda nada. Cada regra liga por app e por
  braço de A/B, sem build.
- Tudo no bloco `utils` do Remote Config, com as tags `@section`/`@label`/`@default` que o pldev lê (o
  `tests/settings.test.ts` quebra sem elas).
- Decisão em **módulo-folha** testável no bun (sem importar o SDK), como `ad-preload.ts` e `retention-view.ts`.
- **Nada de `setTimeout` na decisão:** tempo pela hora (`Date.now`) no momento de decidir, porque o Android pausa os
  timers do JS com diálogo do sistema na frente.
- Estado persistido no AsyncStorage, **carregado em memória no `prepare()`**, antes do 1º anúncio.
- O contrato de `showInterstitial`/`showRewarded` não muda: nunca pendura nem lança.
- Mudou evento ou parâmetro → `docs/ANALYTICS-EVENTS.md`; chave de Remote Config ou API pública → playbook
  (`docs/UPGRADE-EXPO57-EXPO-UTILS.md`), `index.ts` e `index.d.ts`, na mesma tarefa.
- Só dar como ok com o evento visto no DebugView (regra "medir no destino" do AGENTS.md).

## 3. As peças, em ordem de impacto ÷ esforço

### Fase 0: ligar o que já existe (sem código)

Nenhum dos grandes faz o usuário esperar o anúncio: o Subway só mostra intersticial já carregado, o Duolingo espera no
máximo 2,9 s, o WEBTOON 2 s e o Truecaller 3 s. A lib já tem isso, desligado por padrão:

- `interstitial_preload_enabled: true` e `appopen_preload_enabled: true`;
- `ad_load_max_wait_seconds: 3` (hoje 0 = espera sem limite).

Ligar num app com A/B do Firebase (metade com, metade sem) e comparar a receita de anúncio por usuário e a retenção D7.

### Fase 1: medição (base de tudo)

1. **Evento `ad_check`** em cada oportunidade: `{format, placement, show: 1|0, reason}`, amostrado por
   `ad_check_sample_rate` (padrão 0,1, porque a exportação diária do GA4 para o BigQuery pausa acima de 1 milhão de
   eventos/dia). Mostra quanto cada regra custa.
2. **Rede no `ad_revenue`:** parâmetro `ad_source` = `responseInfo.loadedAdapterResponse.adSourceName` do `PAID`. Só
   existe na react-native-google-mobile-ads 17+ (o lab está na 17.0.0, o expo-urna-v2 ainda na 16.5.0): na 16.x o
   parâmetro sai vazio.
3. **Valor do usuário** em `ad-revenue.ts`: os 20 últimos eCPMs por formato (`@expo_utils_ecpm_hist_v1`, só USD, como o
   Taichi) e o LTV de anúncio da vida inteira (`@expo_utils_ad_ltv_v1`; o estado do Taichi para em 7 dias).
   API: `getUserAdValue(format?) → {avg, max, last, n, ltvUsd}`.
   Remote Config `ad_value_tiers?: {source, first_n, mid, high}` (ausente = desligado): ao completar `first_n`
   impressões, grava uma vez a user property `ad_value` = `low|mid|high`. Com ela, as condições do próprio Firebase
   Remote Config já servem ritmo e oferta diferentes por segmento.
4. **Holdout e braço:** `ads_holdout?: Array<'interstitial'|'appopen'|'banner'|'rewarded'>` (padrão `[]`, ligado por
   condição do A/B para uma fração pequena) e `ab_arm?: string` → user property e parâmetro no `ad_revenue` e no
   `ad_check`.

Antes de criar qualquer limiar de eCPM: conferir no DebugView em que moeda o `PAID` chega nas contas AdMob (o Taichi
só soma USD).

### Fase 2: portão do intersticial (`utils/ad-gate.ts`)

`evaluateInterstitial(state, rules, ctx) → {show: boolean; reason}`, com `reason` = `ok | grace_time | grace_actions |
cooldown | after_rewarded | after_appopen | hour_cap | session_cap | day_cap | every_n | chance | not_ready`.

Remote Config `interstitial_rules?` (ausente = hoje):

```ts
interstitial_rules?: {
    min_interval_s?: number;          // cooldown desde o último intersticial (Sudoku 60, Subway 120)
    max_per_hour?: number;            // Subway 6
    max_per_session?: number;
    max_per_day?: number;             // Subway 50
    every_n_calls?: number;           // substitui o repeat_ads_count que hoje o app conta
    time_or_calls?: {seconds: number; calls: number}; // Helix: 30 s OU 3 chamadas
    grace_fg_seconds?: number;        // carência em tempo de uso (Woodoku 120)
    grace_actions?: number;           // carência em ações concluídas
    grace_exempt_ad_usd?: number;     // quem já rendeu isso sai da carência (Block Blast)
    after_rewarded_s?: number;        // isenção depois do rewarded
    after_appopen_s?: number;         // cooldown cruzado com o app open
    chance_first_of_day?: number;     // Subway 1,0
    chance_after?: number;            // Subway 0,75
    only_if_ready?: boolean;          // só mostra o que já carregou (exige a pré-carga)
    tags?: Record<string, Partial<...>>; // regra por placement
};
```

Onde entra: `LoadAdsManager.resolveAdRequest('interstitial')`, depois de premium e ads desligados; recusa resolve
`true` (o fluxo do app segue). O `showRewarded` grava `lastRewardedAt` no `EARNED_REWARD`; o `appopen-ads` grava
`lastAppOpenAt`. O tempo de uso (`fgMs`) soma nas transições do `app-lifecycle`, sem timer.

API pública nova:

- `Utils.trackAction(name?)`: conta ações concluídas (ex.: consulta feita) para carência e "tempo OU chamadas".
- `LoadAdsManager.canShowInterstitial(tag?) → {show, reason}`: para o app saber antes (ex.: pôr o selo "Anúncio" num
  botão, como o Woodoku).

Com o portão na lib, o app passa a chamar `showInterstitial` em **toda pausa natural** e o ritmo vira número.

Ponto de partida do 1º A/B (tirado dos apps): `min_interval_s` 60 a 120, `grace_fg_seconds` 120, `after_rewarded_s`
120, `max_per_hour` 6.

### Fase 3: oferta depois do N-ésimo intersticial (`utils/post-ad-offer.ts`)

O intersticial vende a saída dele. `decidePostAdOffer(state, cfg, now) → {show, reason}`; estado em
`@expo_utils_post_ad_offer_v1 = {closes, day, offersToday, offersTotal, lastOfferAt}`.

```ts
post_interstitial_offer?: {
    enabled: boolean;        // padrão false
    at: number[];            // fechamentos que disparam: padrão [3, 8, 13] (Muslim Pro)
    every: number;           // depois da lista, a cada N: padrão 20
    max_per_day: number;     // padrão 1
    max_total: number;       // padrão -1 (sem teto)
    min_install_days: number;// padrão 0
};
```

Onde entra: o `CLOSED` de `presentInterstitial` soma o fechamento; quando a promise do `showInterstitial` resolve e a
decisão dá ok (e não é premium), a lib chama o handler do app:
`Utils.setAdOfferHandler(({source, closes}) => router.push('/paywall?source=post_interstitial'))`. Sem handler, nada
acontece. Não abre por cima do modal de retenção, do review nem do alerta nativo. Evento `post_ad_offer` e `source` no
paywall, para o RevenueCat separar a conversão.

### Fase 4: rewarded pronto e com reserva

- `ad-preload.ts`: `PreloadAdKind` ganha `rewarded` (o `RewardedAd` emite `RewardedAdEventType.LOADED`, não
  `AdEventType.LOADED`: o preloader passa a receber o tipo do evento). Chaves `rewarded_preload_enabled` (padrão
  false) e `rewarded_preload_max_age_minutes` (padrão 60). Na 17.x dá para avaliar o `AdPool` do SDK.
- `LoadAdsManager.isRewardedReady()` e o hook `useRewardedReady(tag?)`: o app só mostra o botão "assistir" quando há
  anúncio para mostrar.
- `showRewardedResult(unitId?, tag?) → {rewarded, via, reason?}`; o `showRewarded` atual vira um wrapper.
- Reserva no Remote Config: `rewarded_fallback?: {order: Array<'rewarded_interstitial'|'house'|'grant'>;
  wait_seconds; grant_daily_limit}` (padrão vazio = hoje). `rewarded_interstitial` usa um ad unit novo
  (`AdUnits.rewardedInterstitial`); `house` abre o cross-promo em tela cheia com contagem; `grant` entrega sem anúncio
  até o limite do dia (Vita Mahjong).
- Política AdMob, em uma linha: recompensa só por rewarded ou rewarded interstitial (com tela de introdução); trocar
  por intersticial comum, como o Helix faz no MAX, não pode prometer prêmio.

### Fase 5: desbloquear com rewarded, com faixas de progresso (`utils/rewarded-unlock.ts`)

É a "pass proximity" de app utilitário: a oferta aparece no ponto de bloqueio, ao lado do botão de assinar, e muda
conforme o quanto a pessoa já avançou.

```ts
unlockWithRewarded(feature: string, opts?: {tag?: string; progressPct?: number})
    : Promise<{unlocked: boolean; via: 'premium' | 'ad' | 'credit' | 'fallback' | 'declined'; remainingToday: number}>;
isUnlocked(feature: string): Promise<boolean>;
consumeUse(feature: string): Promise<void>;
```

- Remote Config `rewarded_unlocks?: Record<string, {ads?, minutes?, uses?, daily_cap?, order?: 'ad_first' |
  'paywall_first' | 'both'}>` (padrão por recurso `{ads: 1, uses: 1, daily_cap: -1, order: 'both'}`).
- `rewarded_offer_bands?` (padrão `[{min_pct: 30, variant: 'dont_give_up'}, {min_pct: 70, variant: 'so_close'}]`, os
  cortes do Sudoku): abaixo da 1ª faixa, nada; cada faixa vira um placement próprio, então a conversão sai por faixa.
- UI `<RewardedGate feature progressPct onUnlocked />` com os `GlassButton` "Assinar" (paywall, `source` = recurso) e
  "Ver anúncio" (só com `isRewardedReady`). Com `paywall_first`, o anúncio só aparece depois de fechar o paywall
  (Duolingo).
- Eventos `rewarded_offer {feature, variant}` e `rewarded_unlock {feature, via}`. Textos novos nas 12 línguas do i18n.
- Exemplos nos apps do portfólio: consulta completa, exportar PDF, relatório detalhado, +N consultas no dia, desenho
  bloqueado no app de colorir. O app passa o progresso (campos preenchidos, consultas feitas, % do resultado já
  mostrado).
- Modelo direto: CamScanner e Cifra Club põem "Assinar" e "Ver anúncio" no mesmo diálogo; o Cifra Club testa por A/B
  só Pro × só anúncio × os dois.

### Fase 6: app open com regras

Em `appopen-ads.tsx`, gravar a hora de ir para o fundo e avaliar antes do premium:

```ts
app_open_rules?: {
    min_background_s?: number;        // MX Player 10
    every_n_returns?: number;         // MX Player 3
    min_session_s?: number;           // MX Player 120
    cooldown_s?: number;              // MX Player 300
    max_per_day?: number;
    cold_start_min_sessions?: number; // Ludo King: cold start só depois de 70 partidas
    after_fullscreen_s?: number;      // não aparece logo depois de outro anúncio
};
```

`Utils.planExternalLeave()`, chamado antes de compartilhar, de `Linking.openURL` e da compra: a volta seguinte pula o
app open (Woodoku e Ludo King fazem isso). Com `appopen_preload_enabled`, a pré-carga começa no próprio evento de ir
para o fundo. Cada pulo sai no `ad_check` com o motivo.

### Depois, só com A/B

| Peça | Base nos apps | Esforço | Risco |
| --- | --- | --- | --- |
| Anúncio da casa (cross-promo) ou paywall no lugar do intersticial que falhou | Sudoku, Cifra Club, Subway | S | pressão maior sobre o usuário: teto de vida e intervalo |
| Tempo sem anúncio como recompensa ("assista 1 e fique 30 min sem intersticial") | Ludo King, Block Blast | S | canibaliza o "remover anúncios" se barato demais |
| MREC na tela de resultado, carregado durante a tarefa | Speedtest, Pou, Vita | M | clique acidental perto de botão |
| Detectar anúncio que derruba o app e clique de rebote, com pausa do formato | Vita, Ludo King, Truecaller | S | falso positivo: usar como sinal agregado |
| Eventos de valor precoce para campanhas (1º rewarded, 10º intersticial, ARPU D3/D7) | Helix, Woodoku, Sudoku | S | cota de eventos e conversão duplicada com o Taichi |
| Escada de pisos: ad unit de piso alto ao lado do sem piso, escolhido pelo valor do usuário | Ludo King, Coin Master, CamScanner | L | dobra pedidos; o bidding do AdMob pode já capturar o ganho |

## 4. O que não trazer dos jogos

- Mexer na dificuldade com o mesmo número que dimensiona a oferta (Candy Crush, Woodoku, Block Blast): utilitário não
  tem dificuldade, e mexer no resultado de uma consulta seria entregar dado errado.
- Moeda virtual e economia de jogo: o equivalente em utilitário é crédito de uso ou tempo liberado (fases 5 e
  "tempo sem anúncio").
- Mediação própria, leilão no servidor, piso por requisição (MAX `jC7Fp`, Nefta) e ML no aparelho: exigem time de
  ad-tech e volume. Com AdMob, o bidding do Google cumpre esse papel; regras simples + A/B do Firebase entregam o grosso.
- Dois intersticiais seguidos: a política do AdMob proíbe.

## 5. Como medir

- Cada fase entra desligada; liga em 1 app por A/B do Firebase.
- Métricas: receita de anúncio por usuário (GA4 `ad_revenue`, D1/D7), retenção D7/D30, conversão por `source` no
  RevenueCat e o custo de cada regra no `ad_check`.
- Resultado só vale visto no destino: evento no DebugView, conversão no dashboard do RevenueCat, receita no relatório
  do AdMob por ad unit.

## 6. Arquivos

| Arquivo | Mudança |
| --- | --- |
| `utils/ad-gate.ts` (novo) | portão do intersticial, módulo-folha + testes no bun |
| `utils/post-ad-offer.ts` (novo) | oferta depois do N-ésimo intersticial |
| `utils/rewarded-unlock.ts` (novo) + componente `RewardedGate` | desbloqueio por rewarded e faixas de progresso |
| `utils/LoadAdsManager.ts` | portão, `canShowInterstitial`, `isRewardedReady`, `showRewardedResult`, reserva, contagem de fechamentos |
| `utils/appopen-ads.tsx` | `app_open_rules`, `planExternalLeave` |
| `utils/ad-preload.ts` | tipo `rewarded` e evento de carga por tipo |
| `utils/ad-revenue.ts` | `ad_source`, histórico de eCPM, LTV de anúncio, `getUserAdValue`, `ad_value` |
| `utils/types.ts` | chaves novas do Remote Config (com as tags do pldev) e `AdUnits.rewardedInterstitial` |
| `utils/i18n.ts` | textos do `RewardedGate` nas 12 línguas |
| `index.ts` / `index.d.ts` | API pública nova |
| `docs/ANALYTICS-EVENTS.md` | `ad_check`, `post_ad_offer`, `rewarded_offer`, `rewarded_unlock`, `ad_source`, `ad_value`, `ab_arm` |
| `docs/UPGRADE-EXPO57-EXPO-UTILS.md` | chaves novas e o uso recomendado |
| `tests/` | `ad-gate`, `post-ad-offer`, `rewarded-unlock`, regras do app open |

## 7. Perguntas que só o A/B responde

- Que intervalo e que tetos maximizam receita × D7 em app utilitário brasileiro (os apps vão de 20 s a 7 min).
- Se regrar o app open reduz ou aumenta a receita total.
- Se a oferta depois do N-ésimo intersticial converte mais do que irrita, e qual N (Muslim Pro 20, Block Blast 10,
  Helix 5).
- Se poupar do intersticial quem viu rewarded aumenta a receita (mais rewarded, de eCPM maior) ou só troca uma
  impressão pela outra.
- Se a escada de pisos no AdMob sobe o eCPM sem derrubar o fill.

## 8. O que foi verificado e o que não foi

- Verificado: os 25 APKs têm assinatura válida dos desenvolvedores originais; cada achado veio com comando e trecho
  que reproduzem; 104 achados principais passaram por verificador cético (45 confirmados, 59 parcialmente: na
  maioria, o código existe mas vem desligado no APK ou o número vem do servidor).
- Não verificado: os valores ao vivo (análise só estática, sem rodar os apps); o JS de decisão e as tabelas que o
  Candy Crush baixa depois de instalado; o efeito de qualquer regra em receita (só o A/B dirá).
- O código do expo-utils citado aqui foi lido em 27/10/2026 (`LoadAdsManager.ts`, `ad-preload.ts`,
  `appopen-ads.tsx`, `ad-revenue.ts`, `AdPlacementTracker.ts`).
