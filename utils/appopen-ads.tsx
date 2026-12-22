import {AppState, Platform} from "react-native";
import {AppOpenAd, AdEventType, SDK_VERSION} from "react-native-google-mobile-ads";
import {generatePlacementId, isAdTypeBlocked, isPlacementBlocked} from "./AdPlacementTracker";
import {expoUtilsLog, expoUtilsWarn, hasFormAfterOthers, isAdsConsentReady, isAttPending, waitAttFlowDone, whenAdsConsentReady, whenConsentFlowDone} from "./Utils";
import {PremiumUtils} from "./PremiumUtils";
import {logAdRevenue} from "./ad-revenue";
import {addAppLifecycleListener} from "./app-lifecycle";
import {createAdPreloader, isPastMaxWait, readAdPreloadSettings} from "./ad-preload";
import {isAppOpenHeld, noteFullscreenAdClosed} from "./fullscreen-guard";
import {TIMED_OUT, withActiveLimit} from "./permission-gate";

let canShowAppOpenAgain = true;
let listenerRegistered = false;
// O unitId do setupAppOpenListener, para o isAppOpenOnScreen.
let listenerUnitId: string | undefined;
const appState = {current: "active"};
// Reserva da pré-carga (`appopen_preload_enabled`, desligada por padrão): um app open pronto para a próxima volta.
const preloader = createAdPreloader("appopen", (unitId) => AppOpenAd.createForAdRequest(unitId));

// O app open da vez, de quando a lib decide mostrar até ele fechar ou ela desistir. Só serve à leitura do app
// (isAppOpenOnScreen): quem impede um 2º app open é o canShowAppOpenAgain, como sempre. Cada fase tem um prazo, conferido
// pela hora, para um evento que o nativo não mandou não prender a leitura em `true`.
const LOADING_LIMIT_MS = 60_000; // carregando sem `ad_load_max_wait_seconds`
const NOT_OPENED_LIMIT_MS = 5_000; // mandou mostrar e ele não abriu
const ON_SCREEN_LIMIT_MS = 3 * 60_000; // na tela
const NEVER_CLOSED_LIMIT_MS = 10 * 60_000; // aberto sem o aviso de que fechou (isAppOpenUp)
let showing: {since: number; limitMs: number; opened: boolean} | null = null;
const markShowing = (limitMs: number, opened = false) => {
    showing = {since: Date.now(), limitMs, opened};
};

// Sem anúncio desta vez: o próximo pode sair já.
const giveUp = () => {
    canShowAppOpenAgain = true;
    showing = null;
};
// Fechou: o próximo só depois de 10 s.
const onAdClosed = () => {
    noteFullscreenAdClosed();
    showing = null;
    setTimeout(() => {
        canShowAppOpenAgain = true;
    }, 10 * 1000);
};

// Pré-carga com as checagens da exibição que não dependem do placement: ads desligados, unitId, bloqueio do tipo
// (`appopen` ou `*` no ad_blocklist) e premium. Bloqueio por página ou placement é conferido na volta, como sempre.
const preloadAppOpen = async (adUnitId?: string) => {
    try {
        if (!preloader.wants()) return;
        if (!(global as any).isAdsEnabled) return;
        const unitId = adUnitId ?? (global as any).adUnits?.appOpen;
        if (!unitId || isAdTypeBlocked("appopen")) return;
        if (await PremiumUtils.getIsPremiumStatus()) return;
        preloader.preload(unitId);
    } catch (e) {
        expoUtilsWarn("preloadAppOpen:", e);
    }
};

type AppOpenEvents = {onOpened?: () => void; onClosed?: () => void; onEnd?: () => void};

// Mostra um app open já carregado. Placement e PAID são os de quem mostra, nunca os da pré-carga. `onEnd`: fechou ou a
// exibição falhou.
const presentAppOpen = (appOpenAd: AppOpenAd, placementId: string, {onOpened, onClosed, onEnd}: AppOpenEvents) => {
    const onFailed = () => {
        giveUp();
        onEnd?.();
    };
    markShowing(NOT_OPENED_LIMIT_MS);
    appOpenAd.addAdEventListener(AdEventType.OPENED, () => {
        markShowing(ON_SCREEN_LIMIT_MS, true);
        onOpened?.();
    });
    appOpenAd.addAdEventListener(AdEventType.CLOSED, () => {
        onAdClosed();
        onClosed?.();
        onEnd?.();
    });
    appOpenAd.addAdEventListener(AdEventType.ERROR, onFailed);
    // ILRD: receita da impressão (valor/moeda/precisão) — ver utils/ad-revenue.ts.
    appOpenAd.addAdEventListener(AdEventType.PAID, (e) => {
        logAdRevenue("appopen", placementId, e, appOpenAd);
    });
    try {
        appOpenAd.show().catch(onFailed);
    } catch {
        onFailed();
    }
};

export const setupAppOpenListener = (adUnitId?: string) => {
    // Registro único: remount do layout (StrictMode/dev) não pode duplicar o listener global —
    // dois listeners passavam juntos pela janela async e dobravam o app-open.
    if (listenerRegistered) return;
    listenerRegistered = true;
    listenerUnitId = adUnitId;
    // Volta ao app: no Android com o react-native-applifecycle, o ProcessLifecycleOwner (fechar diálogo de permissão,
    // intersticial, compra ou compartilhamento não conta); sem ele, ou no iOS, o AppState. Ver utils/app-lifecycle.ts.
    const source = addAppLifecycleListener((nextAppState) => {
        (async () => {
            try {
                if (!(global as any).isAdsEnabled) return;

                const unitId = adUnitId ?? (global as any).adUnits?.appOpen;
                if (!unitId) return;

                if (!(canShowAppOpenAgain && appState.current === "background" && nextAppState === "active")) return;
                // O ATT ainda vai pedir (UMP rodando antes dele, ou nova tentativa do portão em utils/permission-gate.ts): o
                // app open não sai junto. Com ads_wait_consent_enabled, também não antes do UMP e da resposta do ATT.
                if (isAttPending() || !isAdsConsentReady()) {
                    expoUtilsLog("[expo-utils] AppOpen: ATT pendente nesta volta — sem anúncio.");
                    return;
                }
                // Intersticial, rewarded ou compra na tela, ou fechado há menos de 10 s (utils/fullscreen-guard.ts): dois
                // anúncios seguidos, ou um por cima do outro.
                if (isAppOpenHeld()) {
                    expoUtilsLog("[expo-utils] AppOpen: outra tela cheia aberta ou recém-fechada — sem anúncio.");
                    return;
                }
                // Fecha a janela ANTES de qualquer await — transições rápidas não disparam 2 loads.
                canShowAppOpenAgain = false;
                markShowing(LOADING_LIMIT_MS);

                // Premium unificado (DEV: @isPremium; produção: RevenueCat) — consultado só
                // quando um ad realmente iria aparecer (bg→active), não em toda transição.
                if (await PremiumUtils.getIsPremiumStatus()) {
                    giveUp();
                    return;
                }

                const placementId = generatePlacementId("appopen");
                if (isPlacementBlocked(placementId)) {
                    expoUtilsLog(`[expo-utils] AppOpen blocked: ${placementId}`);
                    giveUp();
                    return;
                }
                // Outra tela cheia abriu enquanto o premium respondia.
                if (isAppOpenHeld()) {
                    giveUp();
                    return;
                }
                const events: AppOpenEvents = {
                    // Pré-carga ligada: já prepara o da próxima volta.
                    onClosed: () => void preloadAppOpen(adUnitId),
                };

                // Pré-carga ligada: o pronto (mesmo unitId, dentro da idade) aparece na hora.
                const ready = preloader.take(unitId);
                if (ready) {
                    presentAppOpen(ready, placementId, events);
                    return;
                }

                // Sem pronto: carrega agora e mostra quando carregar, como sempre. Com `ad_load_max_wait_seconds`, o
                // que carregar depois do limite não aparece (conferido pela hora no LOADED, sem timer).
                const {maxWaitMs} = readAdPreloadSettings("appopen");
                const startedAt = Date.now();
                if (maxWaitMs > 0) markShowing(maxWaitMs);
                const appOpenAd = AppOpenAd.createForAdRequest(unitId);
                const offs = [
                    appOpenAd.addAdEventListener(AdEventType.LOADED, () => {
                        offs.forEach((off) => off());
                        const late = isPastMaxWait(startedAt, Date.now(), maxWaitMs);
                        if (late || isAppOpenHeld()) {
                            expoUtilsLog(`[expo-utils] AppOpen carregou ${late ? "depois da espera máxima" : "com outra tela cheia aberta"} — não aparece.`);
                            preloader.adopt(appOpenAd, unitId);
                            giveUp();
                            return;
                        }
                        presentAppOpen(appOpenAd, placementId, events);
                    }),
                    appOpenAd.addAdEventListener(AdEventType.ERROR, () => {
                        offs.forEach((off) => off());
                        preloader.noteLoadError();
                        giveUp();
                    }),
                ];
                appOpenAd.load();
            } catch (e) {
                // getCustomerInfo pode rejeitar mesmo configurado (1º launch offline, RC fora
                // do ar) — sem este catch o listener morria em unhandled rejection ANTES de
                // atualizar appState.current e o rastreamento bg→active corrompia.
                giveUp();
                expoUtilsWarn("setupAppOpenListener:", e);
            } finally {
                appState.current = nextAppState;
            }
        })();
    });
    expoUtilsLog(`[expo-utils] AppOpen trigger: ${source}`);
    // Pré-carga ligada: o 1º app open carrega quando o fluxo de UMP/ATT da lib termina, para o pedido não sair antes
    // do consentimento. O teto padrão de 15 s (o do promo) passaria com o formulário do UMP ainda aberto; o de 2 min vale
    // quando o fluxo demora mais que isso (layout sem handleReady, initialize preso). Com o formulário do UMP depois de
    // outro diálogo (dialogOrder), a vez dele pode passar de 2 min: aí o 1º espera o fim do consentimento (a resposta dele,
    // ou 20 s depois de ele aparecer, e o initialize), sem teto, como o 1º intersticial.
    if (readAdPreloadSettings("appopen").enabled)
        void waitAttFlowDone(2 * 60_000)
            .then(() => (hasFormAfterOthers() ? whenConsentFlowDone().then(() => whenAdsConsentReady()) : whenAdsConsentReady()))
            .then(() => preloadAppOpen(adUnitId));
};

// ─── App open na abertura (`appOpenOnLaunch` no prepare ou `appopen_on_launch_enabled` no Remote Config; desligado por padrão) ───
//
// Regra do AdMob para app open na abertura: só sobre a tela de carregamento. Quem já está vendo o app não pode ter a tela
// coberta. Por isso o Utils.prepare só libera o app (setAppIsReady) depois que o anúncio fecha, falha ou passa da espera
// máxima, e o que carrega depois dela fica para a próxima volta ao app. Os diálogos da abertura (UMP, ATT, notificação),
// a promoção e a avaliação só começam com o app liberado: nunca saem junto.

/** Fixo: na abertura ainda não há tela. No ad_blocklist casa com `launch_appopen`, `launch`, `appopen` e `*`. */
const LAUNCH_PLACEMENT = "launch_appopen_1";
/**
 * Espera máxima padrão. O exemplo oficial do Google segura a tela de carregamento por 5 s; 4 s porque aqui o boot (Remote
 * Config, loja, RevenueCat) já passou antes. Sem anúncio para mostrar, o app abre na hora, sem esperar o resto.
 */
const LAUNCH_WAIT_SECONDS = 4;
/** Teto da chave `appopen_on_launch_max_wait_seconds`: valor errado no Remote Config não prende ninguém no carregamento. */
const LAUNCH_WAIT_MAX_SECONDS = 10;
/** Android: o app voltou à frente e o aviso de que o anúncio fechou não veio. */
const BACK_LIMIT_MS = 3_000;
/** Sem o boot da lib (ninguém chamou o prepare), o whenLaunchAppOpenSettled responde depois disto. */
const NO_LAUNCH_LIMIT_MS = 30_000;

let launchStarted = false;
let launchSettled = false;
let settleLaunch: () => void = () => {};
const launchDone = new Promise<void>((resolve) => {
    settleLaunch = () => {
        launchSettled = true;
        resolve();
    };
});

const readLaunchWaitMs = (seconds: unknown): number => {
    const valid = typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0;
    return Math.min(valid ? (seconds as number) : LAUNCH_WAIT_SECONDS, LAUNCH_WAIT_MAX_SECONDS) * 1000;
};

// iPhone com a react-native-google-mobile-ads anterior à 17.3.0: o aviso de que o anúncio fechou podia não chegar ao JS
// (issue 880 de lá), e o app ficaria preso no carregamento.
const canLoseClosedEvent = (): boolean => {
    if (Platform.OS !== "ios") return false;
    const [major, minor] = String(SDK_VERSION).split(".").map(Number);
    return major < 17 || (major === 17 && minor < 3);
};

type LaunchAppOpen = {
    /** Opção `appOpenOnLaunch` do prepare. O Remote Config, quando tem valor, vence. */
    enabled: boolean;
    /** O consentimento (UMP e, no iPhone, ATT) já foi respondido numa abertura anterior: nenhum diálogo pendente. */
    consentKnown: () => Promise<boolean>;
    /** O initialize do SDK de anúncios, um só por sessão. */
    initialize: () => Promise<unknown>;
};

// Premium, consentimento, initialize e carga, um depois do outro. null: sem anúncio agora. `halfWait`: metade da espera máxima.
const loadLaunchAppOpen = async (
    unitId: string,
    isLate: () => boolean,
    halfWait: Promise<void>,
    {consentKnown, initialize}: LaunchAppOpen,
): Promise<AppOpenAd | null> => {
    if (await PremiumUtils.getIsPremiumStatus()) return null;
    if (!(await consentKnown())) {
        expoUtilsLog("[expo-utils] AppOpen na abertura: consentimento ou ATT ainda sem resposta — sem anúncio.");
        return null;
    }
    if (isLate()) return null;
    // Com mediação, o Google manda esperar o initialize antes de pedir anúncio, e ele só termina com a rede mais lenta: uma
    // só podia gastar a espera toda e a abertura ficava sem anúncio. Passada a metade dela, pede com as que já subiram.
    await Promise.race([initialize(), halfWait]);
    if (isLate()) return null;
    return new Promise<AppOpenAd | null>((resolve) => {
        preloader.load(
            unitId,
            (ad) => {
                if (!isLate()) return resolve(ad);
                expoUtilsLog("[expo-utils] AppOpen na abertura carregou depois da espera máxima — fica para a próxima volta.");
                preloader.keep(ad, unitId);
                resolve(null);
            },
            () => resolve(null),
        );
    });
};

// No Android o anúncio é outra Activity: o app sai de `active`, e voltar quer dizer que ele já saiu da tela, mesmo sem o aviso
// (a pessoa sai com ele aberto e volta pelo ícone do app). No iPhone o app volta de outro app com o anúncio ainda na tela.
const watchReturnFromAd = () => {
    let left = false;
    let onReturned: () => void = () => {};
    const returned = new Promise<void>((resolve) => (onReturned = resolve));
    const subscription = AppState.addEventListener("change", (state) => {
        if (state !== "active") left = true;
        else if (left && Platform.OS === "android") onReturned();
    });
    return {returned, stop: () => subscription.remove()};
};

const runLaunchAppOpen = async (unitId: string, maxWaitMs: number, launch: LaunchAppOpen): Promise<void> => {
    canShowAppOpenAgain = false;
    markShowing(maxWaitMs);
    const startedAt = Date.now();
    let gaveUp = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<null>((resolve) => {
        timer = setTimeout(() => {
            gaveUp = true;
            resolve(null);
        }, maxWaitMs);
    });
    const halfWait = new Promise<void>((resolve) => setTimeout(resolve, maxWaitMs / 2));
    // A hora também é conferida: com a Activity pausada o Android suspende o timer.
    const isLate = () => gaveUp || isPastMaxWait(startedAt, Date.now(), maxWaitMs);
    const ad = await Promise.race([loadLaunchAppOpen(unitId, isLate, halfWait, launch), limit]);
    clearTimeout(timer);
    if (!ad) return giveUp();
    // A pessoa saiu durante a carga, ou o app já pôs um diálogo ou outra tela cheia na frente: fica para a próxima volta.
    if (AppState.currentState !== "active" || isAttPending() || isAppOpenHeld()) {
        preloader.keep(ad, unitId);
        return giveUp();
    }

    let onOpened: () => void = () => {};
    let onEnd: () => void = () => {};
    const opened = new Promise<void>((resolve) => (onOpened = resolve));
    const ended = new Promise<void>((resolve) => (onEnd = resolve));
    const back = watchReturnFromAd();
    presentAppOpen(ad, LAUNCH_PLACEMENT, {onOpened, onEnd});
    // O app está preso no carregamento até o fim do anúncio: se o nativo não avisar que ele abriu ou fechou, libera. Os
    // limites só correm com o app ativo.
    const end = await Promise.race([
        withActiveLimit(AppState, Promise.race([opened, ended]), NOT_OPENED_LIMIT_MS).then((appeared) =>
            appeared === TIMED_OUT ? TIMED_OUT : withActiveLimit(AppState, ended, ON_SCREEN_LIMIT_MS),
        ),
        back.returned.then(() => withActiveLimit(AppState, ended, BACK_LIMIT_MS)),
    ]);
    back.stop();
    onEnd(); // sem o aviso do nativo, encerra também o limite que ainda corria
    if (end === TIMED_OUT) {
        expoUtilsWarn("AppOpen na abertura: o SDK não avisou o fim do anúncio — app liberado.");
        onAdClosed();
    }
};

/**
 * Uso interno do Utils.prepare, logo depois do boot e antes do setAppIsReady. null: não há app open nesta abertura
 * (desligado, anúncios desligados, bloqueado…), decidido na hora, e o boot segue como sempre. Senão, a promessa do fim dele;
 * nunca rejeita e nunca passa da espera máxima sem anúncio na tela.
 */
export const startLaunchAppOpen = (launch: LaunchAppOpen): Promise<void> | null => {
    const skip = (reason: string): null => {
        expoUtilsLog(`[expo-utils] AppOpen na abertura: ${reason} — sem anúncio.`);
        settleLaunch();
        return null;
    };
    try {
        const config = (global as any).remoteConfigUtils;
        const remote = config?.appopen_on_launch_enabled;
        if (!(typeof remote === "boolean" ? remote : launch.enabled)) {
            settleLaunch();
            return null;
        }
        // O whenLaunchAppOpenSettled já respondeu que não vinha (30 s sem o boot terminar).
        if (launchSettled) return null;
        const unitId = (global as any).adUnits?.appOpen;
        const maxWaitMs = readLaunchWaitMs(config?.appopen_on_launch_max_wait_seconds);
        // `isAdsEnabled` já traz o Remote Config e a trava por versão da loja.
        if (!(global as any).isAdsEnabled) return skip("anúncios desligados");
        if (!unitId) return skip("sem unitId (adUnits.appOpen)");
        if (isPlacementBlocked(LAUNCH_PLACEMENT)) return skip("bloqueado no ad_blocklist");
        if (maxWaitMs === 0) return skip("espera máxima 0");
        if (AppState.currentState === "background") return skip("app aberto em segundo plano");
        if (canLoseClosedEvent()) {
            expoUtilsWarn("appOpenOnLaunch: no iPhone precisa da react-native-google-mobile-ads 17.3.0 ou mais nova. Fica desligado.");
            return skip(`SDK ${SDK_VERSION}`);
        }
        launchStarted = true;
        void runLaunchAppOpen(unitId, maxWaitMs, launch)
            .catch((e) => {
                giveUp();
                expoUtilsWarn("appOpenOnLaunch:", e);
            })
            .then(settleLaunch);
        return launchDone;
    } catch (e) {
        expoUtilsWarn("startLaunchAppOpen:", e);
        settleLaunch();
        return null;
    }
};

// ─── Leituras para o app não abrir uma folha ou um diálogo dele junto com o anúncio ───

/** Uso interno (utils/push-prompt.ts): um app open abriu e ainda não avisou que fechou. Carregando, não conta. */
export const isAppOpenUp = (): boolean => {
    const age = showing?.opened ? Date.now() - showing.since : -1;
    return age >= 0 && age < NEVER_CLOSED_LIMIT_MS;
};

/**
 * Há um app open na tela ou a caminho dela: `true` de quando a lib decide mostrar (na abertura ou na volta ao app, com ele
 * ainda carregando) até ele fechar ou ela desistir. Síncrona e sem efeito. Na volta, pode ser `true` por um instante e virar
 * `false` sem anúncio (premium, sem anúncio para mostrar): pergunte de novo depois.
 *
 * @example if (!isAppOpenOnScreen()) abrirPergunta();
 */
export const isAppOpenOnScreen = (): boolean => {
    if (showing) {
        const age = Date.now() - showing.since;
        return age >= 0 && age < showing.limitMs;
    }
    // A pessoa acabou de voltar e o gatilho da lib ainda não rodou: o ouvinte do AppState do app pode vir antes do dela.
    return (
        listenerRegistered &&
        appState.current === "background" &&
        AppState.currentState === "active" &&
        canShowAppOpenAgain &&
        !!(global as any).isAdsEnabled &&
        !!(listenerUnitId ?? (global as any).adUnits?.appOpen) &&
        !isAttPending() &&
        isAdsConsentReady() &&
        !isAppOpenHeld()
    );
};

/**
 * Resolve quando o app open da abertura fechou ou quando é certo que ele não vem (desligado, sem anúncio, espera máxima,
 * premium, trava da loja, consentimento). Depois dela, nesta sessão só sai app open na volta ao app. Nunca rejeita nem fica
 * pendurada: sem o Utils.prepare, resolve em 30 s.
 *
 * @example whenLaunchAppOpenSettled().then(abrirPergunta);
 */
export const whenLaunchAppOpenSettled = (): Promise<void> => {
    if (!launchStarted && !launchSettled) {
        setTimeout(() => {
            if (!launchStarted) settleLaunch();
        }, NO_LAUNCH_LIMIT_MS);
    }
    return launchDone;
};
