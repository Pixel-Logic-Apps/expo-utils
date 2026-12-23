// O convite das notificações pronto para desenhar: textos na língua do aparelho, cores do tema e o ícone. Puro (sem
// react-native), para ser testado; quem desenha é o utils/push-prompt-modal.tsx.
import {getLocalizedMessages} from "./i18n";
import type {PushPromptSettings} from "./push-prompt-config";
import type {PushPromptColors, PushPromptTexts} from "./types";

export interface PushPromptViewInput {
    settings: PushPromptSettings;
    /** `can_ask`: o botão leva ao diálogo do sistema; `blocked`: aos ajustes do celular. */
    permission: "can_ask" | "blocked";
    os: string;
    /** Língua do aparelho (ex.: "pt-BR"). */
    language: string;
    appName: string;
    /** O tema do celular está no escuro. */
    systemDark: boolean;
    /** A cor do app (AppStrings.seedColor). */
    seedColor?: string;
}

export interface PushPromptView {
    title: string;
    /** O título em pedaços: o nome do app (`app`) sai em negrito no diálogo do Android. */
    titleParts: {text: string; app: boolean}[];
    /** Vazia: sem mensagem. */
    message: string;
    button: string;
    notNow: string;
    /** "agora", no alto do aviso. */
    now: string;
    rtl: boolean;
    dark: boolean;
    icon: "bell" | "app" | "none";
    colors: Required<PushPromptColors>;
    /** As cores que alguém escolheu para este tema. O `dialog-text` usa só estas por cima das do sistema. */
    chosen: PushPromptColors;
}

const LIGHT = {background: "#FFFFFF", title: "#000000", message: "#666666", accent: "#1582EC"};
const DARK = {background: "#1C1C1E", title: "#FFFFFF", message: "#A1A1A6", accent: "#0A84FF"};
/** No vidro e no blur a cor do app aparece por baixo: a mensagem é mais forte. */
const ON_EFFECT = {light: "#47474D", dark: "#D1D1D6"};

/**
 * A 1ª letra é árabe ou hebraica. Pelo texto, e não pela língua do celular: sem tradução para o hebraico, ele mostra o inglês.
 */
const STARTS_RTL = /^[^A-Za-z\u00C0-\u1FFF\u2C00-\uD7FF\uFB1D-\uFDFF\uFE70-\uFEFC]*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;

// ─── Cores ──────────────────────────────────────────────────────────────────────

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Luminância relativa (WCAG) de um hex; a transparência não conta. */
const luminance = (hex: string): number => {
    const digits = hex.slice(1);
    const full = digits.length < 6 ? [...digits].map((digit) => digit + digit).join("") : digits;
    const [red, green, blue] = [0, 2, 4].map((start) => {
        const channel = parseInt(full.slice(start, start + 2), 16) / 255;
        return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

/** Contraste entre duas cores em hex, de 1 a 21. */
export const contrast = (a: string, b: string): number => {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
};

/** O mínimo para texto grande e desenho (WCAG AA). */
const READABLE = 3;

/** Branco, ou preto quando o fundo é claro demais para ele. */
const on = (background: string): string => (contrast("#FFFFFF", background) >= READABLE ? "#FFFFFF" : "#000000");

/**
 * As cores que alguém escolheu para o tema. No escuro valem as `colors_dark`; delas, o que faltar no botão e no sino vem das
 * `colors` (cor de marca serve nos dois), e fundo e textos não (um fundo branco no escuro ficaria com letra branca).
 */
const chosenColors = ({colors, colorsDark}: PushPromptSettings, dark: boolean): PushPromptColors => {
    if (!dark) return colors;
    const {button, button_text, icon, icon_background} = colors;
    const brand: PushPromptColors = {};
    if (button) Object.assign(brand, {button}, button_text && {button_text});
    if (icon_background) Object.assign(brand, {icon_background}, icon && {icon});
    return {...brand, ...colorsDark};
};

const buildColors = (chosen: PushPromptColors, dark: boolean, withEffect: boolean, seedColor?: string): Required<PushPromptColors> => {
    const base = {...(dark ? DARK : LIGHT), ...(withEffect && {message: ON_EFFECT[dark ? "dark" : "light"]})};
    const brand = seedColor && HEX.test(seedColor) ? seedColor : base.accent;
    const background = chosen.background ?? base.background;
    const title = chosen.title ?? (chosen.background ? on(background) : base.title);
    const button = chosen.button ?? brand;
    const iconBackground = chosen.icon_background ?? button;
    return {
        background,
        title,
        message: chosen.message ?? (chosen.background ? title : base.message),
        button,
        button_text: chosen.button_text ?? on(button),
        // A cor do app como texto, se der para ler no fundo.
        not_now: chosen.not_now ?? (contrast(brand, background) >= READABLE ? brand : title),
        icon_background: iconBackground,
        icon: chosen.icon ?? on(iconBackground),
    };
};

// ─── Textos ─────────────────────────────────────────────────────────────────────

/** O texto de uma chave: da camada mais forte para a mais fraca e, em cada uma, a língua com região, a língua e o geral. */
const picker =
    ({texts}: PushPromptSettings, language: string) =>
    (key: keyof PushPromptTexts): string | undefined => {
        const tag = language.replace(/_/g, "-").toLowerCase();
        for (const {byLanguage, all} of texts) {
            const text = byLanguage[tag]?.[key] ?? byLanguage[tag.split("-")[0]]?.[key] ?? all[key];
            if (text) return text;
        }
        return undefined;
    };

export function buildPushPromptView({settings, permission, os, language, appName, systemDark, seedColor}: PushPromptViewInput): PushPromptView {
    const {pushPrompt: lib, retention} = getLocalizedMessages(language);
    const pick = picker(settings, language);
    const ios = os === "ios";
    const dark = settings.theme === "dark" || (settings.theme === "auto" && systemDark);
    // O diálogo só texto fala como o do sistema. Nos ajustes não há pergunta para imitar: valem os textos da lib.
    const system = settings.type === "dialog-text" ? (ios ? lib.ios : lib.android) : null;

    const texts =
        permission === "blocked"
            ? {
                  title: pick("settings_title") ?? pick("title") ?? lib.title,
                  message: pick("settings_message") ?? lib.settingsMessage,
                  button: pick("settings_button_text") ?? lib.settingsButton,
                  notNow: pick("not_now_text") ?? retention.dismiss,
              }
            : {
                  title: pick("title") ?? system?.title ?? lib.title,
                  message: pick("message") ?? (system ? (ios ? lib.ios.message : "") : lib.message),
                  // No iPhone o botão antes do pedido do sistema não diz "permitir" nem "ativar" (P-001).
                  button: pick("button_text") ?? (ios ? lib.iosButton : system ? lib.android.allow : lib.button),
                  notNow: pick("not_now_text") ?? (system && !ios ? lib.android.deny : retention.dismiss),
              };
    const withApp = (text: string): string => text.split("{app}").join(appName);
    const chosen = chosenColors(settings, dark);
    return {
        title: withApp(texts.title),
        titleParts: texts.title
            .split(/(\{app\})/)
            .filter(Boolean)
            .map((part) => ({text: withApp(part), app: part === "{app}"})),
        message: withApp(texts.message),
        button: withApp(texts.button),
        notNow: withApp(texts.notNow),
        now: lib.now,
        // Sem o nome do app, que costuma ter letra latina.
        rtl: STARTS_RTL.test(texts.title.split("{app}").join("")),
        dark,
        icon: settings.icon ?? (settings.type === "notification" ? "app" : system && ios ? "none" : "bell"),
        colors: buildColors(chosen, dark, settings.backgroundEffect === "blur" || settings.backgroundEffect === "glass", seedColor),
        chosen,
    };
}
