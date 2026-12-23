// Regras do convite para ligar as notificações (`push_prompt` no Remote Config): qual formato vale, o que cada opção faz e
// quando ele pode aparecer sozinho. Módulo-folha de propósito (só tipos): o Utils.ts importa daqui para saber, no passo da
// notificação da abertura, se quem pergunta é o sistema ou o convite. Quem abre é o utils/push-prompt.ts e quem desenha, o
// utils/push-prompt-modal.tsx.
//
// Quem vence, campo a campo: a chamada (`askForPushPermission({...})`) → o Remote Config → o que o app definiu
// (`setPushPromptDefaults`) → o padrão da lib. Valor desconhecido ou inválido conta como ausente e passa para o próximo.
// Exceção: a aparência do `dialog-text` (ver `looks`).
import type {PushPromptColors, PushPromptConfig, PushPromptTexts, PushPromptType} from "./types";

const TYPES: readonly PushPromptType[] = ["native", "notification", "bottomsheet", "fullscreen", "dialog", "dialog-text"];
const SHOW_ON = ["entry", "open", "manual"] as const;
const IMAGE_FIT = ["cover", "contain"] as const;
const ICONS = ["bell", "app", "none"] as const;
const THEMES = ["auto", "light", "dark"] as const;
const POSITIONS = ["auto", "top", "center", "bottom"] as const;
const LAYOUTS = ["stacked", "row"] as const;
const EFFECTS = ["none", "blur", "glass"] as const;
const WHEN_BLOCKED = ["settings", "skip"] as const;

export type PushPromptShowOn = (typeof SHOW_ON)[number];

/** As opções já resolvidas: todo campo presente e válido, tempos em ms. */
export interface PushPromptSettings {
    type: PushPromptType;
    showOn: PushPromptShowOn;
    notNow: {enabled: boolean; hideAfterMs: number; delayMs: number; limit: number};
    dismissible: boolean;
    closeButton: boolean;
    autoHideMs: number;
    /** Do mais forte para o mais fraco: cada um já com o texto por língua separado. */
    texts: PushPromptTextSource[];
    /** Sem valor, a do aparelho. */
    language?: string;
    /** Sem valor, os do formato (utils/push-prompt-modal.tsx). */
    titleSize?: number;
    messageSize?: number;
    imageUrl?: string;
    imageHeight?: number;
    imageFit: (typeof IMAGE_FIT)[number];
    /** Sem valor, o padrão do formato (utils/push-prompt-view.ts). */
    icon?: (typeof ICONS)[number];
    colors: PushPromptColors;
    colorsDark: PushPromptColors;
    theme: (typeof THEMES)[number];
    /** Já resolvida para o formato: `auto` só sobra no dialog-text (quem sabe o celular é quem desenha). */
    position: (typeof POSITIONS)[number];
    buttonsLayout: (typeof LAYOUTS)[number];
    /** Sem valor, a do formato (utils/push-prompt-modal.tsx). */
    cornerRadius?: number;
    /** Sem valor, o do formato: vidro no dialog-text do iPhone (que imita o alerta do sistema), cor cheia no resto. */
    backgroundEffect?: (typeof EFFECTS)[number];
    /** Sem valor, o do diálogo do sistema em cada celular (dialog-text, vidro e blur). */
    overlayOpacity?: number;
    /** 0 a 100. */
    overlayBlur: number;
    showDelayMs: number;
    minOpens: number;
    minIntervalMs: number;
    minAwayMs: number;
    maxShows: number;
    screens: string[];
    whenBlocked: (typeof WHEN_BLOCKED)[number];
}

export interface PushPromptTextSource {
    all: PushPromptTexts;
    byLanguage: Record<string, PushPromptTexts>;
}

type Layer = PushPromptConfig | null | undefined;
type Read<T> = (value: unknown) => T | undefined;

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);
const oneOf =
    <T extends string>(options: readonly T[]): Read<T> =>
    (value) =>
        options.includes(value as T) ? (value as T) : undefined;
const typeName = oneOf(TYPES);
const effectName = oneOf(EFFECTS);
const flag: Read<boolean> = (value) => (typeof value === "boolean" ? value : undefined);
const text: Read<string> = (value) => (typeof value === "string" && value.trim() ? value : undefined);
/** Número que não é negativo; "5" (texto no JSON) também vale. */
const amount: Read<number> = (value) => {
    if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return undefined;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : undefined;
};
const fraction: Read<number> = (value) => {
    const number = amount(value);
    return number !== undefined && number <= 1 ? number : undefined;
};
/** De 0 a 100; mais que isso vale 100. */
const percent: Read<number> = (value) => {
    const number = amount(value);
    return number === undefined ? undefined : Math.min(number, 100);
};
/** Tamanho de letra: 0 esconderia o texto. */
const size: Read<number> = (value) => amount(value) || undefined;
/** Só https: http não carrega nos dois sistemas. */
const imageUrl: Read<string> = (value) => (typeof value === "string" && /^https:\/\/\S+$/i.test(value.trim()) ? value.trim() : undefined);
const routes: Read<string[]> = (value) => {
    if (!Array.isArray(value)) return undefined;
    return value.map((route) => normalizeRoute(route)).filter((route): route is string => route !== undefined);
};
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const COLOR_KEYS = ["button", "button_text", "background", "title", "message", "not_now", "icon", "icon_background"] as const;
const TEXT_KEYS = ["title", "message", "button_text", "not_now_text", "settings_title", "settings_message", "settings_button_text"] as const;

/** O aviso fica no alto ou embaixo; os diálogos, em qualquer um dos três; o só texto segue o diálogo do celular se ninguém disser. */
const placeOf = (type: PushPromptType, asked?: PushPromptSettings["position"]): PushPromptSettings["position"] => {
    if (type === "notification") return asked === "bottom" ? "bottom" : "top";
    return asked ?? (type === "dialog-text" ? "auto" : "center");
};

/** A rota como o RouteTracker guarda: "/datas" e "datas" são a mesma, "/" é "index", "/noticias/1" é "noticias-1". */
export const normalizeRoute = (route: unknown): string | undefined => {
    if (typeof route !== "string") return undefined;
    return route.trim().replace(/^\/+/, "").replace(/\//g, "-") || "index";
};

const readColors = (layers: Layer[], key: "colors" | "colors_dark"): PushPromptColors => {
    const colors: PushPromptColors = {};
    for (const name of COLOR_KEYS) {
        for (const layer of layers) {
            const block: unknown = layer?.[key];
            const color = isObject(block) ? block[name] : undefined;
            if (typeof color === "string" && HEX.test(color.trim())) {
                colors[name] = color.trim();
                break;
            }
        }
    }
    return colors;
};

const readTexts = (block: unknown): PushPromptTexts => {
    const texts: PushPromptTexts = {};
    if (isObject(block)) for (const key of TEXT_KEYS) texts[key] = text(block[key]);
    return texts;
};

/** Os textos de cada camada, por língua (chave sem caixa e com hífen) e gerais. */
const readTextSources = (layers: Layer[]): PushPromptTextSource[] =>
    layers.filter(isObject).map((layer) => {
        const byLanguage: Record<string, PushPromptTexts> = {};
        if (isObject(layer.texts)) {
            for (const [language, block] of Object.entries(layer.texts)) {
                byLanguage[language.trim().replace(/_/g, "-").toLowerCase()] = readTexts(block);
            }
        }
        return {all: readTexts(layer), byLanguage};
    });

/**
 * Junta as camadas, da mais forte para a mais fraca. `opensByItself`: o pedido da abertura está ligado (`pushDialogOnOpen`);
 * desligado, o convite só aparece sozinho se o `show_on` disser.
 */
export function resolvePushPrompt(layers: Layer[], {opensByItself = true}: {opensByItself?: boolean} = {}): PushPromptSettings {
    const read = <K extends keyof PushPromptConfig, T>(key: K, parse: Read<T>, from = layers): T | undefined => {
        for (const layer of from) {
            const value = isObject(layer) ? parse(layer[key]) : undefined;
            if (value !== undefined) return value;
        }
        return undefined;
    };
    const seconds = (key: keyof PushPromptConfig, fallback: number) => (read(key, amount) ?? fallback) * 1000;

    const type = read("type", typeName) ?? "native";
    // O dialog-text imita o diálogo do sistema: texto, cor, ícone, posição e fundo de uma camada mais fraca que a que o escolheu
    // foram pensados para outro formato (o botão amarelo da folha do app) e não entram.
    const chosenAt = layers.findIndex((layer) => isObject(layer) && typeName(layer.type) !== undefined);
    const looks = type === "dialog-text" ? layers.slice(0, chosenAt + 1) : layers;
    // Fundo e mensagem pensados para o convite de cor cheia: um taparia o vidro e a outra, um cinza, sumiria nele. Só valem os de
    // quem escolheu o efeito, ou de quem manda mais que ele.
    const backgroundEffect = read("background_effect", effectName, looks);
    const effectAt = layers.findIndex((layer) => isObject(layer) && effectName(layer.background_effect) !== undefined);
    const withEffect = backgroundEffect === "blur" || backgroundEffect === "glass";
    const colorsOf = (key: "colors" | "colors_dark"): PushPromptColors => {
        const colors = readColors(looks, key);
        if (!withEffect) return colors;
        const {background, message} = readColors(looks.slice(0, effectAt + 1), key);
        const {background: _background, message: _message, ...others} = colors;
        return {...others, ...(background && {background}), ...(message && {message})};
    };
    const showOn = read("show_on", oneOf(SHOW_ON)) ?? (!opensByItself ? "manual" : type === "native" ? "open" : "entry");
    return {
        type,
        // O sistema só mostra o diálogo dele 2 vezes: a volta ao app não gasta a segunda.
        showOn: type === "native" && showOn === "entry" ? "open" : showOn,
        notNow: {
            enabled: read("not_now_enabled", flag) ?? true,
            // Igual ao diálogo do sistema: nele o "Não permitir" não some.
            hideAfterMs: seconds("not_now_hide_seconds", type === "dialog-text" ? 0 : 5),
            delayMs: seconds("not_now_delay_seconds", 0),
            limit: Math.floor(read("not_now_limit", amount) ?? 0),
        },
        dismissible: read("dismissible", flag) ?? true,
        closeButton: read("close_button", flag) ?? false,
        autoHideMs: seconds("auto_hide_seconds", type === "notification" ? 10 : 0),
        texts: readTextSources(looks),
        language: read("language", text)?.trim(),
        titleSize: read("title_size", size),
        messageSize: read("message_size", size),
        // Estes dois não têm imagem.
        imageUrl: type === "notification" || type === "dialog-text" ? undefined : read("image_url", imageUrl),
        imageHeight: read("image_height", amount),
        imageFit: read("image_fit", oneOf(IMAGE_FIT)) ?? "cover",
        icon: read("icon", oneOf(ICONS), looks),
        colors: colorsOf("colors"),
        colorsDark: colorsOf("colors_dark"),
        theme: read("theme", oneOf(THEMES)) ?? "auto",
        position: placeOf(type, read("position", oneOf(POSITIONS), looks)),
        buttonsLayout: read("buttons_layout", oneOf(LAYOUTS)) ?? "stacked",
        cornerRadius: read("corner_radius", amount),
        backgroundEffect,
        overlayOpacity: read("overlay_opacity", fraction, looks) ?? (type === "dialog-text" || withEffect ? undefined : 0.5),
        overlayBlur: read("overlay_blur", percent, looks) ?? 0,
        showDelayMs: seconds("show_delay_seconds", 0),
        minOpens: Math.max(1, Math.floor(read("min_opens", amount) ?? 1)),
        minIntervalMs: (read("min_interval_hours", amount) ?? 0) * 3_600_000,
        minAwayMs: seconds("min_away_seconds", 0),
        maxShows: Math.floor(read("max_shows", amount) ?? 0),
        screens: read("screens", routes) ?? [],
        whenBlocked: read("when_blocked", oneOf(WHEN_BLOCKED)) ?? "settings",
    };
}

// ─── O que o app define e a vez do convite na abertura ──────────────────────────

let appDefaults: PushPromptConfig = {};

/** Uso interno: o app define com o `setPushPromptDefaults` (utils/push-prompt.ts). */
export const storePushPromptDefaults = (config: PushPromptConfig): void => {
    appDefaults = config;
};

const remotePushPrompt = (): Layer => (globalThis as any).remoteConfigUtils?.push_prompt;

// Opção `pushDialogOnOpen` do prepare (o Utils.ts avisa).
let opensByItself = true;
let onTurnedOn: () => void = () => {};
export const setPushPromptOpensByItself = (value: boolean): void => {
    const turnedOn = value && !opensByItself;
    opensByItself = value;
    if (turnedOn) onTurnedOn();
};
/** Uso interno: a cadeia da abertura foi chamada com a notificação ligada, depois de um `prepare` sem ela. */
export const onPushPromptTurnedOn = (listener: () => void): void => {
    onTurnedOn = listener;
};

/** As opções de agora: o Remote Config pode ter mudado desde a última vez. */
export const currentPushPrompt = (call?: PushPromptConfig): PushPromptSettings =>
    resolvePushPrompt([call, remotePushPrompt(), appDefaults], {opensByItself});

// Já houve nesta sessão um slot montado (utils/push-prompt-modal.tsx) para desenhar o convite. Continua valendo quando ele sai
// com a tela: no Voltar do Android ela volta depois, e a pergunta do sistema não pode sair no lugar do convite.
let hosted = false;
export const setPushPromptHosted = (value: boolean): void => {
    hosted = value;
};

/**
 * Quem pede no passo da notificação da abertura: o diálogo do sistema, o convite ou ninguém (`manual`: o app chama quando
 * quiser). Sem um slot montado não há onde desenhar o convite, e o sistema pede, como sempre.
 */
export const openingPushAsker = (): "system" | "prompt" | "nobody" => {
    const {type, showOn} = currentPushPrompt();
    if (showOn === "manual") return "nobody";
    return type === "native" || !hosted ? "system" : "prompt";
};

let releaseTurn: () => void = () => {};
/** Termina no fim dos diálogos da abertura (UMP, ATT e o que mais a cadeia pedir), em qualquer `dialogOrder`. */
export const pushPromptTurn: Promise<void> = new Promise((resolve) => {
    releaseTurn = resolve;
});
export const reachPushPromptTurn = (): void => releaseTurn();

let endOpening: () => void = () => {};
/** Termina quando o convite da abertura fecha ou se vê que ele não abre: é a vez dos pedidos do app (`appDialogsAfterOpen`). */
export const pushPromptOpeningDone: Promise<void> = new Promise((resolve) => {
    endOpening = resolve;
});
export const settlePushPromptOpening = (): void => endOpening();

// ─── Aparecer sozinho ───────────────────────────────────────────────────────────

/** O que fica guardado no aparelho sobre o convite. */
export interface PushPromptHistory {
    /** Aberturas do app do zero, com esta. */
    opens: number;
    /** Vezes que o convite apareceu, sozinho ou chamado. */
    shows: number;
    /** Toques no "Agora não". */
    notNow: number;
    /** `Date.now()` da última vez que apareceu. */
    lastShownAt: number;
}

export const EMPTY_HISTORY: PushPromptHistory = {opens: 0, shows: 0, notNow: 0, lastShownAt: 0};

/** As opções de "quando" deixam o convite aparecer sozinho agora? (A tela e os anúncios são com o push-prompt.ts.) */
export const canShowByItself = (
    settings: PushPromptSettings,
    history: PushPromptHistory,
    origin: "open" | "entry",
    now: number,
    awayMs = 0,
): boolean => {
    if (settings.type === "native" || settings.showOn === "manual") return false;
    if (origin === "entry" && (settings.showOn !== "entry" || awayMs < settings.minAwayMs)) return false;
    if (history.opens < settings.minOpens) return false;
    if (settings.maxShows > 0 && history.shows >= settings.maxShows) return false;
    const since = now - history.lastShownAt;
    // Relógio que voltou para trás não prende o convite.
    return !(history.lastShownAt > 0 && since >= 0 && since < settings.minIntervalMs);
};

/** O convite tem o "Agora não" desta vez? Tirado no Remote Config ou no limite de toques, não. */
export const hasNotNow = (settings: PushPromptSettings, history: PushPromptHistory): boolean =>
    settings.notNow.enabled && !(settings.notNow.limit > 0 && history.notNow >= settings.notNow.limit);
