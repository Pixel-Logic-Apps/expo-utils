// ExpoUtilsLayout repassa ao Utils.prepare as opções dos diálogos da abertura (umpDialogOnOpen, attDialogOnOpen,
// pushDialogOnOpen ou o nome antigo fcmTrackingAllowed, dialogOrder e appDialogsAfterOpen) e o app open da abertura
// (appOpenOnLaunch), e só segue o boot (onReady, volta ao app, promoção) quando o prepare termina. Os hooks do React rodam na
// hora (o efeito do boot sai no 1º render) e, com o app ainda não pronto, o componente devolve null: nada é desenhado.
import {expect, mock, test} from "bun:test";

const stub = () => () => {};
const resolved = (value?: any) => () => Promise.resolve(value);
const prepared: any[] = [];
const pushDefaults: any[] = [];
// O prepare da vez (com o app open da abertura, ele só termina quando o anúncio sai) e o que o boot chamou depois dele.
let preparing: Promise<void> = Promise.resolve();
let after: string[] = [];

mock.module("react", () => ({
    default: {Fragment: "Fragment"},
    Fragment: "Fragment",
    useEffect: (effect: () => void) => {
        effect();
    },
    useState: (initial: any) => [initial, stub()],
    useRef: (initial: any) => ({current: initial}),
}));
mock.module("react/jsx-runtime", () => ({jsx: () => null, jsxs: () => null, Fragment: "Fragment"}));
mock.module("react-native", () => ({View: "View"}));
mock.module("expo-router", () => ({usePathname: () => "/"}));
mock.module("expo-splash-screen", () => ({setOptions: stub(), preventAutoHideAsync: resolved()}));
mock.module("../utils/Utils", () => ({
    default: {
        startBootRequests: stub(),
        prepare: (_setAppIsReady: any, _appConfig: any, _appStrings: any, options: any) => {
            prepared.push(options);
            return preparing;
        },
        handleReady: stub(),
    },
    initHotUpdater: resolved(),
    expoUtilsWarn: stub(),
}));
mock.module("../utils/appopen-ads", () => ({setupAppOpenListener: () => after.push("volta ao app")}));
mock.module("../utils/ask-for-review", () => ({default: () => null, AskForReviewEvents: {onShowPopup: () => stub()}}));
mock.module("../utils/modal-promotional-content", () => ({
    default: () => null,
    usePromotional: () => ({visible: false, show: () => after.push("promoção"), hide: stub()}),
}));
mock.module("../utils/retention-modal", () => ({RetentionModalSlot: () => null}));
mock.module("../utils/blur-surface", () => ({BlurBehind: () => null}));
mock.module("../utils/push-prompt", () => ({setPushPromptDefaults: (defaults: any) => pushDefaults.push(defaults)}));
mock.module("../utils/use-config-version", () => ({useConfigVersion: () => 0}));

const {ExpoUtilsLayout} = await import("../utils/ExpoUtilsLayout");

const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
};
const boot = async (props: Record<string, any>) => {
    expect(ExpoUtilsLayout({appConfig: {}, appStrings: {}, children: null, ...props} as any)).toBeNull();
    await flush();
    return prepared.at(-1);
};

test("repassa dialogOrder e appDialogsAfterOpen ao prepare", async () => {
    expect(await boot({dialogOrder: ["att", "push", "ump"], appDialogsAfterOpen: true})).toEqual({
        umpDialogOnOpen: undefined,
        attDialogOnOpen: undefined,
        pushDialogOnOpen: undefined,
        dialogOrder: ["att", "push", "ump"],
        appDialogsAfterOpen: true,
    });
});

test("sem as props novas: nada muda (o prepare usa os padrões)", async () => {
    expect(await boot({attDialogOnOpen: false, fcmTrackingAllowed: false})).toEqual({
        umpDialogOnOpen: undefined,
        attDialogOnOpen: false,
        pushDialogOnOpen: false, // o nome antigo continua valendo
        dialogOrder: undefined,
        appDialogsAfterOpen: undefined,
        appOpenOnLaunch: undefined,
    });
});

test("appOpenOnLaunch: repassado, e o onReady, a volta ao app e a promoção só vêm depois do anúncio da abertura", async () => {
    let adClosed: () => void = () => {};
    preparing = new Promise((resolve) => (adClosed = resolve));
    after = [];
    expect((await boot({appOpenOnLaunch: true, onReady: () => after.push("onReady")})).appOpenOnLaunch).toBe(true);
    expect(after).toEqual([]);
    adClosed();
    await flush();
    expect(after).toEqual(["onReady", "volta ao app", "promoção"]);
});

test("pushPrompt: vira o padrão do app para o convite das notificações, antes do prepare", async () => {
    pushDefaults.length = 0;
    await boot({});
    expect(pushDefaults).toEqual([]);
    const pushPrompt = {type: "bottomsheet", colors: {button: "#FFD400"}};
    prepared.length = 0;
    preparing = new Promise(() => {});
    void boot({pushPrompt});
    expect(pushDefaults).toEqual([pushPrompt]);
    expect(prepared.length).toBe(0); // o prepare ainda nem começou
});
