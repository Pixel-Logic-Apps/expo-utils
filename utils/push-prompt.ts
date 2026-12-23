// O convite para ligar as notificações: quando aparece, o que o botão faz e o que vai para o Analytics. O formato e as opções
// saem do Remote Config (`push_prompt`; regras em utils/push-prompt-config.ts) e quem desenha é o utils/push-prompt-modal.tsx,
// num slot que o AskForReviewOverlay já monta: app nenhum ganha linha nova.
//
// Como o pedido de avaliação: o app chama uma função só (`askForPushPermission`), e o `type` decide entre o diálogo do sistema
// (`native`) e o convite. No convite, o diálogo do sistema só sai no botão: quem toca em "Agora não" não gasta uma das vezes
// que o sistema pergunta. Quando ele não pergunta mais, o botão abre os ajustes do celular.
//
// Nenhum anúncio espera pelo convite: é ele que espera a vez, depois do anúncio da entrada.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import {AppState, Image, Linking, Platform, type ImageSourcePropType} from "react-native";
import {getCurrentRoute, onRouteChange} from "./AdPlacementTracker";
import type {AnalyticsParams} from "./analytics";
import {leftThroughApp, noteAppExit, watchAppExit, watchLinking} from "./app-exit";
import {addAppLifecycleListener} from "./app-lifecycle";
import {isAppOpenOnScreen, isAppOpenUp} from "./appopen-ads";
import {isFullscreenAdPending, isFullscreenOpen, isOverlayOpen} from "./fullscreen-guard";
import {isNativeAlertOpen} from "./native-alert";
import {waitForActive, withActiveLimit} from "./permission-gate";
import {logPushPrompt, markPushPromptEntry, setPushPromptOpenCount} from "./push-prompt-analytics";
import {
    canShowByItself,
    currentPushPrompt,
    EMPTY_HISTORY,
    hasNotNow,
    onPushPromptTurnedOn,
    openingPushAsker,
    pushPromptTurn,
    setPushPromptHosted,
    settlePushPromptOpening,
    storePushPromptDefaults,
    type PushPromptHistory,
    type PushPromptSettings,
} from "./push-prompt-config";
import {androidAsksForPush, getPushPermission, isPushGranted, type PushPermission} from "./push-status";
import {RetentionEvents} from "./retention-events";
import type {PushPromptConfig} from "./types";
import Utils, {askPushFromPrompt, expoUtilsWarn, isOpeningDialogAhead, whenOpeningPushAnswered} from "./Utils";

/** De onde veio o convite: a abertura do app, a volta a ele, uma chamada do app ou a pré-visualização. */
export type PushPromptOrigin = "open" | "entry" | "app" | "preview";

/**
 * Como a pessoa saiu do convite: `accept` (botão principal; no `notification`, também o toque no aviso), `not_now`, `close` (o
 * X), `backdrop` (toque fora), `back` (Voltar do Android), `swipe` (arrastou), `timer` (fechou sozinho) ou `app`
 * (`hidePushPrompt`).
 */
export type PushPromptExit = "accept" | "not_now" | "close" | "backdrop" | "back" | "swipe" | "timer" | "app";

/**
 * O fim do pedido: `granted` (ligou agora), `already_granted`, `denied` (recusou no diálogo do sistema), `blocked` (o sistema
 * não pergunta mais e a pessoa não ligou nos ajustes), `not_now` ("Agora não"), `dismissed` (fechou de outro jeito) ou
 * `error`.
 */
export type PushPromptResult = "granted" | "already_granted" | "denied" | "blocked" | "not_now" | "dismissed" | "error";

export interface PushPromptRequest {
    id: number;
    settings: PushPromptSettings;
    /** `can_ask`: o botão mostra o diálogo do sistema; `blocked`: abre os ajustes. */
    permission: Exclude<PushPermission, "granted">;
    origin: PushPromptOrigin;
    /** O lugar do app que chamou (`askForPushPermission({placement})`). */
    placement?: string;
    /** Imagem do app (require). A do Remote Config vence. */
    image?: ImageSourcePropType;
    /** Força a língua do texto (pré-visualização). */
    locale?: string;
    hasNotNow: boolean;
    /** Quantas vezes o convite já apareceu neste aparelho, com esta. */
    showCount: number;
    /** `Date.now()` de quando apareceu; 0 antes disso. A tela refeita (letra do celular, Android que recriou a tela) continua daí. */
    shownAt: number;
}

export interface AskForPushOptions extends PushPromptConfig {
    /** Nome do lugar que chamou, para o Analytics (ex.: "onboarding"). A tela vai sozinha. */
    placement?: string;
    image?: ImageSourcePropType;
}

export interface PushPromptDefaults extends PushPromptConfig {
    image?: ImageSourcePropType;
    /** O que o app espera antes de o convite da abertura aparecer (ex.: a 1ª tela desenhada). Se rejeitar, ou em 30 s, segue. */
    waitFor?: () => Promise<unknown>;
}

export interface PushPromptPreviewOptions extends PushPromptConfig {
    /** `blocked`: o convite de quem só liga nos ajustes. Padrão `can_ask`. */
    permission?: PushPromptRequest["permission"];
    /** Língua do texto (ex.: "es"). Padrão: a do aparelho. */
    locale?: string;
    image?: ImageSourcePropType;
}

const HISTORY_KEY = "@expo_utils_push_prompt";
/** Num celular lento o splash ainda está sumindo quando a abertura chega na vez da notificação. */
const SPLASH_MS = 600;
/** A abertura parada antes da vez do convite (SDK de anúncio sem resposta), ou o `waitFor` do app: ele não espera mais que isto. */
const TURN_LIMIT_MS = 30_000;
/** Um diálogo da abertura sem resposta. Só conta com o app ativo, e no Android a pergunta do sistema o tira de ativo. */
const ANSWER_LIMIT_MS = 180_000;
const POLL_MS = 250;
/** O anúncio da entrada vem antes. Ainda carregando depois disto, o convite não espera mais por ele. */
const AD_LOAD_LIMIT_MS = 4000;
/** A tela refeita (Voltar do Android, letra do celular trocada) ainda está montando, e o slot vem com ela. */
const SLOT_LIMIT_MS = 4000;
/**
 * O aviso de que a tela cheia fechou pode se perder. Só conta com o app ativo: no Android o anúncio na tela já o tira de ativo;
 * no iPhone, não, e lá ele ainda pode estar na frente.
 */
const AD_OPEN_LIMIT_MS = Platform.OS === "android" ? 5000 : 180_000;
/** Os ajustes não abriram: só conta com o app ativo. */
const SETTINGS_LIMIT_MS = 5000;
const IOS_READ_MS = 1000;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Um anúncio de tela cheia (ou uma compra) aberto por cima do app. */
const isAdUp = (): boolean => isFullscreenOpen() || isAppOpenUp();

// ─── O que fica no aparelho ─────────────────────────────────────────────────────

let history: PushPromptHistory = EMPTY_HISTORY;
let historyRead: Promise<void> | null = null;

const updateHistory = (change: Partial<PushPromptHistory>): void => {
    history = {...history, ...change};
    AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(history)).catch(() => {});
};

/** Lê uma vez por abertura do app, e já conta esta. */
const readHistory = (): Promise<void> =>
    (historyRead ??= (async () => {
        const count = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0);
        let stored: Partial<Record<keyof PushPromptHistory, unknown>> | null = null;
        try {
            stored = JSON.parse((await AsyncStorage.getItem(HISTORY_KEY)) || "null");
        } catch {}
        updateHistory({
            opens: count(stored?.opens) + 1,
            shows: count(stored?.shows),
            notNow: count(stored?.notNow),
            lastShownAt: count(stored?.lastShownAt),
        });
        setPushPromptOpenCount(history.opens);
    })());

// ─── O pedido na tela ───────────────────────────────────────────────────────────

type Open = {request: PushPromptRequest; exit: PushPromptExit | null; done: (exit: PushPromptExit | null) => void; systemAlert?: boolean};

const hosts: string[] = [];
const hostListeners = new Set<() => void>();
let open: Open | null = null;
let sequence = 0;
/** O desenho deu erro: nesta sessão quem pergunta é o sistema. */
let broken = false;

// O tempo do convite à vista: é o que vale para o "Agora não" sumir e destravar, para fechar sozinho e para o Analytics.
let seenMs = 0;
let coveredMs = 0;
let countedAt = 0;
let counting: ReturnType<typeof setTimeout> | undefined;
/** Um anúncio (ou uma compra) abriu com o convite na tela. */
let covered = false;

const isCoveredNow = (): boolean => isAdUp() && coveredMs < AD_OPEN_LIMIT_MS;

/** Fora do app, ou com um anúncio por cima, o tempo não corre. O que passar numa pausa dos timers (Android) também não entra. */
const countSeen = (): number => {
    const now = Date.now();
    const step = Math.min(Math.max(0, now - countedAt), 2 * POLL_MS);
    countedAt = now;
    if (AppState.currentState !== "active") return seenMs;
    if (isCoveredNow()) coveredMs += step;
    else seenMs += step;
    if (!isAdUp()) coveredMs = 0;
    return seenMs;
};

const keepCounting = (): void => {
    countSeen();
    if (isCoveredNow() !== covered) {
        covered = !covered;
        notifyHosts();
    }
    counting = setTimeout(keepCounting, POLL_MS);
};

const canDraw = (): boolean => hosts.length > 0 && !broken;
const notifyHosts = () => hostListeners.forEach((listener) => listener());

export const subscribePushPrompt = (listener: () => void): (() => void) => {
    hostListeners.add(listener);
    return () => {
        hostListeners.delete(listener);
    };
};

/** Registra um slot montado. Só o 1º desenha; se ele sair, o próximo assume (e redesenha o pedido aberto). */
export const addPushPromptHost = (id: string): (() => void) => {
    hosts.push(id);
    setPushPromptHosted(canDraw());
    startByItself();
    notifyHosts();
    return () => {
        const index = hosts.indexOf(id);
        if (index >= 0) hosts.splice(index, 1);
        notifyHosts();
    };
};

/** O pedido que o slot `id` desenha agora. */
export const pushPromptFor = (id: string): PushPromptRequest | null => (hosts[0] === id ? (open?.request ?? null) : null);

/** O que vai em todo evento de um pedido. */
const requestParams = (request: Omit<PushPromptRequest, "id" | "shownAt">): AnalyticsParams => ({
    type: request.settings.type,
    origin: request.origin,
    placement: request.placement,
    state: request.permission,
    show_count: request.showCount,
    not_now: request.hasNotNow,
});

/** Uso interno (o desenho): apareceu. Na tela refeita, não conta de novo. `systemAlert`: é o alerta do iPhone, que o app não fecha. */
export function pushPromptShown(request: PushPromptRequest, systemAlert = false): void {
    if (open?.request !== request || request.shownAt) return;
    open.systemAlert = systemAlert;
    request.shownAt = countedAt = Date.now();
    seenMs = coveredMs = 0;
    keepCounting();
    if (request.origin === "preview") return;
    shownThisEntry = true;
    updateHistory({shows: request.showCount, lastShownAt: request.shownAt});
    logPushPrompt("show", {
        ...requestParams(request),
        not_now_hide_ms: request.settings.notNow.hideAfterMs,
        not_now_delay_ms: request.settings.notNow.delayMs,
    });
}

/**
 * Uso interno (o desenho): há um anúncio na tela agora. No Android ele cobre o convite; no iPhone a camada do convite fica por
 * cima de tudo, e é ela que sai da frente até o anúncio fechar.
 */
export const isPushPromptCovered = (): boolean => covered;

/** Uso interno (o desenho): há quanto tempo o convite está à vista. */
export const pushPromptSeenMs = (request: PushPromptRequest): number => (open?.request === request && request.shownAt ? countSeen() : 0);

/**
 * Uso interno (o desenho): a pessoa saiu do convite, e ele ainda vai sumir da tela. Só a 1ª saída vale (toque duplo durante a
 * animação). `source`: o que ela tocou no `accept` (`button` ou `body`, o aviso inteiro).
 */
export function leavePushPrompt(request: PushPromptRequest, exit: PushPromptExit, source: "button" | "body" = "button"): boolean {
    if (open?.request !== request || open.exit) return false;
    open.exit = exit;
    if (request.origin === "preview") return true;
    if (exit === "not_now") updateHistory({notNow: history.notNow + 1});
    const {hideAfterMs, delayMs} = request.settings.notNow;
    const time = request.shownAt ? countSeen() : undefined;
    const pressed = exit === "accept" || exit === "not_now";
    logPushPrompt("action", {
        ...requestParams(request),
        action: pressed ? exit : exit === "timer" ? "auto_hide" : "dismiss",
        source: exit === "accept" ? source : pressed ? "button" : exit,
        time_ms: time,
        // O "Agora não" ainda estava na tela?
        not_now_visible: request.hasNotNow && (hideAfterMs === 0 || time === undefined || time < delayMs + hideAfterMs),
    });
    return true;
}

/** Uso interno (o desenho): já saiu da tela. É aqui que o botão age, para o diálogo do sistema não abrir por cima dele. */
export function pushPromptGone(request: PushPromptRequest): void {
    if (open?.request !== request) return;
    const {done, exit} = open;
    open = null;
    covered = false;
    clearTimeout(counting);
    notifyHosts();
    done(exit);
}

/** Uso interno (o desenho): deu erro ao desenhar. Daqui em diante, nesta sessão, quem pergunta é o sistema. */
export function pushPromptFailed(request: PushPromptRequest, error: unknown): void {
    expoUtilsWarn("push prompt:", error);
    broken = true;
    setPushPromptHosted(false);
    pushPromptGone(request);
}

/** Põe o convite na tela. Termina quando ele sai dela, com o jeito que a pessoa saiu (`null`: não deu para desenhar). */
const present = (request: Omit<PushPromptRequest, "id" | "shownAt">): Promise<PushPromptExit | null> =>
    new Promise((resolve) => {
        open = {request: {...request, id: ++sequence, shownAt: 0}, exit: null, done: resolve};
        notifyHosts();
    });

/** O convite está na tela agora. */
export const isPushPromptVisible = (): boolean => open !== null;

/** Fecha o convite que estiver na tela, como se a pessoa tivesse fechado. O alerta do iPhone (`dialog-text`) só ela fecha. */
export function hidePushPrompt(): void {
    if (!open || open.systemAlert) return;
    const {request} = open;
    leavePushPrompt(request, "app");
    pushPromptGone(request);
}

// ─── O botão: o diálogo do sistema ou os ajustes ────────────────────────────────

/** A tela de notificações do app nos ajustes; no Android 7, que não a tem, a tela do app. */
const openSettingsScreen = async (): Promise<void> => {
    // UIApplication.openNotificationSettingsURLString (iOS 15.4 em diante).
    if (Platform.OS !== "android") return Linking.openURL("app-settings:notifications");
    if (Number(Platform.Version) < 26 || !Application.applicationId) return Linking.openSettings();
    return Linking.sendIntent("android.settings.APP_NOTIFICATION_SETTINGS", [
        {key: "android.provider.extra.APP_PACKAGE", value: Application.applicationId},
    ]);
};

/** Abre os ajustes de notificação do app. Termina quando a pessoa volta. */
export async function openPushSettings(): Promise<void> {
    let stop = () => {};
    const back = new Promise<void>((resolve) => {
        const subscription = AppState.addEventListener("change", (state) => {
            if (state === "active") resolve();
        });
        stop = () => subscription.remove();
    });
    noteAppExit();
    try {
        await openSettingsScreen().catch(() => Linking.openSettings());
        await withActiveLimit(AppState, back, SETTINGS_LIMIT_MS);
    } finally {
        stop();
    }
}

/** O diálogo do sistema. No iPhone a resposta às vezes não volta (o Firebase lê o status depois dela): a permissão lida vale. */
async function askSystem(): Promise<{granted: boolean; asked: boolean}> {
    const answer = askPushFromPrompt();
    if (Platform.OS !== "ios") return answer;
    let answered = false;
    const done = () => {
        answered = true;
    };
    answer.then(done, done);
    const read = async () => {
        while (!answered) {
            await pause(IOS_READ_MS);
            const permission = await getPushPermission();
            if (!answered && permission !== "can_ask") return {granted: permission === "granted", asked: true};
        }
        return answer;
    };
    return Promise.race([answer, read()]);
}

/** Mostra o diálogo do sistema ou, quando ele não pergunta mais, abre os ajustes. Registra a resposta. */
async function turnOn(permission: PushPermission | null, params: AnalyticsParams): Promise<"granted" | "denied" | "blocked"> {
    const from = Date.now();
    let via: "dialog" | "settings" = "dialog";
    try {
        // No Android 13 em diante só o pedido diz se ele ainda pergunta. No iPhone recusado e no Android antigo, nunca pergunta.
        const asks = androidAsksForPush() || (Platform.OS === "ios" && permission !== "blocked");
        const asked = asks && (await askSystem()).asked;
        if (!asked) {
            const now = await getPushPermission();
            // `can_ask`: o sistema cancelou o pedido sem mostrar nada; o próximo toque pergunta.
            if (now !== "granted" && now !== "can_ask") {
                via = "settings";
                await openPushSettings();
            }
        }
    } catch (e) {
        expoUtilsWarn("push prompt:", e);
    }
    const granted = (await getPushPermission()) === "granted";
    const result = granted ? "granted" : via === "settings" ? "blocked" : "denied";
    logPushPrompt("result", {...params, result, via, time_ms: Date.now() - from});
    return result;
}

let enabling: Promise<boolean> | null = null;

/**
 * Para o botão "Ativar" que o próprio app desenha (um cartão, a tela de ajustes), que já é o convite: vai direto ao diálogo do
 * sistema ou, quando ele não pergunta mais, aos ajustes do celular. Termina com a resposta ou na volta dos ajustes. `true`:
 * ligadas. `placement`: o nome do lugar, para o Analytics.
 *
 * @example <Button onPress={() => enablePushNotifications({placement: "home_card"})} />
 */
export const enablePushNotifications = ({placement = "app"}: {placement?: string} = {}): Promise<boolean> =>
    (enabling ??= (async () => {
        // O aviso do alto deixa a tela usável: some para não ficar atrás do diálogo do sistema.
        hidePushPrompt();
        const permission = await getPushPermission();
        if (permission === "granted") return true;
        const params = {type: "app", origin: "app", placement, state: permission};
        logPushPrompt("action", {...params, action: "accept", source: "button"});
        return (await turnOn(permission, params)) === "granted";
    })().finally(() => {
        enabling = null;
    }));

// ─── Um convite por vez ─────────────────────────────────────────────────────────

let running: Promise<PushPromptResult> | null = null;

const runPrompt = (
    settings: PushPromptSettings,
    permission: PushPromptRequest["permission"],
    call: Pick<PushPromptRequest, "origin" | "placement" | "image">,
): Promise<PushPromptResult> => {
    const request = {...call, settings, permission, showCount: history.shows + 1, hasNotNow: hasNotNow(settings, history)};
    const run = async (): Promise<PushPromptResult> => {
        const exit = await present(request);
        if (exit === "accept") return turnOn(permission, requestParams(request));
        // Não deu para desenhar: quem pergunta é o sistema, como sem o convite.
        if (exit === null) return permission === "can_ask" ? turnOn(permission, {...requestParams(request), type: "native"}) : "error";
        return exit === "not_now" ? "not_now" : "dismissed";
    };
    running = run().finally(() => {
        running = null;
        announceSettled();
    });
    return running;
};

/**
 * Pede a permissão de notificação no formato do Remote Config (`push_prompt.type`): o diálogo do sistema (`native`, o padrão)
 * ou o convite da lib. É a chamada no lugar do `Utils.requestPushPermission()`, que continua sendo sempre o diálogo do sistema.
 * Aparece sempre que o app chama: os limites de quando ele aparece sozinho (`max_shows`, `min_interval_hours`, `screens`…) não
 * valem aqui. Já ligadas, não mostra nada. Com um convite na tela, devolve a resposta dele. Chamado durante a abertura, espera
 * o formulário do UMP e o ATT, também os que ainda vão sair, e o anúncio que estiver na tela; se um deles não sair da frente em
 * 3 min, quem pergunta é o sistema. Nunca lança.
 *
 * O que vier em `options` vence o Remote Config: passe só o que tem que ser assim naquele lugar.
 *
 * @example const result = await askForPushPermission({placement: "onboarding"});
 */
export async function askForPushPermission({placement, image, ...config}: AskForPushOptions = {}): Promise<PushPromptResult> {
    try {
        if (running) return await running;
        await readHistory();
        let permission = await getPushPermission();
        let free = false;
        // O diálogo do sistema tem a fila das permissões (Utils.requestPushPermission). O convite não passa por ela: espera aqui.
        if (permission !== "granted" && currentPushPrompt(config).type !== "native") {
            await openingDialogsOver();
            do {
                await waitForActive(AppState);
                free = await screenFree(0);
                permission = await getPushPermission();
            } while (free && !isClear());
        }
        if (permission === "granted") return "already_granted";
        if (running) return await running;
        const settings = currentPushPrompt(config);
        if (free && settings.type !== "native" && canDraw()) {
            return await runPrompt(settings, permission ?? "blocked", {origin: "app", placement, image: image ?? appImage});
        }
        if (isPushGranted(await Utils.requestPushPermission(placement))) return "granted";
        return (await getPushPermission()) === "blocked" ? "blocked" : "denied";
    } catch (e) {
        expoUtilsWarn("askForPushPermission:", e);
        return "error";
    }
}

/**
 * Mostra o convite sem pedir nada ao sistema, sem contar e sem Analytics, para ver como ficou. Sem opções, o do Remote Config
 * (`bottomsheet` se o tipo for `native`).
 *
 * @example showPushPromptPreview({type: "dialog-text", permission: "blocked", locale: "es"});
 */
export function showPushPromptPreview({permission = "can_ask", locale, image, ...config}: PushPromptPreviewOptions = {}): void {
    if (open) return;
    const settings = currentPushPrompt(config);
    void present({
        settings: settings.type === "native" ? currentPushPrompt({...config, type: "bottomsheet"}) : settings,
        permission,
        origin: "preview",
        image: image ?? appImage,
        locale,
        hasNotNow: settings.notNow.enabled,
        showCount: 0,
    });
}

// ─── Aparecer sozinho: ao abrir e a cada entrada ────────────────────────────────

let appImage: ImageSourcePropType | undefined;
let appWait: (() => Promise<unknown>) | undefined;

/**
 * O que o app define para o convite: textos, cores, imagem, formato. O Remote Config vence, campo a campo. Chamar antes do
 * `Utils.prepare` (ou passar em `pushPrompt` no ExpoUtilsLayout).
 *
 * @example setPushPromptDefaults({type: "bottomsheet", image: require("./assets/push.png"), colors: {button: "#FFD400"}});
 */
export function setPushPromptDefaults({image, waitFor, ...config}: PushPromptDefaults): void {
    appImage = image;
    appWait = waitFor;
    storePushPromptDefaults(config);
}

const activeStep = (): number => (AppState.currentState === "active" ? POLL_MS : 0);

/** Um diálogo da abertura passou do limite sem resposta. Enquanto ele estiver à frente, ninguém espera por ele outra vez. */
let unanswered = false;

/** Espera a resposta ao diálogo da abertura que estiver à frente. `false`: ela não veio no limite. */
async function dialogAnswered(): Promise<boolean> {
    for (let ms = 0; isOpeningDialogAhead(); await pause(POLL_MS)) {
        if (unanswered || (ms += activeStep()) > ANSWER_LIMIT_MS) {
            unanswered = true;
            return false;
        }
    }
    unanswered = false;
    return true;
}

let opening: Promise<unknown> | null = null;
/**
 * O fim dos diálogos da abertura: a cadeia inteira, que ainda pode mostrar o próximo, e depois o que passou do limite dela. Uma
 * vez por sessão: sem o `handleReady`, a cadeia não termina.
 */
const openingDialogsOver = (): Promise<unknown> =>
    (opening ??= withActiveLimit(AppState, pushPromptTurn, TURN_LIMIT_MS).then(dialogAnswered));

/** Uma janela da lib: promo, avaliação, retenção ou alerta. */
const isWindowOpen = (): boolean => isOverlayOpen() || RetentionEvents.isVisible() || isNativeAlertOpen();

/**
 * Espera a tela ficar livre: o anúncio da entrada, os diálogos da abertura e as outras janelas da lib. `loadingMs`: até quanto
 * esperar pelo anúncio que ainda está carregando. `false`: um anúncio ou um diálogo não saiu da frente. O convite desiste, porque
 * no iPhone ele fica por cima de tudo.
 */
async function screenFree(loadingMs = AD_LOAD_LIMIT_MS): Promise<boolean> {
    // Conta por volta do laço, e não pela hora: no Android os timers param com o anúncio na frente.
    for (let adUp = 0, loading = 0; await dialogAnswered(); await pause(POLL_MS)) {
        // No Android, com o app ativo não há anúncio na frente: o aviso de que ele fechou se perdeu.
        const lost = Platform.OS === "android" && adUp > AD_OPEN_LIMIT_MS;
        if (isAdUp() && !lost) {
            if ((adUp += activeStep()) > AD_OPEN_LIMIT_MS && Platform.OS !== "android") return false;
        } else if (!isWindowOpen()) {
            if (lost || !isFullscreenAdPending() || (loading += POLL_MS) > loadingMs) return true;
        }
    }
    return false;
}

/** Nada abriu na frente desde o `screenFree`, e o app está na tela. No Android, ativo já quer dizer sem anúncio por cima. */
const isClear = (): boolean =>
    AppState.currentState === "active" && !isOpeningDialogAhead() && !isWindowOpen() && (Platform.OS === "android" || !isAdUp());

/** A vez do convite ao abrir: depois dos diálogos da abertura, do splash e do que o app pediu. */
async function openingTurn(): Promise<void> {
    await openingDialogsOver();
    await pause(SPLASH_MS);
    try {
        if (appWait) await withActiveLimit(AppState, appWait(), TURN_LIMIT_MS);
    } catch (e) {
        expoUtilsWarn("push prompt waitFor:", e);
    }
}

/** Na volta: depois do app open. No Android, com o app ativo ele ainda está carregando. */
async function entryTurn(): Promise<void> {
    let loading = 0;
    do {
        await pause(2 * POLL_MS);
        if (Platform.OS === "android" && AppState.currentState === "active") loading += 2 * POLL_MS;
    } while (isAppOpenOnScreen() && loading <= AD_LOAD_LIMIT_MS);
}

/** Da entrada no app até o convite fechar, ou se ver que não é preciso abrir. */
let busy = true;
let away: {since: number; throughApp: boolean} | null = null;
/** Já apareceu nesta entrada, por conta própria ou chamado pelo app. */
let shownThisEntry = false;
const settledListeners = new Set<() => void>();

/** O convite está na tela ou ainda pode abrir nesta entrada. */
export const isPushPromptPending = (): boolean => busy || running !== null || (away !== null && !away.throughApp);

const announceSettled = (): void => {
    if (!isPushPromptPending()) [...settledListeners].forEach((listener) => listener());
};

const settle = (): void => {
    busy = false;
    settlePushPromptOpening();
    announceSettled();
};

/** Avisa toda vez que o convite fecha ou não é preciso abrir. Devolve a função que para de avisar. */
export function onPushPromptSettled(listener: () => void): () => void {
    settledListeners.add(listener);
    return () => {
        settledListeners.delete(listener);
    };
}

/**
 * Termina quando o convite desta entrada fecha ou não é preciso abrir: é a vez do que o app quer mostrar depois dele. Nunca
 * rejeita nem fica pendurada: sem o slot montado (AskForReviewOverlay), termina em 30 s.
 *
 * @example await whenPushPromptSettled(); abrirNovidades();
 */
export const whenPushPromptSettled = (): Promise<void> =>
    new Promise((resolve) => {
        if (!isPushPromptPending()) return resolve();
        const stop = onPushPromptSettled(() => {
            stop();
            resolve();
        });
        if (!started) setTimeout(() => !started && settle(), TURN_LIMIT_MS);
    });

let stopWaitingScreen: () => void = () => {};

type Entry = {origin: "open" | "entry"; awayMs: number};

async function enter(entry: Entry, turn: () => Promise<void>): Promise<void> {
    busy = true;
    try {
        await showIfWanted(entry, turn);
    } catch (e) {
        expoUtilsWarn("push prompt:", e);
    }
    settle();
}

async function showIfWanted(entry: Entry, turn: () => Promise<void>): Promise<void> {
    const wanted = async () => {
        const settings = currentPushPrompt();
        if (settings.showOn === "entry") watchLinking();
        if (broken || running || shownThisEntry) return null;
        if (!canShowByItself(settings, history, entry.origin, Date.now(), entry.awayMs)) return null;
        const permission = await getPushPermission();
        if (!permission || permission === "granted" || (permission === "blocked" && settings.whenBlocked === "skip")) return null;
        return {settings, permission};
    };
    // Quem pergunta na abertura é o sistema (`native`): a entrada termina com a resposta a ele, sem convite logo depois de uma
    // recusa. Se ele não perguntou, o Remote Config pode ter chegado nesse meio-tempo com um convite.
    if (entry.origin === "open" && openingPushAsker() === "system") {
        if ((await withActiveLimit(AppState, whenOpeningPushAnswered(), ANSWER_LIMIT_MS)) !== false) return;
    }
    const first = await wanted();
    if (!first) return;
    stopWaitingScreen();
    // Já no aparelho quando o convite abrir.
    if (first.settings.imageUrl) Image.prefetch(first.settings.imageUrl).catch(() => {});
    await turn();
    if (first.settings.showDelayMs > 0) {
        if (!(await screenFree())) return;
        await pause(first.settings.showDelayMs);
    }
    let now: Awaited<ReturnType<typeof wanted>>;
    do {
        // Com um anúncio na frente, ou fora do app (os timers do iPhone ainda andam por alguns segundos): vale a vez da volta.
        while (AppState.currentState !== "active") {
            await waitForActive(AppState);
            await entryTurn();
        }
        for (let ms = 0; !canDraw() && !broken && ms < SLOT_LIMIT_MS; ms += POLL_MS) await pause(POLL_MS);
        if (!(await screenFree())) return;
        // Ligadas enquanto esperava (nos ajustes, num botão do app), ou o Remote Config mudou.
        now = await wanted();
        // O slot só é conferido agora: na volta com a letra do celular trocada, a tela ainda estava sendo refeita. O `running`,
        // de novo: o app pode ter chamado o convite enquanto a permissão era lida.
        if (!now || running || !canDraw()) return;
        // Enquanto ela era lida, a pessoa pode ter saído, ou um anúncio, um diálogo ou outra janela aberto.
    } while (!isClear());
    const {screens} = now.settings;
    if (screens.length > 0 && !screens.includes(getCurrentRoute())) return waitScreen(entry, screens);
    await runPrompt(now.settings, now.permission, {origin: entry.origin, image: appImage});
}

/** `screens`: noutra tela, o convite espera a pessoa chegar numa delas. Enquanto isso nada fica esperando por ele. */
function waitScreen(entry: Entry, screens: string[]): void {
    stopWaitingScreen = onRouteChange((route) => {
        if (!screens.includes(route)) return;
        stopWaitingScreen();
        void enter(entry, entryTurn);
    });
}

let started = false;

/** Na montagem do 1º slot, uma vez por abertura do app. */
function startByItself(): void {
    if (started) return;
    started = true;
    markPushPromptEntry();
    watchAppExit();
    void openingDialogsOver();
    const enterOpening = () => enter({origin: "open", awayMs: 0}, openingTurn);
    onPushPromptTurnedOn(() => {
        if (!isPushPromptPending()) void enterOpening();
    });
    void (async () => {
        await readHistory();
        await enterOpening();
        // O `push_status` de quem ligou nos ajustes: no `native`, ligada, ninguém mais lê.
        await getPushPermission();
    })();
    const source = addAppLifecycleListener((state) => {
        if (state === "background") {
            // Sem o react-native-applifecycle, no Android o anúncio na tela também chega aqui como saída.
            if (source === "app-state" && Platform.OS === "android" && isFullscreenOpen()) return;
            away ??= {since: Date.now(), throughApp: leftThroughApp()};
        }
        if (state !== "active" || !away) return;
        const trip = away;
        away = null;
        if (trip.throughApp) return;
        // Esta volta não abre nada: quem esperava por ela segue.
        if (busy || running || enabling) return announceSettled();
        shownThisEntry = false;
        void enter({origin: "entry", awayMs: markPushPromptEntry() - trip.since}, entryTurn);
    });
}
