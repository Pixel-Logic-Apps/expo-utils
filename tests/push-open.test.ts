// Toque numa notificação (utils/push-open.ts e o boot do Utils): o que abriu o app espera o layout montar; o mesmo toque que
// chega pelos dois caminhos do iPhone abre uma vez só; com o app aberto, o alerta leva o título da notificação e o botão que
// abre. Junto: o token da Apple que não chegou é tentado de novo, e o fetchRemoteConfig não mexe na config da sessão.
// Importa o Utils.ts de verdade, com as dependências mockadas; cada teste usa uma instância nova dos módulos.
import {afterAll, beforeAll, beforeEach, describe, expect, jest, mock, test} from "bun:test";

const stub = () => () => {};
const resolved = (value?: any) => () => Promise.resolve(value);
const flush = async () => {
    for (let i = 0; i < 100; i++) await Promise.resolve();
};

type Button = {text: string; style?: string; onPress?: () => void};
const state = {
    initial: null as any, // a notificação que abriu o app; o iPhone entrega uma vez só
    queued: null as any, // o mesmo toque, na fila de eventos do nativo até alguém ouvir
    tap: null as ((message: any) => void) | null, // onNotificationOpenedApp
    receive: null as ((message: any) => void) | null, // onMessage
    alerts: [] as Array<{title: string; body?: string; buttons: Button[]}>,
    events: [] as Array<{name: string; params: any}>,
    apnsToken: "apns" as string | null,
    apnsReads: 0,
    topics: [] as string[],
    rcScreens: {} as Record<string, any>,
    rcFail: false,
    storage: new Map<string, string>(),
};

mock.module("react-native", () => ({
    Alert: {alert: (title: string, body: string | undefined, buttons: Button[]) => state.alerts.push({title, body, buttons})},
    AppState: {currentState: "active", addEventListener: () => ({remove: () => {}})},
    Platform: {OS: "ios", Version: "26.5", select: (o: any) => o.ios ?? o.default},
    Linking: {openURL: resolved(), canOpenURL: resolved(true)},
    LogBox: {ignoreLogs: stub(), ignoreAllLogs: stub()},
    DevSettings: {addMenuItem: stub()},
    PermissionsAndroid: {check: resolved(false), request: resolved("granted"), PERMISSIONS: {}, RESULTS: {}},
    NativeModules: {},
    NativeEventEmitter: class {
        addListener() {
            return {remove: () => {}};
        }
    },
}));
mock.module("expo-tracking-transparency", () => ({
    getTrackingPermissionsAsync: resolved({status: "undetermined"}),
    requestTrackingPermissionsAsync: resolved({status: "undetermined"}),
}));
mock.module("react-native-fbsdk-next", () => ({Settings: {initializeSDK: stub(), setAppID: stub(), setAdvertiserIDCollectionEnabled: stub(), setAdvertiserTrackingEnabled: resolved()}}));
mock.module("@react-native-firebase/messaging", () => ({
    hasPermission: () => Promise.resolve(-1),
    getMessaging: () => ({}),
    requestPermission: resolved(1),
    onMessage: (_messaging: any, listener: (message: any) => void) => {
        state.receive = listener;
    },
    subscribeToTopic: (_messaging: any, topic: string) => {
        state.topics.push(topic);
        return Promise.resolve();
    },
    getToken: resolved("fcm"),
    setBackgroundMessageHandler: stub(),
    experimentalSetDeliveryMetricsExportedToBigQueryEnabled: resolved(),
    registerDeviceForRemoteMessages: resolved(),
    isDeviceRegisteredForRemoteMessages: () => true,
    getAPNSToken: () => {
        state.apnsReads++;
        return Promise.resolve(state.apnsToken);
    },
    // Como o RNFB no iPhone: o evento que chegou sem ninguém ouvindo fica na fila e sai para o 1º ouvinte.
    onNotificationOpenedApp: (_messaging: any, listener: (message: any) => void) => {
        state.tap = listener;
        if (state.queued) listener(state.queued);
        state.queued = null;
    },
    getInitialNotification: () => {
        const message = state.initial;
        state.initial = null;
        return Promise.resolve(message);
    },
}));
mock.module("@react-native-firebase/remote-config", () => ({
    getRemoteConfig: () => ({setConfigSettings: resolved(), setDefaults: resolved()}),
    fetchAndActivate: () => (state.rcFail ? Promise.reject(new Error("throttled")) : Promise.resolve(true)),
    getValue: () => ({asString: () => ""}),
}));
mock.module("@react-native-firebase/app", () => ({getApp: () => ({})}));
mock.module("../utils/settings", () => ({
    readRemoteConfigBlocks: () => ({utils: {is_ads_enabled: true}, screens: state.rcScreens, source: "screens"}),
    mergeRemoteConfigBlocks: (utils: any, screens: any) => ({...screens, ...utils}),
}));
mock.module("../utils/attribution", () => ({runAttributionPhase1: resolved(), runAttributionPhase2: resolved(), setRcAttributesLate: stub(), refreshAttributionAfterAtt: resolved()}));
mock.module("../utils/analytics", () => ({
    logUtilsEvent: (name: string, params?: Record<string, any>) => state.events.push({name, params}),
    setUtilsUserProperty: stub(),
}));
mock.module("@react-native-async-storage/async-storage", () => ({
    default: {
        getItem: (key: string) => Promise.resolve(state.storage.get(key) ?? null),
        setItem: (key: string, value: string) => {
            state.storage.set(key, value);
            return Promise.resolve();
        },
    },
}));
mock.module("expo-splash-screen", () => ({hideAsync: resolved(), preventAutoHideAsync: resolved(), setOptions: stub()}));
mock.module("expo-localization", () => ({getLocales: () => [{languageCode: "pt", regionCode: "BR"}]}));
mock.module("expo-application", () => ({nativeApplicationVersion: "1.0.0", nativeBuildVersion: "1", applicationId: "com.exemplo"}));
mock.module("expo-device", () => ({isDevice: true}));
mock.module("@microsoft/react-native-clarity", () => ({initialize: stub(), LogLevel: {}}));
mock.module("react-native-purchases", () => ({
    default: {isConfigured: resolved(false), getCustomerInfo: resolved({}), configure: stub(), setLogLevel: stub(), addCustomerInfoUpdateListener: stub()},
    LOG_LEVEL: {},
}));
mock.module("expo-dev-menu", () => ({registerDevMenuItems: resolved()}));
mock.module("react-native-google-mobile-ads", () => ({
    default: () => ({initialize: resolved([])}),
    AdsConsent: {gatherConsent: resolved({canRequestAds: true, status: "NOT_REQUIRED"})},
    AdsConsentDebugGeography: {},
}));
mock.module("expo-tiktok-ads-events", () => ({default: {}, TikTokStandardEvents: {}, TikTokWaitForConfig: {}}));
mock.module("../utils/hot-updater", () => ({initHotUpdater: resolved()}));
mock.module("../utils/config-integrity", () => ({reportConfigIntegrity: resolved()}));
mock.module("../utils/AdPlacementTracker", () => ({setBlocklist: stub(), getCurrentRoute: () => "unknown"}));
mock.module("../utils/PremiumUtils", () => ({PremiumUtils: {getIsPremiumStatus: resolved(false)}}));
mock.module("../utils/link-in-bio", () => ({trackLinkInBioInstall: resolved()}));
mock.module("../utils/ad-revenue", () => ({initAdRevenue: stub()}));
mock.module("../utils/rc-status", () => ({getRevenueCatStatus: stub(), syncRcStatus: resolved()}));
mock.module("../utils/retention-events", () => ({showRetentionPreview: stub()}));
mock.module("../utils/appopen-ads", () => ({startLaunchAppOpen: () => null}));

(globalThis as any).__DEV__ = false;
(globalThis as any).disableExpoUtilsWarnings = true;
(globalThis as any).disableExpoUtilsLogs = true;
const realFetch = globalThis.fetch;
(globalThis as any).fetch = () => Promise.resolve({json: async () => ({results: [{version: "1.0.0"}]})});

// O push-open é um só (o Utils importa sem sufixo): o fim de cada teste para de ouvir e esvazia o toque guardado.
const pushOpen = await import("../utils/push-open");
const stops: Array<() => void> = [];
const push = {
    onPushOpened: (...args: Parameters<typeof pushOpen.onPushOpened>) => {
        const stop = pushOpen.onPushOpened(...args);
        stops.push(stop);
        return stop;
    },
};
let serial = 0;
const load = async () => (await import(`../utils/Utils.ts?push=${++serial}`)) as typeof import("../utils/Utils");
const boot = async (Utils: any) => {
    await Utils.prepare(() => {}, {expo: {slug: "exemplo", plugins: []}} as any, {} as any);
    await flush();
};
const message = (id: string, data: Record<string, unknown> = {rota: "/calendario"}) => ({
    messageId: id,
    data,
    notification: {title: "Amanhã é o dia do final 3", body: "Toque para ver o mês inteiro."},
});
const opened = () => state.events.filter((event) => event.name === "push_opened").map((event) => [event.params.fcm_message_id, event.params.open_state]);

beforeAll(() => jest.useFakeTimers());
afterAll(() => {
    jest.useRealTimers();
    globalThis.fetch = realFetch;
});
beforeEach(() => {
    stops.splice(0).forEach((stop) => stop());
    pushOpen.onPushOpened(() => {})();
    jest.clearAllTimers();
    state.storage.clear();
    Object.assign(state, {initial: null, queued: null, tap: null, receive: null, alerts: [], events: [], apnsToken: "apns", apnsReads: 0, topics: [], rcScreens: {}, rcFail: false});
});

describe("toque com o app fechado", () => {
    test("fica guardado até o layout ouvir, mesmo depois de a lib ler a notificação inicial; uma vez só", async () => {
        state.initial = message("a");
        const {default: Utils} = await load();
        await boot(Utils);
        expect(opened()).toEqual([["a", "quit"]]);
        const open = jest.fn();
        push.onPushOpened(open);
        expect(open.mock.calls.map(([m]: any) => m.data.rota)).toEqual(["/calendario"]);
        const second = jest.fn();
        push.onPushOpened(second);
        expect(second).not.toHaveBeenCalled();
    });

    test("no iPhone o mesmo toque vem pelos dois caminhos: abre e conta uma vez, como `quit`", async () => {
        state.initial = message("b");
        state.queued = message("b");
        const {default: Utils} = await load();
        const open = jest.fn();
        push.onPushOpened(open);
        await boot(Utils);
        expect(open).toHaveBeenCalledTimes(1);
        expect(opened()).toEqual([["b", "quit"]]);
    });

    test("é ouvido antes do token da Apple: sem ele, o toque chega do mesmo jeito", async () => {
        state.initial = message("c");
        state.apnsToken = null;
        const {default: Utils} = await load();
        const open = jest.fn();
        push.onPushOpened(open);
        await boot(Utils);
        expect(state.topics).toEqual([]);
        expect(open).toHaveBeenCalledTimes(1);
    });
});

test("app em 2º plano: cada toque novo abre; quem parou de ouvir não recebe", async () => {
    const {default: Utils} = await load();
    await boot(Utils);
    const open = jest.fn();
    const stop = push.onPushOpened(open);
    state.tap!(message("d"));
    state.tap!(message("e"));
    await flush();
    expect(open).toHaveBeenCalledTimes(2);
    expect(opened()).toEqual([
        ["d", "background"],
        ["e", "background"],
    ]);
    stop();
    state.tap!(message("f"));
    expect(open).toHaveBeenCalledTimes(2);
});

describe("notificação com o app aberto", () => {
    test("o alerta leva o título e o texto dela; `Ver` abre e conta, `Fechar` não", async () => {
        const {default: Utils} = await load();
        await boot(Utils);
        const open = jest.fn();
        push.onPushOpened(open, ({data}) => !!data?.rota);
        state.receive!(message("g"));
        await flush();
        const [{title, body, buttons}] = state.alerts;
        expect([title, body]).toEqual(["Amanhã é o dia do final 3", "Toque para ver o mês inteiro."]);
        expect(buttons.map((button) => button.text)).toEqual(["Fechar", "Ver"]);
        expect(open).not.toHaveBeenCalled();
        buttons[1].onPress!();
        await flush();
        expect(open).toHaveBeenCalledTimes(1);
        expect(opened()).toEqual([["g", "foreground"]]);

        state.receive!(message("h"));
        await flush();
        state.alerts[1].buttons[0].onPress!();
        await flush();
        expect(open).toHaveBeenCalledTimes(1);
    });

    test("sem quem abra, ou com mensagem que não leva a nenhuma tela: só o OK; sem título, o texto padrão", async () => {
        const {default: Utils} = await load();
        await boot(Utils);
        state.receive!({messageId: "i", notification: {body: "Oi"}});
        await flush();
        expect([state.alerts[0].title, state.alerts[0].buttons.map((button) => button.text)]).toEqual(["Nova Mensagem", ["OK"]]);
        state.alerts[0].buttons[0].onPress!();
        push.onPushOpened(() => {}, ({data}) => !!data?.rota);
        state.receive!(message("j", {}));
        await flush();
        expect(state.alerts[1].buttons.map((button) => button.text)).toEqual(["OK"]);
    });
});

describe("token da Apple (ensureApnsReady)", () => {
    // A espera tem timers de 300 ms a 2 s: anda o relógio até ela responder.
    const settle = async (answer: Promise<boolean>) => {
        let value: boolean | undefined;
        answer.then((ready) => (value = ready));
        for (let i = 0; i < 20 && value === undefined; i++) {
            await flush();
            jest.advanceTimersByTime(2000);
        }
        await flush();
        return value;
    };

    test("não chegou: a próxima chamada tenta de novo; chegou: vale a sessão inteira", async () => {
        const {default: Utils} = await load();
        state.apnsToken = null;
        expect(await settle(Utils.ensureApnsReady())).toBe(false);
        state.apnsToken = "apns";
        expect(await settle(Utils.ensureApnsReady())).toBe(true);
        const reads = state.apnsReads;
        expect(await settle(Utils.ensureApnsReady())).toBe(true);
        expect(state.apnsReads).toBe(reads);
    });

    test("chamadas juntas dividem a mesma tentativa; no simulador, nem pergunta", async () => {
        const {default: Utils} = await load();
        expect(await settle(Promise.all([Utils.ensureApnsReady(), Utils.ensureApnsReady()]).then(([a, b]) => a && b))).toBe(true);
        expect(state.apnsReads).toBe(1);
        mock.module("expo-device", () => ({isDevice: false}));
        const simulator = (await load()).default;
        expect(await settle(simulator.ensureApnsReady())).toBe(false);
        expect(await settle(simulator.ensureApnsReady())).toBe(false);
        expect(state.apnsReads).toBe(1);
        mock.module("expo-device", () => ({isDevice: true}));
    });
});

test("fetchRemoteConfig: devolve os blocos novos e não troca a config da sessão; sem rede, null", async () => {
    state.rcScreens = {calendario: "velho"};
    const {default: Utils, fetchRemoteConfig} = await load();
    await boot(Utils);
    expect((globalThis as any).remoteConfigScreens).toEqual({calendario: "velho"});
    state.rcScreens = {calendario: "novo"};
    expect((await fetchRemoteConfig())?.screens).toEqual({calendario: "novo"});
    expect((globalThis as any).remoteConfigScreens).toEqual({calendario: "velho"});
    state.rcFail = true;
    expect(await fetchRemoteConfig()).toBeNull();
});
