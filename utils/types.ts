export interface FacebookConfig {
    appID: string;
    clientToken?: string;
    displayName?: string;
    scheme?: string;
    advertiserIDCollectionEnabled?: boolean;
    autoLogAppEventsEnabled?: boolean;
    isAutoInitEnabled?: boolean;
}

export interface RevenueCatKeys {
    androidApiKey: string;
    iosApiKey: string;
}

export interface AppConfig {
    expo: {
        slug: string;
        ios: {bundleIdentifier: string};
        android: {package: string};
        plugins?: Array<string | [string, any]>;
    };
}

export interface AdUnits {
    appOpen?: string;
    banner?: string;
    interstitial?: string;
    rewarded?: string;
}

/**
 * Quais diálogos a lib mostra na abertura, logo depois da 1ª tela (no Utils.handleReady), e em que ordem: 4º argumento do
 * `Utils.prepare` e props do `ExpoUtilsLayout`. Padrão: todos `true` (como sempre foi). `false`: o app mostra quando quiser
 * (onboarding, pré-diálogo) com `Utils.requestUmpConsent()`, `Utils.requestAttPermission()` e `Utils.requestPushPermission()`, que
 * passam pela mesma trava de permissão (um diálogo por vez). O formato antigo, um boolean no 4º argumento, continua valendo
 * como `pushDialogOnOpen`.
 */
export type PrepareOptions = {
    /**
     * Consentimento do UMP (Europa, Reino Unido e estados regulados dos EUA; no Brasil não mostra nada). `false`: chamar o
     * requestUmpConsent antes do ATT e dos anúncios é responsabilidade do app (com ads_wait_consent_enabled ligada, os
     * anúncios esperam esse UMP).
     */
    umpDialogOnOpen?: boolean;
    /**
     * Alerta do ATT (iOS). `false`: o app chama o requestAttPermission; até a resposta, o FB e a atribuição seguem sem o
     * IDFA e são atualizados quando ela chega.
     */
    attDialogOnOpen?: boolean;
    /** Pedido de permissão de notificação. `false`: o app chama o requestPushPermission. É o antigo `fcmTrackingAllowed`. */
    pushDialogOnOpen?: boolean;
    /**
     * Ordem dos diálogos da lib na abertura, um por vez. Padrão `["ump", "att", "push"]` (a de sempre). Valor inválido ou
     * repetido é ignorado; o que faltar entra depois, na ordem padrão. Os `*DialogOnOpen: false` continuam tirando o diálogo
     * da abertura, em qualquer ordem. Com o UMP depois de outro diálogo, a consulta dele à internet (rápida, sem nada na
     * tela) continua saindo no começo e só o formulário (Europa, Reino Unido e estados regulados dos EUA) espera a vez
     * dele: a resposta de verdade do ATT e da notificação que a abertura pediu antes dele, também depois do limite de 20 s
     * de cada um (no máximo 3 min com o app ativo); no Brasil o UMP não aparece. Sem formulário, o SDK de anúncios
     * inicializa logo depois da consulta; com formulário, depois da resposta dele (ou 20 s depois de ele aparecer), e a
     * cadeia (TikTok, link-in-bio, aviso de atualização, `consent_flow`) espera por ele. Na Europa o formulário passa a vir
     * na posição dada (o Google recomenda antes do ATT). O fim do consentimento (`whenConsentFlowDone`) nunca espera a
     * notificação. Ex.: `["att", "push", "ump"]` = ATT, depois notificação, depois o formulário.
     */
    dialogOrder?: readonly OpenDialog[];
    /**
     * Os pedidos do próprio app pela trava da lib (`withPermissionPrompt`: localização etc.) esperam os diálogos da
     * abertura e só então entram na trava: o fim da cadeia (o último da ordem respondido, pulado ou no limite de 20 s dele;
     * com o formulário do UMP depois de outro diálogo, a resposta dele, que segura a trava) e a resposta de verdade do ATT e
     * da notificação que ela pediu, também depois desses 20 s e também para o pedido feito depois do fim da cadeia (o ATT
     * descartado pelo iOS volta no próximo "ficou ativo", e o pedido espera por ele). A espera começa no `prepare` e nunca
     * prende para sempre: sem o `handleReady`, solta junto com o aviso de 30 s; com a cadeia parada (premium ou initialize
     * sem resposta), em 3 min; o ATT e a notificação seguram no máximo 3 min com o app ativo, contados de quando o
     * formulário passa a esperar a vez dele ou, sem formulário, do fim da cadeia (um prazo só, também para o formulário: o
     * pedido feito antes espera no máximo até ele, e depois dele nada segura; a notificação cuja resposta não volta, no
     * máximo um limite da trava depois do dela), e o pedido de notificação que volta perdido sem diálogo (Android negada
     * para sempre) não segura nada. Não vale para os pedidos da lib (`requestAttPermission`, `requestPushPermission`,
     * `requestUmpConsent`). Padrão `false`: quem pede primeiro vai primeiro, como sempre.
     */
    appDialogsAfterOpen?: boolean;
    /**
     * App open ao abrir o app do zero, sobre a tela de carregamento: o `prepare` só libera o app (`setAppIsReady`) quando o
     * anúncio fecha, falha ou passa da espera máxima (`appopen_on_launch_max_wait_seconds`, padrão 4 s). O que carregar
     * depois disso fica para a próxima volta ao app. Não mostra na 1ª abertura da vida do app, com UMP ou ATT sem resposta,
     * nem para premium, com anúncio desligado ou com a trava da loja. No Remote Config, `appopen_on_launch_enabled` liga e
     * desliga por cima desta opção. Padrão `false`: app open só na volta ao app, como sempre.
     */
    appOpenOnLaunch?: boolean;
};

/** Um diálogo da lib na abertura: consentimento do UMP, alerta do ATT (iOS) ou permissão de notificação. */
export type OpenDialog = "ump" | "att" | "push";

/**
 * Tamanho do banner do `BannerAdComponent` (prop `size` e chave `banner_size`): `standard`, o de sempre, ou `large`, a faixa
 * grande do AdMob (até 20% da altura da tela, entre 50 e 150 pontos).
 */
export type BannerSize = "standard" | "large";

/** Ponta da tela em que o banner fica (prop `placement` do `BannerAdComponent`). */
export type BannerPlacement = "bottom" | "top";

export interface AppStrings {
    rckey?: string;
    adUnits?: AdUnits;
    /**
     * Servidor do Hot Updater. v0: a URL que termina em `/api/check-update`. v1: a raiz do Worker v1 (outro
     * servidor, sem `/api/check-update`), junto com `hotUpdaterApiKey`.
     */
    hotUpdaterUrl?: string;
    /**
     * Só Hot Updater v1: chave de cliente do servidor (vai no `x-api-key`), a `HOT_UPDATER_API_KEY` do
     * `hot-updater init`. Sem ela o `initHotUpdater` avisa e não roda o OTA. O v0 ignora.
     */
    hotUpdaterApiKey?: string;
    /**
     * Cor semente do Material 3 (hex, ex.: "#0AAB7D") para a UI da lib desenhada pelo Expo UI no Android, hoje o
     * alerta: o Host gera dela a paleta inteira (fundo do diálogo, botões, erro). Sem ela, a cor dinâmica do aparelho
     * (papel de parede, no Android 12+), e o app perde a identidade.
     */
    seedColor?: string;
    /**
     * "Install Referrer Decryption Key" do app na Meta (Meta for Developers → App settings → Basic →
     * Android). Abre a campanha/conjunto/anúncio dos installs vindos de anúncio da Meta no Android.
     * Também aceita pelo Remote Config (`meta_install_referrer_key`), que tem prioridade.
     */
    metaInstallReferrerKey?: string;
    [key: string]: any;
}

export type PromotionalType = "bottom-sheet" | "card-banner-bottom" | "banner" | "fullscreen" | "notification";

export type PromotionalShadow = {
    color?: string;
    offsetX?: number;
    offsetY?: number;
    opacity?: number;
    radius?: number;
    elevation?: number;
};

export type PromotionalConfig = {
    enabled: boolean;
    type: PromotionalType;
    icon: string;
    name: string;
    description: string;
    buttonText: string;
    gradientColors: [string, string];
    primaryColor: string;
    storeUrl: string;
    delayMs?: number;
    imageUrl?: string;
    videoUrl?: string;
    bannerHeight?: number;
    showDontShowAgain?: boolean;
    closeBtnDelayMs?: number;
    shadow?: PromotionalShadow;
    notificationTitle?: string;
    notificationBody?: string;
    position?: "top" | "bottom";
    notificationCompact?: boolean;
    targetScreens?: string[];
    nthImpression?: string;
};

/**
 * Layout do AskForReviewOverlay.
 *  - `bottomsheet` card ancorado embaixo, com respiro lateral, botoes lado a lado.
 *                  PADRAO e comportamento historico — app que nao setar nada nao muda.
 *  - `formsheet`   sheet colado nas bordas (100% de largura, sem padding lateral) ocupando
 *                  1/3 da altura da tela; a midia encolhe pra caber, botoes lado a lado.
 *  - `centered`    card no meio da tela, botoes empilhados e de largura total.
 *  - `fullscreen`  tela inteira com X no canto, botoes empilhados, de largura total e
 *                  ancorados no rodape.
 */
export type ReviewStyle = "bottomsheet" | "formsheet" | "centered" | "fullscreen";

/**
 * Textos do modal de retenção numa língua (`retention.texts.<lingua>`). Campo ausente cai no texto
 * da lib naquela língua e, sem ele, no inglês. Mesmos limites da Retention Messaging da Apple:
 * título e cada bullet até 66 caracteres, texto até 144.
 *
 * Chaves (todas opcionais):
 *  - `<segmento>.title`, `<segmento>.body`, `<segmento>.bullets`, `<segmento>.date` (linha com `{date}`);
 *  - `offers.<nome>.cta`, `.title`, `.period`, `.terms`, `.badge`, `.hint` (cartão e botão daquela oferta);
 *  - `notice.title`, `notice.body`, `notice.cta` (aviso depois do vitalício comprado com falha de pagamento);
 *  - `purchase.error`, `purchase.pending` (linha acima do botão quando a compra falha ou fica pendente);
 *  - `dismiss` ("Agora não", em todos os segmentos);
 *  - legado da fase 1, valem para `trial_cancelled`: `header`, `body`, `bullets` e `cta` (botão do `resubscribe`).
 *
 * Variáveis: `{app}`, `{price}`, `{original_price}`, `{discount}`, `{period}`, `{date}`, `{code}` e
 * `{per}` ("/mês"). Nos textos do segmento valem as da 1ª oferta; no cartão, as da própria oferta.
 */
export type RetentionTexts = {
    header?: string;
    body?: string;
    bullets?: string[];
    cta?: string;
    dismiss?: string;
    [key: string]: string | string[] | undefined;
};

/**
 * Situação da pessoa na assinatura (mesmo nome do `rc_status` de `utils/rc-status.ts`). `trial`,
 * `intro` e `active` nunca recebem oferta, por isso não estão aqui.
 */
export type RetentionSegment = "trial_cancelled" | "cancelled" | "billing_issue" | "expired" | "trial_expired" | "free";

/**
 * Formato do modal de retenção, igual nas duas plataformas:
 *  - `bottomsheet`: folha embaixo, da altura do conteúdo, com o app escurecido em cima (toque fora, arrastar para
 *    baixo ou o voltar do Android fecham). Padrão no Android.
 *  - `fullscreen`: folha da altura da tela, com o conteúdo no meio e os botões no rodapé. No iOS é a folha nativa
 *    (`pageSheet`); no Android, uma folha igual, que vai até logo abaixo da status bar. Padrão no iOS.
 */
export type RetentionStyle = "bottomsheet" | "fullscreen";

/**
 * O que a oferta faz (o `type` de `retention.offers.<nome>`):
 *  - `resubscribe` (embutida): voltar com a MESMA assinatura de antes, pelo preço normal — reativar a
 *    renovação (`trial_cancelled`/`cancelled`), atualizar o pagamento (`billing_issue`) ou assinar de
 *    novo (`expired`/`trial_expired`);
 *  - `winback` (embutida): win-back da Apple (iOS 18+; a Apple decide quem é elegível);
 *  - `discount`: desconto na assinatura (promotional offer no iOS, oferta com tag no Android);
 *  - `subscription`: uma assinatura específica (`product_id`) pelo preço normal;
 *  - `lifetime`: compra única;
 *  - `offer_code`: código promocional da loja.
 */
export type RetentionOfferType = "resubscribe" | "winback" | "discount" | "subscription" | "lifetime" | "offer_code";

/** Unidade de período da loja (cobrança "/mês" e duração do desconto "nos 3 primeiros meses"). */
export type RetentionPeriodUnit = "day" | "week" | "month" | "year";

/** Regras de um segmento (`retention.segments.<segmento>`). Sem lista de ofertas, o segmento não vê nada. */
export type RetentionSegmentConfig = {
    /** Nomes das ofertas, na ordem: a 1ª é o botão principal; a 2ª vira o cartão abaixo dele. */
    offers: string[];
    max_shows?: number;
    min_interval_hours?: number;
    /** Lembrete antes do fim do teste/período (`trial_cancelled`, `cancelled`). */
    reminder_hours_before_end?: number;
    /** Depois disso (dias desde o vencimento) não mostra mais (`expired`, `trial_expired`). */
    max_days_after_expiration?: number;
    /** `free`: só depois de N recusas do paywall. */
    after_paywall_dismissals?: number;
};

/**
 * Uma oferta declarada em `retention.offers.<nome>`. O preço vem sempre da loja.
 *  - Sem `product_id`: vale para o MESMO produto de assinatura que a pessoa tinha.
 *  - Com `product_id`: vale para aquele produto específico.
 */
export type RetentionOfferConfig = {
    type: RetentionOfferType;
    product_id?: string;
    /** Produto de comparação: dele saem o preço riscado e o selo "−40%". */
    compare_product_id?: string;
    /** `discount` no iOS: id da promotional offer no App Store Connect. */
    ios_offer_id?: string;
    /** `discount` no Android: tag da oferta no base plan do Play Console. */
    android_offer_tag?: string;
    /** `offer_code`: código mostrado no iOS (offer code da App Store). */
    ios_code?: string;
    /** `offer_code`: código mostrado no Android (código promocional do Play). */
    android_code?: string;
};

/**
 * Retenção (chave `retention` do parâmetro `utils`). Sem a chave fica DESLIGADO, e a lib não tem
 * regra própria de "quem vê o quê": cada segmento mostra só a lista de `segments.<segmento>.offers`,
 * na ordem dela. `resubscribe` e `winback` são embutidas (não precisam estar em `offers`).
 * Planos: `docs/PLANO-RETENCAO-OFERTAS.md` e `docs/PLANO-RETENCAO-TRIAL-CANCELADO.md`.
 * `showRetention()` abre com as ofertas conferidas na loja e compra de verdade (`enabled: false` desliga). A
 * detecção que decide sozinha quando abrir (e as regras `max_shows`, `min_interval_hours`…) ainda não existe.
 */
export type RetentionConfig = {
    enabled?: boolean;
    segments?: Partial<Record<RetentionSegment, RetentionSegmentConfig>>;
    /** Ofertas por nome (o nome você inventa; o que vale é o `type`). */
    offers?: Record<string, RetentionOfferConfig>;
    /** https; pode ser a mesma imagem enviada à Apple (PNG de 3840 px de largura). Sem ela, o ícone do app. */
    image_url?: string;
    /** Por língua (`pt`, `en`…): ver RetentionTexts. */
    texts?: Record<string, RetentionTexts>;
    /**
     * Formato do modal nas duas plataformas (os valores de RetentionStyle, escritos aqui para o pldev montar a lista).
     * Ausente, inválido ou `sheet` (o valor da fase 1): o padrão de cada uma, `fullscreen` no iOS e `bottomsheet` no
     * Android. Override local: `style` do `showRetention`.
     */
    style?: "bottomsheet" | "fullscreen" | "sheet";
    /** Legado (fase 1): o equivalente novo é `segments.<segmento>.max_shows`. */
    max_shows?: number;
    /** Legado (fase 1): o equivalente novo é `segments.trial_cancelled.reminder_hours_before_end`. */
    reminder_hours?: number;
};

/**
 * Como o app pede a avaliação (`review_type`).
 * - `store-review`: o pedido nativo da loja, direto.
 * - `popup`: o AskForReviewOverlay com a imagem; "Avaliar agora" chama o pedido nativo.
 * - `popup-store`: o AskForReviewOverlay; "Avaliar agora" abre a loja. Android: o card mostra o tutorial animado de como
 *   avaliar na Play (requer `react-native-webview`) e a Play abre na tela inicial, onde o tutorial começa. iOS: a imagem,
 *   e a App Store abre em "Escrever avaliação". Lib anterior à 1.5.10 trata este valor como `dialog`.
 * - `popup-always` / `popup-store-always` (1.5.11): iguais a `popup` / `popup-store`, mas o popup aparece de novo a cada
 *   askForReview (de botão ou de tela) para quem já tocou em "Avaliar agora". Nos outros tipos, desde a 1.5.11, essa
 *   pessoa recebe o pedido nativo da loja (antes, nada). Lib anterior à 1.5.11 trata os `-always` como `dialog`.
 * - `dialog`: o alerta do sistema; "Avaliar agora" chama o pedido nativo.
 */
export type ReviewType = "store-review" | "popup" | "popup-store" | "popup-always" | "popup-store-always" | "dialog";

/**
 * Como o app pede a permissão de notificação (`push_prompt.type`). Em todos menos no `native`, o diálogo do sistema só sai
 * no botão principal: quem toca em "Agora não" não gasta uma das duas vezes que o Android pergunta, nem a única do iPhone,
 * e o convite pode voltar.
 * - `native`: o diálogo do sistema, direto, como sempre foi.
 * - `notification`: um aviso no alto (ou embaixo) com a cara de uma notificação; o resto da tela continua usável.
 * - `bottomsheet`: folha de baixo.
 * - `fullscreen`: tela inteira.
 * - `dialog`: cartão no meio da tela, com imagem ou ícone.
 * - `dialog-text`: só texto, com o desenho do diálogo do sistema (o do Android 13+ no Android, o alerta no iPhone). Texto, cor
 *   e ícone que o app definiu para outro formato não entram nele: valem os que vierem junto do `type`.
 */
export type PushPromptType = "native" | "notification" | "bottomsheet" | "fullscreen" | "dialog" | "dialog-text";

/** Textos do convite numa língua (`push_prompt.texts.<lingua>`). `{app}` vira o nome do app. O que faltar cai nos da lib. */
export type PushPromptTexts = {
    title?: string;
    message?: string;
    button_text?: string;
    not_now_text?: string;
    settings_title?: string;
    settings_message?: string;
    settings_button_text?: string;
};

/** Cores do convite, em hex. */
export type PushPromptColors = {
    /**
     * Fundo do botão principal.
     * @label Botão
     * @default a cor do app (seedColor)
     */
    button?: string;
    /**
     * @label Texto do botão
     * @default branco, ou preto quando o fundo é claro
     */
    button_text?: string;
    /**
     * Fundo da folha, do cartão, da tela ou do aviso.
     * @label Fundo
     * @default branco (escuro no tema escuro)
     */
    background?: string;
    /**
     * @label Título
     * @default preto (branco no tema escuro)
     */
    title?: string;
    /**
     * @label Mensagem
     * @default cinza
     */
    message?: string;
    /**
     * Texto do "Agora não".
     * @label Agora não
     * @default a cor do app (seedColor)
     */
    not_now?: string;
    /**
     * Desenho do sino.
     * @label Sino
     * @default branco, ou preto quando o fundo é claro
     */
    icon?: string;
    /**
     * Círculo atrás do sino.
     * @label Fundo do sino
     * @default a cor do botão
     */
    icon_background?: string;
};

/**
 * Pedido da permissão de notificação (chave `push_prompt` do bloco `utils`). Vale para o pedido da abertura e para o
 * `askForPushPermission()` do app. Sem a chave: o que o app definiu com `setPushPromptDefaults` e, sem isso, o diálogo do
 * sistema, como sempre. Valor desconhecido ou inválido conta como ausente. Regras em utils/push-prompt-config.ts.
 */
export type PushPromptConfig = {
    /**
     * native: o diálogo do sistema, direto. notification: aviso no alto da tela, com a cara de uma notificação. bottomsheet:
     * folha de baixo. fullscreen: tela inteira. dialog: cartão no meio, com imagem ou ícone. dialog-text: só texto, igual ao
     * diálogo do sistema (no iPhone é o próprio alerta dele, enquanto não houver tempo, cor, ícone ou X configurado).
     * @label Formato
     * @default native
     */
    type?: PushPromptType;
    /**
     * entry: toda vez que a pessoa entra no app sem as notificações ligadas, abrindo ou voltando. open: só ao abrir do zero.
     * manual: só quando o app chama. O native é sempre open ou manual (o sistema só pergunta 2 vezes).
     * @label Quando aparece
     * @default entry (native: open; manual se o app desligou o pedido da abertura)
     */
    show_on?: "entry" | "open" | "manual";
    /**
     * false tira o "Agora não". Para não ter saída nenhuma sem passar pelo pedido do sistema, desligue também o "Fecha por
     * fora".
     * @label Tem "Agora não"
     * @default ligado
     */
    not_now_enabled?: boolean;
    /**
     * O "Agora não" some depois destes segundos na tela, contados de quando ele pode ser tocado. 0: fica.
     * @label "Agora não" some depois de (s)
     * @default 5 (dialog-text: 0)
     */
    not_now_hide_seconds?: number;
    /**
     * O "Agora não" só pode ser tocado depois destes segundos, com a contagem no botão, como no pedido de avaliação. Até lá
     * o convite também não fecha por fora.
     * @label "Agora não" só depois de (s)
     * @default 0
     */
    not_now_delay_seconds?: number;
    /**
     * Quantas vezes a pessoa pode tocar em "Agora não". Depois disso o convite aparece sem ele. 0: sem limite.
     * @label Limite de "Agora não"
     * @default 0
     */
    not_now_limit?: number;
    /**
     * Fecha tocando fora, arrastando ou no Voltar do Android.
     * @label Fecha por fora
     * @default ligado
     */
    dismissible?: boolean;
    /**
     * Mostra o X no canto.
     * @label Botão X
     * @default desligado
     */
    close_button?: boolean;
    /**
     * O convite fecha sozinho depois destes segundos. 0: fica até a pessoa responder.
     * @label Fecha sozinho depois de (s)
     * @default 0 (notification: 10)
     */
    auto_hide_seconds?: number;
    /**
     * `{app}` vira o nome do app. Vale para todas as línguas; por língua, use os Textos por língua.
     * @label Título
     * @default o da lib, na língua do aparelho
     */
    title?: string;
    /**
     * @label Mensagem
     * @default a da lib, na língua do aparelho
     */
    message?: string;
    /**
     * @label Botão
     * @default "Ativar notificações" ("Continuar" no iPhone)
     */
    button_text?: string;
    /**
     * @label Texto do "Agora não"
     * @default "Agora não"
     */
    not_now_text?: string;
    /**
     * O título quando o sistema não pergunta mais e só dá para ligar nos ajustes do celular.
     * @label Título (ajustes)
     * @default o mesmo título
     */
    settings_title?: string;
    /**
     * @label Mensagem (ajustes)
     * @default a da lib, na língua do aparelho
     */
    settings_message?: string;
    /**
     * @label Botão (ajustes)
     * @default "Abrir ajustes"
     */
    settings_button_text?: string;
    /**
     * Por língua: {"pt": {"title": "…"}, "en": {"title": "…"}}, com as mesmas chaves dos textos acima. Vence os textos acima.
     * @label Textos por língua
     * @default nenhum
     */
    texts?: Record<string, PushPromptTexts>;
    /**
     * Força a língua dos textos (ex.: "pt"), para app que só tem uma.
     * @label Língua
     * @default a do aparelho
     */
    language?: string;
    /**
     * Não vale no dialog-text, que tem as letras do sistema.
     * @label Tamanho do título
     * @default 22 (fullscreen: 28; notification: 15)
     */
    title_size?: number;
    /**
     * Não vale no dialog-text.
     * @label Tamanho da mensagem
     * @default 16 (notification: 14)
     */
    message_size?: number;
    /**
     * Imagem do alto (https): de ponta a ponta no fullscreen e no dialog, com margem no bottomsheet. O dialog-text e o
     * notification não têm imagem.
     * @label Imagem
     * @default a do app, se ele tiver uma
     */
    image_url?: string;
    /**
     * @label Altura da imagem
     * @default 180 (fullscreen: 260)
     */
    image_height?: number;
    /**
     * cover preenche a faixa e corta o que sobra; contain mostra a imagem inteira.
     * @label Encaixe da imagem
     * @default cover
     */
    image_fit?: "cover" | "contain";
    /**
     * O desenho quando não há imagem: o sino, o ícone do app ou nada.
     * @label Ícone
     * @default bell (notification: app; dialog-text no iPhone: none)
     */
    icon?: "bell" | "app" | "none";
    /**
     * @label Cores
     * @default as do app
     */
    colors?: PushPromptColors;
    /**
     * O que faltar aqui: botão e sino usam a cor de `colors`; fundo, título, mensagem e "Agora não", as do tema escuro.
     * @label Cores no tema escuro
     * @default as do app
     */
    colors_dark?: PushPromptColors;
    /**
     * auto segue o tema do celular.
     * @label Tema
     * @default auto
     */
    theme?: "auto" | "light" | "dark";
    /**
     * Onde fica na tela. notification: top ou bottom. dialog e dialog-text: center, bottom, top ou auto, que é o lugar em que o
     * próprio celular põe o diálogo dele (Xiaomi, embaixo; Android puro e iPhone, no meio).
     * @label Posição
     * @default notification: top; dialog: center; dialog-text: auto
     */
    position?: "auto" | "top" | "center" | "bottom";
    /**
     * stacked: um embaixo do outro. row: lado a lado (com textos curtos; o que não cabe encolhe). Só no bottomsheet, no
     * fullscreen e no dialog.
     * @label Botões
     * @default stacked
     */
    buttons_layout?: "stacked" | "row";
    /**
     * Não vale no fullscreen nem no dialog-text.
     * @label Raio dos cantos
     * @default 28
     */
    corner_radius?: number;
    /**
     * O fundo da folha, do cartão, da tela ou do aviso. none: cor cheia. blur: translúcido, com o que está atrás desfocado.
     * glass: o vidro do iOS (Liquid Glass, iOS 26 em diante; antes dele e no Android, blur). No Android o blur é da tela toda
     * atrás do convite, do Android 12 em diante (antes dele e no aviso, none). A cor de `colors.background` só tinge o efeito
     * quando vem junto dele, e a de `colors.message` também.
     * @label Efeito do fundo
     * @default none (dialog-text no iPhone: glass, como o alerta do sistema)
     */
    background_effect?: "none" | "blur" | "glass";
    /**
     * Quanto o app escurece atrás, de 0 a 1.
     * @label Fundo escuro
     * @default 0.5 (dialog-text: o do diálogo do sistema; com blur ou glass: mais leve)
     */
    overlay_opacity?: number;
    /**
     * Quanto o app fica desfocado atrás do convite, de 0 a 100. No Android, do 12 em diante. O aviso não usa.
     * @label Desfoque atrás
     * @default 0
     */
    overlay_blur?: number;
    /**
     * Espera antes de aparecer, contada de quando seria a vez dele.
     * @label Espera para aparecer (s)
     * @default 0
     */
    show_delay_seconds?: number;
    /**
     * A partir de qual abertura do app ele aparece sozinho. 1: desde a primeira.
     * @label A partir da abertura
     * @default 1
     */
    min_opens?: number;
    /**
     * Tempo mínimo desde a última vez que ele apareceu, sozinho ou chamado pelo app, para aparecer sozinho de novo.
     * @label Intervalo mínimo (h)
     * @default 0
     */
    min_interval_hours?: number;
    /**
     * Quanto tempo fora do app a volta precisa ter para contar como entrada (show_on entry).
     * @label Tempo fora para contar a volta (s)
     * @default 0
     */
    min_away_seconds?: number;
    /**
     * Depois de aparecer estas vezes na vida da instalação (sozinho ou chamado pelo app), não aparece mais sozinho. 0: sem limite.
     * @label Máximo de vezes
     * @default 0
     */
    max_shows?: number;
    /**
     * Só aparece sozinho nestas telas (a rota: "index", "datas"…). Em outra tela, espera a pessoa chegar numa delas. Precisa
     * do RouteTracker montado no app.
     * @label Só nestas telas
     * @default todas
     */
    screens?: string[];
    /**
     * O sistema não pergunta mais (2 recusas no Android, 1 no iPhone). settings: convida a ligar nos ajustes. skip: não
     * aparece.
     * @label Quando o sistema não pergunta mais
     * @default settings
     */
    when_blocked?: "settings" | "skip";
};

/** O que a volta ao app faz com o Remote Config (`resume_config`; regra em utils/resume-config.ts). */
export type ResumeConfig = "off" | "on_leave";

/**
 * Bloco `utils` do Remote Config: o que a lib lê. Fica no parâmetro `settings` (`{utils, screens}`) ou, nos apps que
 * ainda não migraram, no parâmetro `utils`. Ver docs/PLANO-SETTINGS.md.
 *
 * O pldev monta o formulário do Remote Config a partir DESTE tipo, lido com o parser do TypeScript: o tipo e as
 * opções saem do próprio tipo, a dica sai do comentário e as tags dizem o resto — `@section` (grupo do formulário),
 * `@label` (nome na tela), `@default` (o que vale sem a chave, em texto) e `@platform ios|android` (campo que só vale
 * numa plataforma). Campo novo: tipo + comentário com as tags.
 */
export interface RemoteConfigUtilsType {
    /**
     * Liga ou desliga todos os anúncios sem build novo.
     * @section Anúncios
     * @label Anúncios ligados
     * @default ligado em produção
     */
    is_ads_enabled: boolean;
    /**
     * Quantas ações até mostrar um anúncio (quem conta é o app).
     * @section Anúncios
     * @label Ações antes do anúncio
     */
    repeat_ads_count?: number;
    /**
     * Placements que não carregam anúncio.
     * @section Anúncios
     * @label Placements bloqueados
     * @default nenhum
     */
    ad_blocklist?: string[];
    /**
     * Eventos Taichi habilitados: ausente = todos os 60; [] = nenhum. Nomes em docs/ANALYTICS-EVENTS.md.
     * @section Anúncios
     * @label Eventos Taichi
     * @default todos
     */
    taichi_events?: string[];
    /**
     * Guarda um app open pronto e mostra na volta ao app sem esperar a carga: o 1º quando o UMP/ATT termina, com teto de
     * 2 min (na Europa, com o formulário do UMP depois de outro diálogo, no fim do consentimento, como o 1º intersticial:
     * a resposta dele, ou 20 s depois de ele aparecer, e o initialize, sem teto), os outros a cada fechamento. Desligado: carrega na hora da volta.
     * @section Anúncios
     * @label Pré-carga do app open
     * @default desligado
     */
    appopen_preload_enabled?: boolean;
    /**
     * Guarda um intersticial pronto para a próxima chamada: o 1º quando o fluxo de consentimento da abertura termina
     * (UMP e ATT), os outros quando o anterior fecha. Desligado: carrega na hora de mostrar.
     * @section Anúncios
     * @label Pré-carga do intersticial
     * @default desligado
     */
    interstitial_preload_enabled?: boolean;
    /**
     * Idade máxima, em minutos, do app open pronto. Mais velho é descartado e o anúncio carrega de novo.
     * @section Anúncios
     * @label Validade do app open pronto (min)
     * @default 240 (o prazo do Google)
     */
    appopen_preload_max_age_minutes?: number;
    /**
     * Idade máxima, em minutos, do intersticial pronto. Mais velho é descartado e o anúncio carrega de novo.
     * @section Anúncios
     * @label Validade do intersticial pronto (min)
     * @default 60
     */
    interstitial_preload_max_age_minutes?: number;
    /**
     * Segundos sem nova pré-carga depois de um erro de carga (app open e intersticial, cada um com o seu erro).
     * @section Anúncios
     * @label Pausa da pré-carga após erro (s)
     * @default 0
     */
    ad_preload_error_pause_seconds?: number;
    /**
     * Segundos de espera, no máximo, quando o app open ou o intersticial carrega na hora de mostrar. Passou disso, o
     * app segue sem anúncio e o que chegar depois não aparece. 0 = sem limite.
     * @section Anúncios
     * @label Espera máxima do anúncio (s)
     * @default 0 (sem limite)
     */
    ad_load_max_wait_seconds?: number;
    /**
     * App open ao abrir o app do zero, sobre a tela de carregamento, antes de o app aparecer. Com valor, vence a opção
     * appOpenOnLaunch do app (liga ou desliga). Não mostra na 1ª abertura da vida do app nem com UMP ou ATT sem resposta.
     * @section Anúncios
     * @label App open ao abrir o app
     * @default o que o app pediu (desligado)
     */
    appopen_on_launch_enabled?: boolean;
    /**
     * Segundos, no máximo, que o app espera o app open da abertura antes de aparecer. Passou disso, o app abre e o anúncio
     * fica para a próxima volta. Sem anúncio para mostrar, abre na hora. Teto de 10; 0 = não mostra na abertura.
     * @section Anúncios
     * @label Espera do app open da abertura (s)
     * @default 4
     */
    appopen_on_launch_max_wait_seconds?: number;
    /**
     * Tamanho do banner. large: a faixa grande do AdMob, até 20% da altura da tela, entre 50 e 150 pontos. Com valor, vence
     * a prop size do app.
     * @section Anúncios
     * @label Tamanho do banner
     * @default o que o app pediu (standard)
     */
    banner_size?: BannerSize;
    /**
     * Banner que abre grande por cima da tela e a pessoa minimiza na seta. Desligado: banner comum, do mesmo tamanho.
     * @section Anúncios
     * @label Banner que abre grande
     * @default ligado
     */
    banner_collapsible_enabled?: boolean;
    /**
     * Segundos, no mínimo, entre dois pedidos de banner que abre grande, somando todos os banners do app. Dentro do
     * intervalo, o banner sai comum. 0 = sem intervalo.
     * @section Anúncios
     * @label Intervalo do banner que abre grande (s)
     * @default 0 (sem intervalo)
     */
    banner_collapsible_min_interval_seconds?: number;
    /**
     * Anúncio só depois do consentimento da abertura: banner, intersticial, rewarded e app open (e as pré-cargas) esperam
     * a resposta do UMP (se ele negar, a sessão fica sem anúncio) e, no iPhone, a do ATT, para o pedido já sair com o IDFA
     * de quem permitiu. Intersticial e rewarded pedidos antes disso esperam até 10 s; passou (ou o UMP negou), o intersticial
     * segue sem anúncio e o rewarded devolve false (sem recompensa). Só um pedido de cada formato espera e, quando o
     * consentimento chega, segura o formato até o anúncio dele terminar (no máximo 1 min): os que chegam nesse meio
     * seguem na hora, sem anúncio, como depois dos 10 s. Limites de segurança, contados com o app fora
     * do segundo plano: 1 min para o pedido de rede do UMP (o formulário na tela espera a pessoa, sem limite), 1 min depois
     * de o alerta do ATT aparecer e 3 min se o alerta não chegar a sair (inclusive com attDialogOnOpen false e o app sem
     * pedir). Com umpDialogOnOpen false, os anúncios esperam o requestUmpConsent do app, sem limite. Desligado: carregam
     * como antes (o banner já na primeira tela).
     * @section Anúncios
     * @label Anúncio só depois do consentimento
     * @default desligado
     */
    ads_wait_consent_enabled?: boolean;
    /**
     * O que acontece com a config quando a pessoa sai do app e volta. off: nada muda até fechar o app. on_leave: ao sair,
     * a lib busca a config de novo; se mudou, aplica com a pessoa fora e as telas voltam já com a config nova (perdem a
     * rolagem e recarregam os dados). Se ela voltar antes de a busca terminar, nada muda na frente dela: vale na próxima
     * saída. No Android precisa do react-native-applifecycle no app.
     * @section Remote Config
     * @label Atualizar a config ao sair do app
     * @default off
     */
    resume_config?: ResumeConfig;
    /**
     * A tela de debug, que abre com 5 toques na versão do app e a senha. Desligada, os toques não fazem nada.
     * @section Remote Config
     * @label Tela de debug
     * @default ligada
     */
    debug_screen_enabled?: boolean;
    /**
     * Troca a senha da tela de debug: md5("expo-utils:" + senha), em 32 caracteres. Nunca a senha escrita.
     * @section Remote Config
     * @label Senha da tela de debug (md5)
     * @default a senha padrão da lib
     */
    debug_screen_password_md5?: string;
    /**
     * Abaixo desta versão o app pede para atualizar.
     * @section Loja e versão
     * @label Versão mínima
     * @default 1.0
     */
    min_version: number;
    /**
     * ID numérico da App Store. Usado quando a busca pelo bundle ID falha.
     * @section Loja e versão
     * @label ID da App Store
     * @platform ios
     */
    ios_app_id: string;
    /**
     * Versão na App Store para a trava de anúncios por versão (Utils.disableAdsIfBuildIsNewerThanStore). Vale a
     * maior entre ela e a versão lida da loja: serve quando a busca falha, quando o app ainda não aparece na loja
     * e, desde a 1.5.12, por cima da leitura.
     * @section Loja e versão
     * @label Versão na App Store
     * @default lida da loja
     * @platform ios
     */
    ios_store_version?: string;
    /**
     * Versão no Google Play para a trava de anúncios por versão (Utils.disableAdsIfBuildIsNewerThanStore). Vale a
     * maior entre ela e a versão lida da página do Play: serve quando a leitura falha, quando a página não traz
     * versão ("Varia de acordo com o dispositivo") e, desde a 1.5.12, no lançamento gradual (a página segue na
     * versão antiga até os 100%).
     * @section Loja e versão
     * @label Versão no Google Play
     * @default lida da loja
     * @platform android
     */
    android_store_version?: string;
    /**
     * Como o app pede a avaliação: `store-review` (nativo direto), `popup` (card; o botão chama o nativo),
     * `popup-store` (card; o botão abre a loja, com o tutorial da Play no Android; 1.5.10+), `popup-always` /
     * `popup-store-always` (os mesmos, com o popup de novo a cada pedido para quem já avaliou; 1.5.11+) ou
     * `dialog` (alerta do sistema). Detalhes em `ReviewType`.
     * @section Avaliação
     * @label Tipo
     * @default store-review
     */
    review_type?: ReviewType;
    /**
     * ms até habilitar "Agora não" no AskForReviewOverlay (prop `delay`).
     * @section Avaliação
     * @label Espera do "Agora não" (ms)
     * @default 0
     */
    review_type_delay?: number;
    /**
     * ms antes do review aparecer (askForReview). Override local: 3º arg `showDelay`.
     * @section Avaliação
     * @label Espera para abrir (ms)
     * @default 0
     */
    review_show_delay?: number;
    /**
     * Layout do AskForReviewOverlay, trocável sem release. Override local: prop `variant`.
     * Ausente ou inválido cai em `bottomsheet` (o layout histórico).
     * @section Avaliação
     * @label Layout
     * @default bottomsheet
     */
    review_style?: ReviewStyle;
    /**
     * HTML completo substituindo o tutorial embutido (o do `review_type` `popup-store`/`popup-store-always` no Android). Serve para
     * corrigir um redesenho da Play Store sem release — o app usa este valor se presente.
     * @section Avaliação
     * @label HTML do tutorial
     * @default o embutido na lib
     * @platform android
     */
    review_tutorial_html?: string;
    /**
     * Pedido da permissão de notificação: o diálogo do sistema ou um convite do app antes dele, com textos, imagem, cores,
     * "Agora não" e quando aparece. Ver PushPromptConfig.
     * @section Notificações
     * @label Pedido de notificação
     * @default o diálogo do sistema na abertura
     */
    push_prompt?: PushPromptConfig;
    /**
     * Anúncio de outro app: bottom-sheet, card, banner, tela cheia ou notificação.
     * @section Promo
     * @label Promocional
     * @default nenhum
     */
    promotional?: PromotionalConfig;
    /**
     * Mesmo formato do `promotional`, nome antigo: só vale quando não há `promotional`.
     * @section Promo
     * @label Modal do app
     * @default nenhum
     */
    appmodal?: PromotionalConfig;
    /**
     * Ligado: assinatura ativa conta como Premium mesmo cancelada, e qualquer entitlement ativo também.
     * @section Assinatura
     * @label Premium com trial cancelado
     * @default desligado
     */
    is_opted_out_trial_enabled?: boolean;
    /**
     * Retenção (trial cancelado, falha de pagamento, vencido…). Ausente = desligado. Ver RetentionConfig.
     * @section Assinatura
     * @label Retenção
     * @default desligado
     */
    retention?: RetentionConfig;
    /**
     * Geo por IP (país/estado/cidade como atributos do customer no RevenueCat). `false` desliga sem build novo.
     * Ver `utils/geo.ts`.
     * @section Rastreamento
     * @label Geo por IP
     * @default ligado
     */
    geo_lookup_enabled?: boolean;
    /**
     * Endpoint PRÓPRIO de geo (https), tentado antes dos provedores gratuitos embutidos.
     * Contrato da resposta: `{country, region, regionCode, city}` (ex.: Cloudflare Worker
     * devolvendo `request.cf`).
     * @section Rastreamento
     * @label Endpoint de geo
     * @default provedores gratuitos
     */
    geo_lookup_url?: string;
    /**
     * Chave de decriptação do install referrer da Meta (hex de 64 chars). Ver `AppStrings.metaInstallReferrerKey`.
     * @section Rastreamento
     * @label Chave do referrer da Meta
     * @default a do AppStrings
     * @platform android
     */
    meta_install_referrer_key?: string;
    /**
     * Endpoint do link-in-bio (casa o install com a visita na web). Vazio = desligado.
     * @section Rastreamento
     * @label Link-in-bio
     * @default desligado
     */
    trends_tracking_url?: string;
    /**
     * Projeto do Microsoft Clarity.
     * @section Rastreamento
     * @label Microsoft Clarity
     * @default desligado
     */
    clarity_id?: string;
    /**
     * SDK de eventos do TikTok.
     * @section Rastreamento
     * @label TikTok Ads
     * @default desligado
     */
    tiktokads?: {token: string; appid: string; tkappid: string; isdebug: boolean};
    /**
     * Valor livre que volta no evento `cfg_integrity` como `remote_hash`, para conferir qual config chegou.
     * @section Diagnóstico
     * @label Marca da config
     */
    hash?: string;
}

/**
 * Config do cross-promo de portfólio (card que anuncia outro app da casa).
 * Lida de `remoteConfigScreens.cross_promo` — ver `CrossPromoCard`.
 */
export type CrossPromoConfig = {
    enabled?: boolean;
    title?: string;
    app_name?: string;
    subtitle?: string;
    icon_url?: string;
    cta?: string;
    url?: string;
    ios_url?: string;
    android_url?: string;
    screens?: string[];
};

/**
 * Bloco `screens` do Remote Config (features/telas configuráveis do app), no parâmetro `settings` ou, nos apps que
 * ainda não migraram, no parâmetro `screens`. Sem tipo fixo: o pldev monta o formulário a partir dos valores.
 *
 * `cross_promo` é OBRIGATÓRIO: todo app do portfólio deve ter cross-promo
 * implementado em algum lugar (home, resultado, histórico, settings…). O type
 * força a presença da config; apps que montarem o objeto na mão sem a key
 * quebram no typecheck — é a enforcement da regra de portfólio.
 */
export interface RemoteConfigScreensType {
    cross_promo: CrossPromoConfig;
    [key: string]: any;
}

/**
 * Valor do parâmetro `settings` do Remote Config (um por plataforma): os dois blocos num valor só. A lib lê e expõe
 * `remoteConfigUtils` (bloco utils), `remoteConfigScreens` (bloco screens) e `remoteConfigs` (os dois juntos).
 * Sem os blocos, a lib ignora o `settings` e lê os parâmetros `utils` + `screens`. Ver `utils/settings.ts`.
 */
export interface RemoteConfigSettingsType {
    utils: Partial<RemoteConfigUtilsType> & {[key: string]: any};
    screens: {[key: string]: any};
}

/**
 * Augmentação global injetada pela própria lib. Como este arquivo é importado em toda a cadeia
 * que usa o expo-utils (Utils -> ./types, o template, o index), o TypeScript carrega esta
 * declaração automaticamente no projeto que instala o pacote — o dev NÃO precisa criar nenhum
 * global.d.ts. Pode acessar via `global.X` ou `globalThis.X` (em runtime são o mesmo objeto).
 */
declare global {
    // Tipa o NOME `global` (Expo/RN não declara por padrão). É idêntico ao @types/node moderno
    // (typeof globalThis), então faz merge sem conflito em apps que já tenham @types/node.
    // eslint-disable-next-line no-var
    var global: typeof globalThis;
    var remoteConfigUtils: RemoteConfigUtilsType;
    // Os dois blocos juntos (utils + screens; em conflito vale o utils), setado pelo setupGlobalConfigs, como era
    // antes de fevereiro de 2026. Até a 1.4 era apelido do remoteConfigUtils: o store gate e apps legados leem e
    // escrevem por ele.
    var remoteConfigs: RemoteConfigUtilsType & RemoteConfigScreensType;
    var remoteConfigScreens: RemoteConfigScreensType;
    var isAdsEnabled: boolean;
    // Setada (true) pelo gate fail-closed de versão da loja (Utils.disableAdsIfBuildIsNewerThanStore)
    // quando ele bloqueia os ads. Flag própria do gate — o prepare() não encosta nela; apps podem
    // ler p/ ex. esconder o espaço reservado do banner.
    var adsDisabledByStoreGate: boolean | undefined;
    var adUnits: any;
}
