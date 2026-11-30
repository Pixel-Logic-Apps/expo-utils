# Plano: assinatura como os grandes (onboarding, paywall, trial, ofertas)

Data: 27/10/2026. **Status: proposta, sem ok para codar.** As mudanças abaixo não foram implementadas; o que já existe está indicado em cada peça.

De onde veio: engenharia reversa estática da assinatura em 14 apps (Cal AI, Flo, YAZIO, MyFitnessPal, Lose It!, BetterMe,
Calm, Headspace, Hallow, Remini, PictureThis, Photoroom, Gauth, Tinder), pesquisa de mercado e preços de loja registrados
nos artefatos da pesquisa. O parecer completo, com a evidência de cada app, está em
`~/appdata/teardown-assinatura-2026-10-27/PARECER-ASSINATURA.pdf`; os dados brutos na mesma pasta. Complementa o
[`PLANO-ANUNCIOS-INTELIGENTES.md`](PLANO-ANUNCIOS-INTELIGENTES.md) e os planos de retenção. As contagens por app e os
achados que não aparecem na validação abaixo são **evidência herdada/revisada**, não uma nova reprodução dos 14 APKs.

## Validação com REA nesta rodada

Foram reinspecionados três APKs Android já disponíveis, sem instalar ou executar os apps, com o
[REA 6.8.0](https://github.com/morluto/rea) e o JADX headless 0.7.1. Cada resultado veio de `inspect-android-class` ou
`inspect-android-method`; a análise é estática e não demonstra o que um usuário vê.

- **Cal AI** (SHA-256 `f27b01ee…f599f0f8`): `ProductIdConstants` contém SKUs mensais, anuais, com trial, promocionais e
  família. `MainVM.handleAddFoodClick` registra `LogFoodNew` no Superwall para quem não tem acesso família; o servidor
  decide se abre paywall. `HomePageKt` registra `TrialCancelAppOpen` quando o trial está cancelado e ainda restam dias.
  `OnboardingReengagementScheduler.scheduleDiscount` agenda 2.000 ms, mas seu chamador está condicionado a `ON_STOP`:
  é reengajamento após ir para segundo plano, não prova de modal de desconto ao fechar o paywall.
- **Photoroom** (SHA-256 `ddecc307…93c7`): `kxq.a` escolhe `experiment_retention_offer_b` ou
  `experiment_retention_offer_c` nas variantes correspondentes e `default_pro` nos demais casos. Há fallback para a
  offering `current`; os avisos de decompilação impedem reconstruir com segurança a corrotina inteira.
- **PictureThis** (SHA-256 `8c4b2085…1fefc`): `CheckPointManager.isEligibleForDailyConversionPage` impede a abertura
  para VIP e após duas exibições no dia, pelos contadores locais `lastShownBillingPageTs` e `billingPageShowCount`.
  `TrialReminderUtil` expõe métodos de lembrete de trial. Limites locais podem ser reinicializados e não equivalem a
  um teto por pessoa no servidor.

Também foram abertos os **bundles dos apps já instalados**, sem executar os apps e sem baixar ou descriptografar IPAs. O Cal AI analisado é `com.viraldevelopment.CalAI` 26.43.0 (2871), executável ARM64 com SHA-256 `9f820de852e7bafadbff04bae43ed6947c76409c25bbf5516aa917e0b7d6e69d`. O bundle `/Applications/Flow Cycle.app` **não é o Flo**: é `com.mma.trackperiod` 1.0.1, identificado aqui sempre como **Flow Cycle**. A análise nativa usa a fatia ARM64 de SHA-256 `e7e9b6f97b3d255011f7742c3d8cb76b5c0e6d988b5db4f2e7690748b59ddee5`, extraída sem alterar o app instalado. Portanto, esta etapa não substitui uma amostra do Flo verdadeiro.

### Complemento nativo iOS — 29/10/2026

O REA 6.8.0 com Ghidra 12.1.4 abriu os executáveis ARM64 desses dois bundles. Os endereços abaixo identificam as funções no binário e `ev_*` é o identificador da evidência exportada pelo REA. O pseudocódigo é uma reconstrução estática, não o código-fonte original nem uma observação do fluxo em execução.

**Flow Cycle — compra, acesso e apresentação do trial**

- `0x10002c3c8` chama `StoreKit.Product.purchase` sem opções (`ev_acdebb90525e623f64671bf6ce2a1429e207523dbbf890f590de3ba4e006a134`). `0x10002c554` separa sucesso, cancelamento e pendência; no sucesso verificado chama `Transaction.finish`, enquanto cancelamento e pendência alimentam `subscribe_attempt` com `result=cancel` e `result=pending` (`ev_cf7881137f8ef0fa5383fa94659d754b819cd79a136b5b8f2eb6b1505edaf209`). Depois do `finish`, `0x10002cacc` publica a notificação associada a `Purchased`, chama `SKStoreReviewController.requestReview` e registra `subscribe_attempt` com `result=success` (`ev_f23658492091075353303180b1611f16ad376b66236ec261c4b267826ea0a72f`). O pedido de avaliação, portanto, está no caminho pós-compra desse fluxo; isso não mede sua frequência real nem seu efeito.
- A releitura de acesso em `0x10002cf5c` chama `Transaction.currentEntitlements` no caminho normal (`ev_7ca94a3d02e7697aefab697590ece1f11f40c367cdf59d94a230c33e5a0bda76`). `0x10002d1fc` percorre os entitlements, distingue transação verificada, consulta `revocationDate` e `productID` e insere/remove IDs no conjunto publicado (`ev_2473cd3a4f0cbe2464ff316aac94130c4464fc1fe6658ff6d329af3b4b4bbbe3`). Há gravações em `AppStorage`/`Published`, mas os key paths não foram resolvidos: não é possível chamá-las de override Premium.
- `0x1000ca750` lê `Product.subscription.introductoryOffer` e, quando ela existe, monta a explicação com preço e período, troca o botão para `Start for Free` e acrescenta `Cancel Anytime`; sem oferta, usa `CONTINUE` (`ev_b9a52ccab44abb18db5c8901aab2885c22c5ae604a6bdc03974fe4f1fe5160e9`). O período exibido é escolhido procurando `weekly`, `monthly` e `yearly` no `displayName` minúsculo. **Não há verificação individual de elegibilidade nesse trecho**; ele não basta para afirmar que toda pessoa verá nem poderá resgatar a oferta.

**Cal AI — reconciliação de acesso e ciclo de vida da transação**

- `0x10008a7e0` consulta `SWKCustomerInfo.subscriptions`, compara `expirationDate` com a data atual e, ao encontrar assinatura não expirada, lê os entitlements e atualiza estado publicado (`ev_ac8a8566ac828ce617b7fd5fb1524b4bd43afa291edaf6461f3bc0cf5bcaf784`). `0x10008b448` filtra o conjunto pelo entitlement `pro` e responde se restou algum item (`ev_85eeedb9407c934cd0781a3334269004a79e53d63ed22385e32ca1f3def77384`). Isso comprova reconciliação de acesso, não o momento de abertura do paywall.
- `0x1000868b4` percorre `Transaction.currentEntitlements`, exige transação verificada, compara `productType` com `autoRenewable` e consulta `revocationDate` antes de aceitar evidência de assinatura (`ev_db69298621bc92b790c070188af6a97fa6e993c5f0df5d485c6e405ebd0dfd5a`). O acesso, portanto, não depende apenas do retorno imediato do botão de compra.
- `0x1002a3cb4` chama `Product.purchase`; num ramo condicionado a Firebase App/usuário e identificadores válidos, acrescenta `PurchaseOption.appAccountToken` (`ev_d5689cd36b510016264865bc31ce92d4f575538173fcfda18a049e5d116bbfab`). Não se pode afirmar que toda compra passe por esse ramo.
- `0x10008c6a4` abre o iterador de `Transaction.updates` (`ev_25f80749daca1a4aaea75185c3759a1d3ca4d17aa850a24b38268c65fd354b20`). Em `0x10008c7e4`, um ramo constrói `StoreKitError`; o outro entra no processamento da transação (`ev_a26bd81df07a89b28b3b550d7c20c5d2b252875db435af5bde161b1790d79963`). Esse processamento consulta `productID`, `revocationDate`, `appAccountToken` e `subscriptionStatus`, com tratamento próprio para `streak_restore_1` (`0x10008db50`, `ev_dad18292cc154203b88d4f8dac4475433dce844469ba17f05da937b1f5eba719`). Se o processamento devolve o Bool esperado, `0x10008cc2c` chama `Transaction.finish` (`ev_346066e6f847708adc2d101cd848fd8817486b2c3e132d3c3b02c0dc025edae9`); depois, `0x10008cd68` volta a pedir o próximo item do iterador (`ev_968550a2228f5fc69531a8ef05328266f5414312b94db97ffd3a8ef1889e3dcf`). Não foi encontrada nessa continuação uma chamada separada de atualização de status que possa ser atribuída a ela com segurança.

Esses achados reforçam as peças já propostas de apresentação/elegibilidade do trial, reconciliação do estado Premium e tratamento de transações fora da compra imediata. Não comprovam preço, desconto, cadência, placement ou aumento de receita. No binário iOS do Cal AI, `TrialCancelAppOpen` e `LogFoodNewLockedTap` não tiveram referências de código resolvidas: os achados de placements continuam valendo para o APK Android, sem reprodução no iOS. Também não se inferiu uma regra de “trial cancelado há sete dias” apenas dos nomes de campos do `SubscriptionManager`.

**Limites da leitura nativa:** os binários têm símbolos stripped; key paths, despachos e saltos indiretos de Swift nem sempre foram resolvidos pelo Ghidra. O Cal AI tem uma região de 4.096 bytes marcada como criptografada (`LC_ENCRYPTION_INFO_64`), que não foi descriptografada nem contornada; isso não torna ilegível o restante do executável analisado. Não houve execução dos apps, compra, criação de conta, interceptação de tráfego ou consulta a dashboards. A ausência de uma referência resolvida não prova ausência da funcionalidade.

**Fontes públicas consultadas em 27/10/2026:** o [RevenueCat — State of Subscription Apps 2026](https://www.revenuecat.com/blog/growth/subscription-app-trends-benchmarks-2026)
resume 115 mil apps e US$ 16 bi de receita analisados; os benchmarks citados abaixo são medianas/agregados dele, não metas
garantidas. A [documentação de Experiments](https://www.revenuecat.com/docs/tools/experiments-v1/experiments-overview-v1)
exige exibir a offering `current` para experimentos desse tipo. O [caso Cal AI publicado pelo Superwall](https://superwall.com/case-studies/cal-ai)
relata 123 experimentos no iOS, 160 designs, 424 variantes, 46 gatilhos, 61 experimentos no onboarding, receita mensal
mais de 3x em dez meses e trial→pago acima de 30%: são **alegações do fornecedor**, não validação independente nem efeito
isolado do paywall. A [reportagem do MacRumors sobre a remoção temporária do Cal AI](https://www.macrumors.com/2026/04/21/apple-cal-ai-app-store-removal/)
em 21/04/2026 é a fonte dos alertas sobre IAP, preço destacado, trial e oferta após recusa. Demais estudos de fornecedores
e resultados de A/B citados como “relato” não foram revalidados nesta rodada.

**Decisão de arquitetura:** manter o RevenueCat. A recomendação é completar a seleção de ofertas, o ciclo de vida e a
medição da integração existente, não criar cobrança própria nem sobrepor outro motor de paywall.

## O ponto que destrava os outros

O `PaywallUtils.getOfferingPackages` junta a offering `current` com **todas** as outras (`utils/PaywallUtils.ts:402-468`,
lido em 27/10/2026). Isso inclui os produtos da `current`, mas não garante que a offering escolhida pelo RevenueCat defina
o que aparece: filtros e ordenação locais, a precedência do primeiro produto com o mesmo id e o fallback para
`getProducts` podem neutralizar a troca. Nem todo experimento fica bloqueado — isso depende da configuração — mas hoje
não há um modo explícito e previsível de exibir `current`, um placement ou uma offering por id. Testes recorrentes na
amostra trocam produto ou offering por variante. Corrigir isso é a peça 1 abaixo.

## Padrões e o que o expo-utils tem

| Padrão | Apps | Relevância | expo-utils |
| --- | --- | --- | --- |
| Paywall na 1ª sessão (fim do onboarding) e na ação principal | 12 | 5/5 | parcial |
| Onboarding longo que monta um plano pessoal antes do preço | 10 | 5/5 | falta |
| Paywall decidido no servidor por placement | 13 | 5/5 | parcial |
| Teste de preço e de trial trocando o produto ou a offering | 10 | 5/5 | falta |
| Oferta para quem desiste (fecha o paywall, cancela a folha da loja, larga o onboarding), com teto | 11 | 5/5 | parcial |
| Oferta para quem desligou a renovação e ainda tem acesso | 8 | 5/5 | parcial |
| Cadência do paywall automático (quando e quantas vezes) | 9 | 5/5 | falta |
| Cancelar dentro do app passa por motivo e oferta antes da loja | 8 | 4/5 | parcial |
| Trial como escolha: toggle, duração por plano e só para quem tem direito | 12 | 4/5 | parcial |
| Ancoragem e mix de planos (anual muito abaixo do mensal; semanal em utilitário) | 9 | 4/5 | parcial |
| Limite grátis com upsell (cota, créditos, recurso tirado do grátis) | 9 | 4/5 | falta |
| Anúncio para quem não paga, e 'sem anúncios' vendido no espaço do anúncio | 6 | 4/5 | parcial |
| Falha de cobrança tratada dentro do app | 6 | 4/5 | parcial |
| Reconquista de quem venceu: oferta especial, 2º trial, 'bem-vindo de volta' | 10 | 4/5 | parcial |
| Trial e pagamento medidos à parte, com valor previsto para as redes | 7 | 4/5 | parcial |
| Preço e paywall por país | 9 | 4/5 | parcial |
| Desconto com prazo real e contagem regressiva, em escada por ciclo de vida | 9 | 3/5 | falta |
| Lembrete do fim do trial usado como argumento de venda | 11 | 3/5 | falta |
| Push e e-mail que abrem a oferta certa (deep link de oferta) | 7 | 3/5 | parcial |
| Estado da assinatura como segmento para oferta, banner e push | 7 | 3/5 | existe |
| Fechar o paywall custa: X atrasado, sem X para alguns, confirmação ao sair | 6 | 3/5 | parcial |
| Expansão de quem já paga: anual, vitalício, nível acima, família | 9 | 3/5 | falta |
| Depois da compra: ativar o trial e vender um extra uma vez | 4 | 3/5 | falta |
| Checkout na web e resgate no app | 10 | 2/5 | falta |
| Indicação que paga em trial ou em dinheiro | 7 | 2/5 | falta |

## As peças, por impacto ÷ esforço

Desenho preliminar da síntese, conferido contra o código só nos pontos citados acima. Antes de implementar cada peça, ler o
código atual. Regras de sempre: padrão igual ao comportamento de hoje, chaves no Remote Config com as tags do pldev,
nada de `setTimeout` na decisão, eventos em `docs/ANALYTICS-EVENTS.md`, API pública em `index.ts`/`index.d.ts`,
playbook atualizado na mesma tarefa, e só dar como ok com o dado visto no destino (RevenueCat e DebugView).

### 1. Paywall respeita a offering do RevenueCat (current, placement ou id) (esforço S)

- **Base nos apps:** Photoroom (troca default_pro por experiment_retention_offer_b/c conforme a variante), MyFitnessPal (troca o SKU para testar a duração do trial), Lose It (offerings por placement do RevenueCat), Cal AI e PictureThis (o servidor escolhe o produto por placement), Calm (paywall por location).
- **Desenho:** Em utils/PaywallUtils.ts, criar o tipo PaywallOfferingMode = 'merge' | 'current' | 'placement' | 'id'. As PaywallOptions ganham offeringMode? e offeringId?. A config do paywall (screens.paywall ou screens[configKey]) ganha offering_mode (padrão 'merge', o comportamento de hoje, que junta todas as offerings) e offering_id (padrão ausente). No load(): 'current' usa offerings.current, que é por onde os Experiments do RC trocam o produto de cada cliente; 'placement' usa await Purchases.getCurrentOfferingForPlacement(options.placement), com reserva em offerings.all[offering_id] e depois na current; 'id' usa offerings.all[offering_id], com reserva na current. O products_to_show continua filtrando e ordenando, mas só dentro da offering escolhida; se a lista zerar, usa a offering inteira e avisa por expoUtilsWarn. O PaywallLoadResult ganha offeringId, offeringMode e offeringMetadata (o offering.metadata do RC, para texto e layout por variante). O getPaywallParams põe offering_id e offering_mode em todos os paywall_* (registrar offering_id no ANALYTICS-EVENTS.md). Testar no bun com o mock de loja de tests/helpers; atualizar index.d.ts, README e o playbook.
- **Impacto esperado:** Permite que Experiments, Targeting e Placements do RevenueCat determinem de forma previsível produto, preço, trial e mix de planos, sem build. É o padrão de teste de preço recorrente na amostra, e a mudança vale para todo o portfólio de uma vez. O deep link de oferta, a cadência e a oferta com prazo usam este seletor.
- **Riscos:** Experiments do RC só existem nos planos Pro e Enterprise (pesquisa). Placement sem configuração devolve null e cai na reserva. App que hoje mostra produto de offering que não é a current continua no padrão 'merge'. Conferir no dashboard do RC que o cliente entrou no experimento (medir no destino).

### 2. Oferta de saída 1x para quem fecha o paywall ou cancela a folha da loja (esforço S)

- **Base nos apps:** PictureThis (variantes podem trocar o trial após abandono; a evidência herdada registra oferta de fechamento limitada a 1x por instalação e até 4 tentativas de compra por contador local, enquanto o fluxo padrão reabre o SKU de 7 dias), Gauth (popup 1x por instalação ao desistir da compra), Calm (desconto logo depois de fechar o paywall do onboarding), Lose It (25% ao recusar o trial), Photoroom (só mostra se a oferta existe na loja e é mais barata). No Cal AI, o REA confirmou placements de abandono/campanha e desconto após `ON_STOP`, não um modal ao fechar o paywall.
- **Desenho:** Reaproveita o que já existe: o segmento free do modal de retenção, que compra de verdade, e o campo tipado retention.segments.free.after_paywall_dismissals. No PaywallUtils, recordPaywallDismissal(options, kind: 'close' | 'purchase_cancel') grava @expo_utils_paywall_dismissals ({count, shown, lastAt}). O usePaywall chama essa função no unmount sem compra (junto do trackClose) e quando o purchaseItem volta cancelled: true. Em seguida chama maybeShowExitOffer(options), que só abre se todas estas condições valerem: retention.segments.free.offers existe (padrão ausente = nada abre, como hoje); count >= after_paywall_dismissals (padrão 1); shown < max_shows (padrão 1); o campo novo exit_on ('close' | 'purchase_cancel' | 'both', padrão 'both') casa com o motivo; e o rc_status é free. Aí chama showRetention({segment: 'free'}). No Remote Config, a oferta pode ser {type: 'subscription', product_id: 'anual_oferta', compare_product_id: 'anual'}, com preço riscado e '-50%' calculados pelo retentionDiscountPercent, ou, no Android, {type: 'discount', android_offer_tag: 'saida'}. Os eventos retention_* ganham trigger (close / purchase_cancel) e paywall_placement.
- **Impacto esperado:** Oferece uma 2ª chance, padrão encontrado em 11 dos 14 apps na revisão herdada, montada quase toda com peças prontas: modal, conferência na loja, compra e preço riscado. Serve aos utilitários e ao app de calorias. Priorizar a oferta dentro do app; push/notificação é uma fase posterior.
- **Riscos:** No iOS, a promotional offer só vale para quem já assinou; para quem nunca assinou, use um produto próprio mais barato, como os 'Special Offer' do Gauth. Desconto previsível ensina a fechar para pagar menos (Alibaba e Mojo, pesquisa de 23/09), então meça com o holdout. A Apple citou o 2º fluxo para quem recusou ao tirar o Cal AI do ar (abr/2026): preço, período e renovação precisam estar claros no modal.

### 3. Trial só para quem tem direito, com toggle com/sem trial (esforço S)

- **Base nos apps:** Flo (anual sem trial pré-selecionado, trial num toggle), BetterMe (par com e sem trial, trial marcado), YAZIO (sem trial / trial forçado / trial opcional em A/B), Gauth (toggle troca o SKU), Remini (checkbox 'Enable free trial'), PictureThis ('Not sure yet? Enable free trial.'), Lose It e Calm (só quem tem direito vê o trial).
- **Desenho:** O PaywallItem ganha trialEligible: boolean | null. No load(), o iOS chama Purchases.checkTrialOrIntroductoryPriceEligibility(ids): ELIGIBLE é sim; INELIGIBLE é não; UNKNOWN não comprova direito ao trial e não deve gerar promessa de trial. No Android, essa checagem pode voltar UNKNOWN: não tratá-la como autorização nem presumir o filtro da Play sem conferir o SDK usado. O texto deve refletir a oferta/opção concreta que será comprada (`subscriptionOptions` e fase gratuita), e não o `introPrice` isolado; a regra de elegibilidade precisa ser conferida no fonte da versão do SDK e numa compra de teste. Sem direito confirmado, trialDays vira 0 e o getButtonText deixa de prometer trial. Para o toggle, a config ganha trial_toggle: {enabled?, default_on?, pairs?: {anual_trial: 'anual'}} (padrão ausente = hoje). O usePaywall devolve trialOn e setTrialOn(on), que troca o item selecionado pelo par e loga paywall_trial_toggle {on, product_id}. No Android, o par pode ser o mesmo produto com duas opções (base plan com oferta de trial x base plan sem ela), comprado por purchaseSubscriptionOption, como o retention-store já faz.
- **Impacto esperado:** Evita prometer 'Try N Days Free' com base apenas no introPrice do produto, que não representa a elegibilidade da pessoa. Também abre o teste trial x sem trial que Flo, YAZIO e Gauth rodam. Vale para o app de calorias (3 dias do Cal AI x 7) e para os utilitários.
- **Riscos:** A Apple citou um toggle de trial sem renovação clara ao tirar o Cal AI do ar (abr/2026): mostre preço e renovação ao lado do toggle. Tratar UNKNOWN como inelegível pode ocultar uma oferta disponível; medir o resultado e nunca exibir uma promessa que a loja não confirma.

### 4. Deep link de oferta para push e e-mail, com presenter do paywall (esforço S)

- **Base nos apps:** Cal AI (calai://open_paywall?query=<placement>&variant=<x>: campanha nova sem build pelo Customer.io), Headspace (discount?offerId=, winBack, upgrade), Hallow (/subscribe/half-off-first-year), BetterMe (oferta limitada por deep link), Tinder (pushes de lembrete e de carência da oferta).
- **Desenho:** Utils.setPaywallPresenter((req: {placement: string; offeringId?: string; variant?: string}) => void) é registrado 1x no layout do app, porque a tela do paywall é do app. A mesma função serve à cadência e ao 'remover anúncios'. Utils.handleOfferLink(url): Promise<boolean> trata <scheme>://offer?placement=&offering=&variant=&segment=. O app chama essa função na rota ou no listener de links (o template não usa o ExpoUtilsLayout). No toque do push, o logPushOpened já recebe o remoteMessage: é só ler data.offer. O fluxo espera o boot e o ATT (waitAttFlowDone, como o promo); quem tem Premium não vê nada (PremiumUtils). Grava setRevenueCatAttributes({notification_variant}), loga offer_link_open {placement, offering, variant, push_id} e abre o presenter com offeringMode 'id', ou chama showRetention({segment}). Chave utils.offer_links_enabled, com @section/@label (padrão false = hoje). O sender PHP põe o link no data dos pushes para os tópicos {slug}-purchase-trial_cancelled, -expired e -free, que a lib já mantém.
- **Impacto esperado:** Permite campanha de oferta por estado da assinatura sem lançar versão, usando os tópicos FCM que já existem. A abertura é medida por push_id e a compra pelo placement.
- **Riscos:** Depende de o sender PHP mandar o link no data. Conferir no aparelho com o app fechado (getInitialNotification). Não abrir em cima do app open nem de outro modal.

### 5. Trial e assinatura enviados à Meta e ao TikTok com valor previsto (esforço S)

- **Base nos apps:** Photoroom (preço x multiplicador por plano, período e trial, numa tabela de 1,0 a 8,0 em flag remota; Meta x 2,0), YAZIO (af_revenue do trial = preço x taxa de conversão do servidor), BetterMe (valor configurável no início do trial), Cal AI (trial_start x immediate_pay), Calm (mapa remoto de eventos para as redes), PictureThis (nome do evento por SKU vindo do servidor).
- **Desenho:** Criar utils/purchase-signal.ts com reportSubscriptionStart({productId, price, currency, periodType, period, source}). É chamado num ponto só, depois da compra concluída (PaywallUtils.purchaseItem e purchaseRetentionOffer); o periodType vem do entitlement ativo (TRIAL x pago) e o period do product.subscriptionPeriod. Chave utils.subscription_signal com @section Assinatura (padrão ausente = hoje, nada sai): {multipliers: {P1Y_trial: 0.9, P1Y_paid: 1.6, P1W_trial: 0.2}, meta: true, tiktok: true}. Esses números são só exemplo: calibrar pelo trial→pago de cada app no RC. Para a Meta: AppEventsLogger.logEvent('StartTrial' ou 'Subscribe', preço x mult, {fb_currency, fb_content_id}). Para o TikTok: trackTTEvent de start_trial / subscribe, com valor se o expo-tiktok-ads-events aceitar. Para o GA4: logUtilsEvent('subscription_start', {kind, product_id, price, price_currency, predicted_value}), nunca com purchase, value ou currency (regra do catálogo). Documentar no ANALYTICS-EVENTS.md.
- **Impacto esperado:** Em app com tráfego pago, a rede passa a otimizar por valor previsto, e não por trial que cancela no dia 0 (55,4% no trial de 3 dias). É o que Photoroom, YAZIO e BetterMe fazem.
- **Riscos:** Pode duplicar com o registro automático de compras do SDK do Facebook e com a integração da Meta no RevenueCat (a revisão de atribuição de 25/09 já apontou compra contada 2x na Meta). Multiplicador errado ensina errado a rede. Só vale medido no Events Manager e no TikTok, não no log.

### 6. 'Remover anúncios' no espaço do anúncio (esforço S)

- **Base nos apps:** MyFitnessPal (slots de anúncio viram entradas do paywall, 'Go ad-free'), Remini ('Avoid Ads & Limits' no 1º salvamento e 'Continue With Ads' ao fechar o paywall), YAZIO (anúncio interno vendendo o Pro e oferta 'No ads'), Lose It ('Ad Free' por R$ 59,90 na App Store BR), Tinder (anúncio premiado antes do paywall).
- **Desenho:** O BannerAdComponent ganha removeAdsCta?: boolean e onRemoveAds?: () => void; sem o callback, chama o presenter com o placement 'ad_free'. Chave utils.remove_ads_cta com @section/@label (padrão false = hoje), texto no i18n das 12 línguas e evento paywall_entry {placement: 'ad_free', from: 'banner'}. Opcional: utils.ads_notice_before_first_interstitial (padrão false). Antes do 1º intersticial, mostra o aviso 'Para continuar grátis, o app mostra anúncios', com os botões 'Continuar com anúncios' e 'Remover anúncios', como o Remini, pelo Alert.alert nativo que a lib já desenha.
- **Impacto esperado:** Nos utilitários que vivem de anúncio, cria uma entrada de compra exatamente onde o incômodo acontece. Pode vender assinatura (o semanal é 73,6% da receita de Utilidades, Adapty) ou compra única 'sem anúncios' (o vitalício já conta como Premium no PremiumUtils).
- **Riscos:** Pode baixar o CTR e a receita do banner; decida pela receita líquida por usuário (ads + assinatura) com holdout. O banner só lê global.isAdsEnabled ao montar.

### 7. Retenção que abre sozinha (trial cancelado, cancelado, falha de cobrança, vencido) + hook de ciclo de vida (esforço M)

- **Base nos apps:** Cal AI (paywall ao abrir e banner com contagem e '80% off' para trial cancelado), Calm (20/30/50% 1x por dia), YAZIO (reativação desde 40 dias antes de vencer; Welcome Back depois de 7 dias), PictureThis ('Renew' 1x), Photoroom (folha de cobrança 1x a cada 24 h), Hallow e MyFitnessPal (avisos de cobrança), Flo (banners de trial acabando).
- **Desenho:** Criar utils/retention-auto.ts com maybeShowRetention(trigger: 'boot' | 'foreground'): Promise<ShowRetentionResult | null>. É chamado depois do handleReady (esperando o fluxo do ATT, como o promo) e a cada volta ao primeiro plano (addAppLifecycleListener). Chave retention.auto_open (padrão false = hoje: só o app chama). Usa as regras já tipadas em RetentionSegmentConfig:
- max_shows: padrão 1 por episódio;
- min_interval_hours: padrão 24;
- reminder_hours_before_end: só nas últimas N horas, em trial_cancelled e cancelled;
- max_days_after_expiration: em expired e trial_expired.
O episódio é o produto + a data do evento (unsubscribeDetectedAt, billingIssueDetectedAt ou expirationDate), contado em @expo_utils_retention_episodes por timestamp, sem setTimeout. Implementa show_n e retention_recovered, já previstos no plano (seção 9). O hook useSubscriptionLifecycle(): {status: RcStatus; expirationDate: string | null; msLeft: number | null; managementURL: string | null} deixa o app desenhar banners com contagem, como Cal AI e Flo. Para cobrança, manter o padrão do RC de mostrar a mensagem da loja e o modal próprio com min_interval_hours 24.
- **Impacto esperado:** Liga as ofertas que já compram de verdade ao momento que os grandes mais exploram e à falha de cobrança (31% de churn involuntário no Play, RevenueCat). Sem isso, a retenção só abre quando cada app lembra de chamar.
- **Riscos:** Disputa de tela com app open, review e promo: passar pelo dono único do slot e pela regra de 1 modal por vez. Nunca abrir com diálogo do sistema na frente. Testar no lab com a Test Store antes de ligar. Abrir demais derruba retenção e nota.

### 8. Cadência do paywall automático (abertura, sessões, contagem de uso) com tetos (esforço M)

- **Base nos apps:** MyFitnessPal (cadastro → 2ª sessão → a cada N dias, 14 ou 4), Calm (até 3 por dia; assinante 2 por mês com 7 dias de intervalo), PictureThis (2 por dia), Photoroom (7 dias de instalação, mais de 5 exportações, 30 dias de intervalo), Headspace (1 por sessão, nunca junto de outro upsell), Gauth (limites por ocasião e por cena), Tinder (45 swipes; cooldown de 1–2 dias), YAZIO (3 dias ativos em 5).
- **Desenho:** Criar utils/paywall-cadence.ts (folha, testado no bun) com type OccasionRule = {enabled?, min_count?, every_n?, max_per_day?, max_total?, min_interval_hours?, min_days_since_install?, min_session?, active_days?: {count, window}, one_per_session?, placement?, offering_id?}. A API tem Utils.trackOccasion(name): Promise<boolean>, que conta o evento e diz se é hora, e Utils.paywallOccasion(name), que conta e, se for a hora, chama o presenter. A config fica em screens.paywall_occasions[name] (padrão ausente = nunca abre, como hoje). Premium não vê (PremiumUtils.getIsPremiumStatus). A sessão é contada no prepare (@expo_utils_sessions), a idade do install vem do expo-application e os dias ativos ficam guardados por data. A ocasião embutida app_open é avaliada no handleReady, depois do ATT. Evento paywall_occasion {occasion, decision: shown | cap_day | cap_total | interval | count | install_age | premium | disabled}. O mesmo motor aplica o max_shows e o min_interval_hours da retenção automática.
- **Impacto esperado:** É a alavanca que MyFitnessPal, Calm e PictureThis põem no centro. No app de calorias, regras como 'depois da 3ª foto analisada' ou 'na 2ª sessão' viram só configuração.
- **Riscos:** Paywall demais derruba retenção, receita de anúncio e nota na loja (testar N com holdout). Contar por timestamp, nunca por timer: o Android pausa os timers quando há diálogo do sistema na frente.

### 9. Gate remoto da ação principal: livre, cota grátis ou duro (com anúncio premiado opcional) (esforço M)

- **Base nos apps:** Cal AI (o + de registrar comida aciona o placement LogFoodNew para quem não tem acesso família; o Superwall decide se apresenta o paywall), Lose It (3 fotos e 3 vozes grátis; barcode bloqueado só para contas novas), Remini (saldo diário com contagem até a recarga), Photoroom (cota com avisos em estágios), Calm (3 escutas grátis), Gauth (cotas diárias), Tinder (anúncio premiado antes do paywall), MyFitnessPal (barcode tirado do grátis em 2022).
- **Desenho:** Criar utils/paywall-gate.ts com checkGate(feature): Promise<{allowed: boolean; remaining: number | null; resetsAt: number | null; reason: 'premium' | 'off' | 'quota' | 'blocked'}> e consumeGate(feature). A config é screens.gates[feature] = {mode: 'off' | 'quota' | 'hard', limit?, period?: 'day' | 'week' | 'month' | 'lifetime', warn_at?: number[], rewarded_extra?, placement?, new_installs_after?}. Sem a chave, vale 'off' e tudo é liberado, como hoje. Premium passa direto. Quando bloqueia, loga gate_blocked {feature, mode, used} e o presenter abre o paywall com o placement gate_<feature>. Com rewarded_extra > 0, antes oferece LoadAdsManager.showRewarded() e libera +N usos quando a função volta true. O new_installs_after (uma data) bloqueia só instalações novas, como o barcode do Lose It, usando a data do install do expo-application. No app de calorias, rodar checkGate('ai_scan') com {mode: 'quota', limit: 3, period: 'day'} contra {mode: 'hard'} como A/B por condição do Remote Config.
- **Impacto esperado:** Resolve sem build o maior dilema do app de calorias: paywall duro como o Cal AI ou cota como o Lose It. Nos utilitários, cota + anúncio premiado mantém a receita de anúncio e dá motivo para assinar.
- **Riscos:** O contador local zera ao reinstalar (o Remini confere no servidor); se a análise da foto passa por um Worker, a cota deve ser conferida lá. Há custo de IA com quem não paga. O showRewarded volta true também quando não há anúncio (ads desligados, sem unitId); decidir se isso libera o uso. Bloqueio duro pode derrubar a nota.

### 10. Preço por dia/mês e economia calculados pela loja no paywall (esforço S)

- **Base nos apps:** MyFitnessPal (% off = (cheio - oferta) / cheio, com os preços do Play), YAZIO (trimestral real como preço riscado; 'Just X/month'), Photoroom (confere que a oferta é mesmo mais barata), Cal AI (US$ 0,08/dia e US$ 2,49/mês), Gauth (texto com {dailyPrice}).
- **Desenho:** O PaywallItem ganha pricePerDayString, pricePerMonthString (do SDK), savingsPercent: number | null e trialEndDate. O savingsPercent compara com 12x o mensal da mesma lista ou com o compare_product_id da config do item. O parseText passa a aceitar ${pricePerDayString}, ${savingsPercent} e ${trialEndDate}. A formatação usa formatRetentionPrice e formatRetentionPercent do retention-offers.ts (Intl.NumberFormat). O discount_percentage manual continua valendo por cima; sem os placeholders, nada muda.
- **Impacto esperado:** Acaba com o '% off' escrito à mão, que fica errado em outro país ou depois de uma mudança de preço, e dá a ancoragem anual x mensal que todos usam. Esforço pequeno.
- **Riscos:** A Apple citou o preço semanal 'calculado' mais destacado que o valor cobrado ao tirar o Cal AI do ar: o valor cobrado tem que ser o maior na tela.

### 11. Grupo de controle de monetização (holdout) (esforço S)

- **Base nos apps:** MyFitnessPal (grupo trimestral fora de todos os 108 testes), Cal AI (holdout nos experimentos do Superwall, gravado no evento superwall_bucket), Calm e BetterMe (testes A/A).
- **Desenho:** Criar utils/monetization-holdout.ts (folha) com isMonetizationHoldout(appUserId: string, pct: number): boolean, usando um hash estável do App User ID do RC (o md5.ts já existe). Chave utils.monetization_holdout_pct com @section Assinatura (padrão 0 = ninguém, como hoje). Quem cai no grupo não recebe oferta de saída, retenção automática, cadência, oferta com prazo nem deep link de oferta; o paywall básico continua. Grava setUtilsUserProperty('mon_holdout', '1' ou '0') e setRevenueCatAttributes({mon_holdout}) para comparar a receita por usuário no RC e no BigQuery.
- **Impacto esperado:** Mede o ganho somado das alavancas contra não fazer nada, como recomenda a pesquisa de 23/09. Ligar junto com a oferta de saída e a retenção automática.
- **Riscos:** Apps com pouco volume demoram a dar resposta. O grupo de controle perde a receita das ofertas enquanto o teste roda.

### 12. Cancelar dentro do app: motivo → oferta → loja (esforço M)

- **Base nos apps:** Headspace (motivos do servidor; 50% por 1 ano com SKU próprio, 1x por pessoa), Calm (lembrete → educação → 7 motivos → oferta → loja), YAZIO (recursos usados → 6 motivos → desconto ou troca para anual), Photoroom (pesquisa → 'o que você vai perder', com a data do fim), BetterMe (desconto permanente), Remini (desconto e, se configurado, +1 semana grátis).
- **Desenho:** Criar utils/cancel-flow.ts com openManageSubscription(options?: {benefitsUsed?: string[]}): Promise<{outcome: 'store' | 'kept' | 'offer_purchased' | 'dismissed'; reason?: string}>. A config é retention.cancel_flow = {enabled?, reasons?: string[], offers?: string[], max_offer_shows?}. Sem ela, abre direto a gestão da loja, como o 'Reativar' faz hoje: no iOS, Purchases.showManageSubscriptions(); no Android, o managementURL ou o playSubscriptionsUrl. Com a config ligada, o fluxo tem três passos:
1. Pesquisa de motivo, com textos em Translations.retention.cancel nas 12 línguas e os limites 66/144 nos testes; loga cancel_reason {reason}.
2. Oferta no modal, pelo segmento novo cancel_intent (aceito com Premium ativo), com as ofertas do Remote Config e os recursos que o app informa.
3. Loja.
Eventos: cancel_flow_view, cancel_reason e os retention_*.
- **Impacto esperado:** Pega quem cancela pelo app, num cenário em que ~72% dos anuais cancelam no ano 1 (RevenueCat); Headspace e Calm oferecem 50%. A lista de motivos também orienta preço e produto.
- **Riscos:** Só alcança quem cancela pelo app; no iOS, a Retention Messaging da Apple cobre a tela de cancelamento do sistema. No Android, dar desconto a quem ainda está ativo exige troca de plano (o Headspace põe a assinatura nova na fila); testar o código 6 na Test Store do lab. No iOS, a promotional offer exige a chave de IAP configurada no RC.

### 13. Lembrete do fim do trial (linha do tempo no paywall + aviso de verdade) (esforço M)

- **Base nos apps:** Lose It (Hoje / Dia 5 e-mail / Dia 7), BetterMe ('Unlock trial and reminder', aviso local no dia 5), PictureThis (aviso local 48 h antes), Calm (toggle 'Remind me 2 days before', 1º passo do cancelamento), Headspace e Hallow (pedido de push com essa promessa), Flo e Remini.
- **Desenho:** No paywall, PaywallItem.trialTimeline = {chargeDate, reminderDate}: a cobrança é hoje + trialDays, e o aviso sai hours_before antes. Os textos ficam em paywall.trial_timeline.* no i18n. A config é trial_reminder = {enabled?, hours_before?, channel?: 'server' | 'local'} (padrão ausente = hoje). O caminho preferido é o servidor: o webhook do RC (INITIAL_PURCHASE com period_type TRIAL) chama um Worker que agenda um FCM para expiration - hours_before, no token que a lib já grava no customer ($fcmTokens / fcm_token); o Worker cancela o envio em CANCELLATION ou RENEWAL. O canal 'local' só funciona com o expo-notifications como peer opcional (scheduleNotificationAsync por data). Grava setRevenueCatAttributes({trial_reminder: 'on'}) e loga trial_reminder_scheduled.
- **Impacto esperado:** Aumenta a entrada no trial (Blinkist +23%, relato) e serve de 1º passo do fluxo de cancelamento. Ajuda mais o app de calorias, que vive de trial.
- **Riscos:** O expo-notifications toma o delegate de notificações do iOS e pode calar o push_opened (templates/AGENTS.md); além disso, é módulo nativo novo, e a lib chega por OTA. O caminho de servidor precisa de Worker e webhook. O aviso pode adiantar cancelamentos: medir a conversão paga, não só o trial.

### 14. Onboarding com variantes no Remote Config e funil medido (esforço M)

- **Base nos apps:** Cal AI (~32 telas; teste do scan antes das perguntas; 'You're almost done!' 30 min depois de largar), YAZIO (oferta antes do cadastro), Lose It ('crie a conta para salvar seu programa'; loading de 12 s), Flo (448 nós em JSON), MyFitnessPal (~25 passos), Photoroom (prévia com o produto da pessoa), Headspace (onboarding vindo do servidor).
- **Desenho:** Hook headless useOnboarding(steps: string[], options?: {configKey?: string}) em utils/onboarding.ts, que devolve {step, index, total, variant, answers, next(answer?), back()}. A config é screens.onboarding = {variant?, order?: string[], hide?: string[], paywall_after?} (padrão ausente = a ordem do código, como hoje). Eventos: onboarding_step {step, index, variant}, onboarding_complete {variant, duration_ms} e onboarding_abandon {last_step}, este enviado na sessão seguinte. A variante vai para setUtilsUserProperty('onboarding_variant') e setRevenueCatAttributes({onboarding_variant}), para cruzar com a conversão no RC. O paywall final usa placement 'onboarding' e a offering escolhida pelo seletor de offering.
- **Impacto esperado:** No app de calorias, o onboarding é uma superfície central de experimentação: o fundador diz que mais perguntas aumentaram a conversão. Um relato do Superwall atribui +37% ao paywall de onboarding em várias páginas, mas não foi revalidado nesta rodada. Com variantes no Remote Config, dá para testar o 'aha' antes das perguntas sem build. Vale pouco para utilitários de uma tarefa.
- **Riscos:** As telas são do app, então o grosso do esforço fica no app de calorias. Onboarding longo pode perder quem chega pela busca da loja. A regra de Remote Config fresco antes de mostrar já garante a variante desde a 1ª tela.

### 15. Oferta com prazo real (ativa → lembrete → carência) usada pelo paywall (esforço M)

- **Base nos apps:** Tinder (INITIAL → REMINDER → GRACE_PERIOD, com push), YAZIO (60 min, timer que reinicia a cada 120 min; 3 dias ativos em 5), Lose It (24–72 h por fase do ciclo de vida; ofertas espaçadas por regra de cada grupo), Photoroom (janela, cooldown e países por campanha), Calm (etiqueta com prazo do servidor), Cal AI (banner com contagem).
- **Desenho:** Criar utils/timed-offer.ts com getTimedOffer(id): Promise<{state: 'none' | 'active' | 'reminder' | 'grace' | 'expired'; expiresAt: number | null; offeringId?: string}> e startTimedOffer(id). A config é screens.timed_offers[id] = {offering_id, duration_hours, reminder_hours?, grace_hours?, cooldown_days?, countries?: string[], segments?: RcStatus[]} (padrão ausente = nada, como hoje). O estado fica em @expo_utils_timed_offers, por timestamp. Com oferta ativa, o PaywallUtils usa offerings.all[offering_id] e expõe offerExpiresAt para a contagem. O país vem da loja (Purchases.getStorefront, já lido na fase 1 da atribuição). Evento timed_offer {id, state}.
- **Impacto esperado:** Dá urgência com prazo que existe de verdade ao win-back e à oferta para o usuário ativo; é a base da escada de descontos do Lose It e do Tinder.
- **Riscos:** Desconto frequente ensina a esperar promoção (Alibaba; no relato do Mojo, não fazer Black Friday venceu o teste). Prazo falso é risco de loja.

### 16. Upgrade para anual (e vitalício) para quem já assina (esforço M)

- **Base nos apps:** Headspace (mensal → anual 1x por pessoa), Lose It (vitalício para assinantes, 75% x 67% em A/B), Remini (semanal → anual, Lite → Pro), YAZIO (troca para anual no cancelamento), Tinder (o upgrade cobra só a diferença), Cal AI (família como '+US$ 2,50/mês').
- **Desenho:** Ocasião upgrade_offer na cadência ({min_days_subscribed: 30, max_total: 1}). Ela abre o modal com o segmento novo upgrade (aceito com Premium) e as ofertas subscription (anual) ou lifetime do Remote Config, com a economia calculada contra 12x o plano atual. No Android, a compra usa googleProductChangeInfo (modo de troca do Play); no iOS, é uma troca dentro do mesmo grupo de assinatura. Eventos retention_* com segment 'upgrade'.
- **Impacto esperado:** Gera receita de expansão sobre quem já paga e reduz o churn do 1º ano do anual (~72%, RevenueCat) entre quem migra.
- **Riscos:** Troca de plano e proração no Play precisam de teste na Test Store. O vitalício canibaliza renovações futuras.

### 17. Compra na web resgatada no app (RevenueCat Web Billing) (esforço L)

- **Base nos apps:** BetterMe (vende primeiro no quiz web e reconhece no app por link mágico), Cal AI (checkout Stripe do Superwall ligado à conta), Flo (token web resgatado no app), Remini (código ou link de resgate), Hallow (checkout web dentro do app, só nos EUA).
- **Desenho:** Utils.handleWebRedemptionLink(url) é chamado pelo app no listener de links: const r = await Purchases.parseAsWebPurchaseRedemption(url); if (r) await Purchases.redeemWebPurchase(r). As duas funções já existem no react-native-purchases 10.10.1. Loga web_purchase_redeem {result}; a tela 'Vimos que você já pagou' fica a cargo do app. Chave utils.web_redemption_enabled (padrão false = hoje). Nada muda no paywall.
- **Impacto esperado:** Só compensa para o app de calorias se houver funil pago grande nos EUA. Para os apps BR, o ganho é pequeno: a web é 3,2% da receita global no RC, e a América Latina é 5,6% do web2app.
- **Riscos:** A Apple tirou o Cal AI do ar também por usar Stripe sem opção de IAP (abr/2026). A comissão sobre link externo nos EUA ainda não foi fixada. O funil web (quiz, checkout, mídia) é um produto à parte.

## O que não trazer

- Cobrança própria sobre o Play Billing com servidor de recibos (Flo, YAZIO, MyFitnessPal, Calm, BetterMe, Tinder, PictureThis, Gauth, Remini). Exige backend de validação e equipe. O RevenueCat já valida e junta as lojas, e é a base do PremiumUtils, do rc_status e da retenção.
- Motor de paywall próprio ou SDK de paywall por cima: o Remini roda regras JS num V8 embutido, o Flo desenha blocos numa WebView React, e Cal AI, Headspace e Hallow usam Superwall, Purchasely e Helium. Seria mais um módulo nativo e mais um fornecedor em cada app, e a lib chega por OTA sem módulo nativo próprio. Num portfólio pequeno, offering + metadata do RevenueCat + Remote Config cobrem o essencial.
- Catálogo de dezenas de SKUs por coorte (Flo com 149, Hallow com 78 na escada a..z, BetterMe com 9 preços anuais). Com o volume dos apps do portfólio, cada braço demoraria a ter amostra; 2–3 offerings por experimento bastam.
- Preço personalizado por algoritmo e decisões por modelo (Tinder: desconto personalizado e 'smart steering' por ML; Remini: XGBoost que prevê abandono no anúncio). Exige um volume de dados que os apps não têm. E o Tinder ainda teve de abandonar o preço por idade (+65,3% para 30–49 anos em 2021) e respondeu a um processo de US$ 24 mi.
- Escada de níveis e add-ons (Tinder Plus/Gold/Platinum, Photoroom Pro/Max/Ultra, Flo tier 2 e add-on, BetterMe Premium Pack com pulseira, PictureThis Platinum com consulta a botânico). Utilitário de uma tarefa não tem degraus de valor para vender. Exceção possível: plano família no app de calorias, que o Cal AI vende por +US$ 2,50/mês.
- Produtos e canais fora de software: pulseira (BetterMe), cursos (Lose It), consultas humanas (PictureThis), cartão-presente (Hallow, Flo, Calm) e parcerias B2B2C (paróquias no Hallow, plano de saúde UHC no Flo, Unidays e Webtoons no Gauth).
- Lembrete e reconquista por e-mail (Flo, Lose It, Calm, Cal AI na web). Os apps do portfólio usam o App User ID anônimo do RevenueCat e não guardam e-mail; o canal disponível é o push por tópico FCM.
- Login obrigatório antes de comprar: o Cal AI exige usuário do Firebase Auth, e BetterMe e Flo ligam a conta ao e-mail do funil web. Só se paga quando há checkout na web; num utilitário, é atrito sem retorno.
- Cobrança alternativa e External Content Links do Google Play, e checkout web dentro do app (BetterMe, Tinder; o Hallow faz isso só para usuários dos EUA). São programas por país (as fontes citam EUA, Reino Unido e EEE), com taxa própria (uma fonte secundária fala em US$ 2,85 por install no link externo) e risco de loja. Hoje nada disso ajuda o público BR.
- Economia de moeda virtual por engajamento (YAZIO: diamantes ganhos em baús e anúncio premiado, trocados por Pro de 3 ou 7 dias; Gauth: pontos e tickets). Exige desenho de jogo. O anúncio premiado direto no limite grátis, como no Tinder, dá o mesmo efeito com menos peças.
- Indicação paga em dinheiro (Cal AI: US$ 10 por amigo, saque a partir de US$ 50 por PayPal ou Amazon). Envolve pagamento e antifraude para pouco volume. Se houver indicação, que seja por trial estendido (Flo, Calm e Headspace dão 30 dias).
- Funil web com 198 'web tags' que mudam o app conforme a landing do anúncio (BetterMe). Depende de uma operação de mídia web grande, que o portfólio não tem.
- Builds para a Amazon Appstore (Headspace, Hallow, Lose It): fora do público dos apps.
- Onboarding longo de perguntas nos utilitários de consulta (título de eleitor, urna, resultados). A pessoa chega para uma única tarefa; o padrão serve ao app de calorias, não a eles.

## Perguntas que só o A/B responde

- App de calorias: o que rende mais receita por install em D35/D60 no público dele? As opções são paywall duro no registrar refeição (Cal AI), cota de 3 fotos por dia (Lose It) ou grátis com anúncio. O dado global favorece o paywall duro (10,7% x 2,1% de download para pago), mas na América Latina o download→pago é de 1,5% e o trial→pago fica em ~20–23%.
- Duração do trial: 3 dias (Cal AI), 7 (Lose It, BetterMe, Calm), 14 no anual e 7 no mensal (Headspace) ou anual sem trial em destaque (Flo)? O agregado diz que trial mais longo converte mais (de 25,5% a 42,5%), mas um experimento com SaaS achou 7 dias melhor como regra única. Só um teste no próprio app responde, olhando conversão paga e reembolso.
- Preço no Brasil: anual em R$ ≈5x o número em dólar (Cal AI, PictureThis) ou ≈2–3x (Headspace, Calm)? A elasticidade só aparece com teste de offering por país, que depende de o paywall respeitar a offering.
- Utilitários com anúncio: rende mais a assinatura semanal (73,6% da receita de Utilidades na Adapty; 29% do mix na América Latina), a anual ou a compra única 'sem anúncios' (Lose It: R$ 59,90)? E quanto a assinatura come da receita de anúncio? Só a receita líquida por usuário (ads + assinatura) num holdout responde.
- Oferta de saída: ela gera compra nova ou só dá desconto a quem compraria pelo preço cheio? Deve aparecer dentro do app, após fechar o paywall, ou por notificação depois de o app ir para segundo plano? O Cal AI agenda a notificação de desconto para 2 s após `ON_STOP`; isso não é um teste de modal imediato. E com quanto de desconto (Cal AI 80%; Lose It 25% e depois 44%; YAZIO com roleta)?
- Trial cancelado: oferecer 20, 30 ou 50% (os três 'flavors' do Calm) ou só lembrar o que se perde (YAZIO, Photoroom)? E quantos dos que voltam renovam no período seguinte?
- Paywall de abertura: a cada 14 ou a cada 4 dias (os dois braços do MyFitnessPal), 2 por dia (PictureThis) ou nunca? Qual o efeito na retenção D30, na nota da loja e na receita de anúncio?
- Lembrete do fim do trial: o ganho na entrada do trial (Blinkist +23%, relato) supera a perda na conversão paga?
- Valor previsto do trial: qual o trial→pago real de cada app no RevenueCat, para calibrar o multiplicador? E a campanha otimizada por valor traz mais pagantes que a otimizada por trial?
- Onboarding do app de calorias: quantas telas antes do paywall? E mostrar o escaneamento da IA antes das perguntas (experimento do Cal AI) aumenta a conversão?
- Fluxo de cancelamento no app: que fração dos cancelamentos passa por ele, se a maioria cancela pelos Ajustes ou pela Play? E quantos 'salvos' renovam depois?
- Apps de eleição: a demanda é sazonal, como a do Hallow na Quaresma (pico de ~US$ 10 mi/mês, com a receita chegando ~1 mês depois por causa do trial). Nesses picos, rende mais assinatura curta, anual ou compra única?
- Holdout: com o volume de cada app, quanto tempo leva para uma diferença de receita por usuário ficar clara? O MyFitnessPal usa um grupo por trimestre.
- Dados de destino que faltam: a mensagem de falha de cobrança da loja, ligada por padrão no SDK, aparece de fato nos apps? E o Targeting do RevenueCat por store_country funciona com o atributo que a lib grava?

## O que foi verificado e o que não foi

- **Reproduzido agora com REA:** as classes e métodos de Cal AI, Photoroom e PictureThis descritos no início, usando os
  APKs locais identificados por SHA-256, e as funções nativas de compra/assinatura documentadas no complemento de iOS,
  usando os executáveis ARM64 dos bundles instalados do Cal AI e do Flow Cycle. Não houve nova engenharia reversa integral
  dos 14 apps.
- **Evidência herdada/revisada:** o parecer anterior relata assinatura válida dos 14 APKs e 56 achados revistos por um
  verificador cético (25 confirmados, 30 parciais e 1 refutado/removido), com comandos e trechos nos dados brutos. Esses
  números e os demais achados não foram reproduzidos integralmente nesta rodada. Os números de “telas” de Flo e Lose It
  são nós de grafos com ramificações, não telas vistas por uma pessoa. Recurso ou flag embutido não comprova comportamento
  ao vivo.
- **Fontes públicas verificadas:** benchmarks agregados do RevenueCat 2026, requisito de exibir `current` nos experimentos
  de offering, relato do Superwall sobre o Cal AI e reportagem sobre a remoção temporária do app. Resultados atribuídos a
  fornecedores continuam sendo relatos, não medição independente.
- **Não verificado:** execução dos fluxos, tráfego de rede, preços/paywalls/experimentos ao vivo e dashboards de receita.
  No iOS, a análise ficou limitada aos dois bundles instalados identificados acima; o Flo verdadeiro e os demais apps iOS
  não foram analisados. Não se instalaram apps, criaram contas, fizeram compras ou interceptaram tráfego. Nenhuma proposta
  garante aumento de receita: o efeito causal precisa ser medido por A/B/holdout e confirmado no RevenueCat e no destino
  de cada evento.
