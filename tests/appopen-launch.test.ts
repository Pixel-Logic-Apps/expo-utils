// App open na abertura (opção appOpenOnLaunch do prepare, ou appopen_on_launch_enabled no Remote Config): Utils.prepare e
// utils/appopen-ads.tsx de verdade, uma instância nova de cada por abertura, com o SDK de anúncios, o UMP, o ATT e o
// AppState simulados. O trace guarda, na ordem, o que a abertura chama: o anúncio só pode aparecer antes do "app:liberado".
// No fim, as leituras do app (isAppOpenOnScreen e whenLaunchAppOpenSettled).
import {afterAll, beforeAll, beforeEach, describe, expect, jest, mock, test} from "bun:test";
import {holdAppOpen, lastFullscreenAdClosedAt} from "../utils/fullscreen-guard";

const stub = () => () => {};
const resolved = (value?: any) => () => Promise.resolve(value);
const never = <T>() => new Promise<T>(() => {});

const UNIT = "ca-app-pub-1/appopen";
// O que a cadeia da abertura grava (UMP|ATT|notificação). Vazio = 1ª abertura da vida do app.
const CONSENT_KEY = "@expo_utils_consent";

const state = {
    os: "android" as "ios" | "android",
    appState: "active",
    premium: false,
    att: "granted",
    storage: new Map<string, string>(),
    ump: {status: "NOT_REQUIRED", canRequestAds: true}, // o que o SDK guardou da sessão anterior
    umpUpdate: (() => Promise.resolve({status: "NOT_REQUIRED", canRequestAds: true})) as () => Promise<any>, // consulta desta sessão
    initialize: (() => Promise.resolve([])) as () => Promise<any>,
    showFails: false,
    rcUtils: {} as Record<string, any>,
    storeVersion: "1.0.0",
    revenue: [] as Array<[string, string]>,
};
const appStateListeners = new Set<(next: string) => void>();
let trace: string[] = [];
const log = (entry: string) => trace.push(entry);
const warns: string[] = [];

const changeAppState = (next: string) => {
    state.appState = next; // o RN atualiza o currentState antes de chamar os ouvintes
    for (const listener of [...appStateListeners]) listener(next);
};

class FakeAd {
    static created: FakeAd[] = [];
    loaded = false;
    private listeners = new Map<string, Set<(payload?: any) => void>>();
    constructor(public unitId: string) {
        FakeAd.created.push(this);
    }
    addAdEventListener(type: string, listener: (payload?: any) => void) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(listener);
        return () => this.listeners.get(type)?.delete(listener);
    }
    removeAllListeners() {
        this.listeners.clear();
    }
    load() {
        log("anuncio:carrega");
    }
    show() {
        log("anuncio:mostra");
        return state.showFails ? Promise.reject(new Error("show failed")) : Promise.resolve();
    }
    emit(type: string, payload?: any) {
        if (type === "loaded") this.loaded = true;
        if (type === "closed" || type === "error") this.loaded = false;
        for (const listener of [...(this.listeners.get(type) ?? [])]) listener(payload);
    }
    // No Android o anúncio é outra Activity: a do app pausa (AppState background) até ele fechar. No iPhone, não muda nada.
    async open() {
        if (state.os === "android") changeAppState("background");
        this.emit("opened");
        await flush();
    }
    async close() {
        this.emit("closed");
        if (state.os === "android") changeAppState("active");
        await flush();
    }
}

mock.module("react-native", () => ({
    Alert: {alert: stub()},
    StatusBar: {setHidden: stub()},
    AppState: {
        get currentState() {
            return state.appState;
        },
        addEventListener: (_type: string, listener: (next: string) => void) => {
            appStateListeners.add(listener);
            return {remove: () => appStateListeners.delete(listener)};
        },
    },
    Platform: {
        get OS() {
            return state.os;
        },
        Version: 34,
        select: (o: any) => o[state.os] ?? o.default,
    },
    Linking: {openURL: resolved(), canOpenURL: resolved(true)},
    LogBox: {ignoreLogs: stub(), ignoreAllLogs: stub()},
    DevSettings: {addMenuItem: stub(), reload: stub()},
    PermissionsAndroid: {check: resolved(true), request: resolved("granted"), PERMISSIONS: {}, RESULTS: {GRANTED: "granted"}},
    NativeModules: {},
    NativeEventEmitter: class {
        addListener() {
            return {remove: () => {}};
        }
    },
}));
mock.module("expo-tracking-transparency", () => ({
    getTrackingPermissionsAsync: () => Promise.resolve({status: state.att}),
    requestTrackingPermissionsAsync: () => Promise.resolve({status: state.att}),
}));
const adsSdk = (version: string) => ({
    default: () => ({
        initialize: () => {
            log("sdk:initialize");
            return state.initialize();
        },
    }),
    AdsConsent: {
        requestInfoUpdate: () => {
            log("ump:consulta");
            return state.umpUpdate();
        },
        getConsentInfo: () => {
            log("ump:guardado");
            return Promise.resolve(state.ump);
        },
        loadAndShowConsentFormIfRequired: () => {
            log("ump:formulario");
            return Promise.resolve({status: "NOT_REQUIRED", canRequestAds: true});
        },
    },
    AdsConsentDebugGeography: {},
    SDK_VERSION: version,
    AdEventType: {LOADED: "loaded", ERROR: "error", OPENED: "opened", PAID: "paid", CLICKED: "clicked", CLOSED: "closed"},
    AppOpenAd: {createForAdRequest: (unitId: string) => new FakeAd(unitId)},
});
const useSdk = (version: string) => mock.module("react-native-google-mobile-ads", () => adsSdk(version));
useSdk("17.5.0");
mock.module("@react-native-firebase/messaging", () => ({
    hasPermission: () => Promise.resolve(-1),
    getMessaging: stub(),
    requestPermission: resolved(1),
    onMessage: stub(),
    subscribeToTopic: resolved(),
    getToken: resolved(),
    setBackgroundMessageHandler: stub(),
    experimentalSetDeliveryMetricsExportedToBigQueryEnabled: resolved(),
    registerDeviceForRemoteMessages: resolved(),
    isDeviceRegisteredForRemoteMessages: () => true,
    getAPNSToken: resolved("apns"),
    onNotificationOpenedApp: stub(),
    getInitialNotification: resolved(null),
}));
mock.module("@react-native-firebase/remote-config", () => ({
    getRemoteConfig: () => ({setConfigSettings: resolved(), setDefaults: resolved()}),
    fetchAndActivate: resolved(),
    getValue: (_rc: any, key: string) => ({asString: () => (key === "settings" ? JSON.stringify({utils: state.rcUtils, screens: {}}) : "")}),
}));
mock.module("@react-native-firebase/app", () => ({getApp: () => ({})}));
mock.module("@react-native-async-storage/async-storage", () => ({
    default: {
        getItem: (key: string) => Promise.resolve(state.storage.get(key) ?? null),
        setItem: (key: string, value: string) => {
            state.storage.set(key, value);
            return Promise.resolve();
        },
    },
}));
mock.module("react-native-fbsdk-next", () => ({Settings: {initializeSDK: stub(), setAppID: stub(), setAdvertiserIDCollectionEnabled: stub(), setAdvertiserTrackingEnabled: resolved()}}));
mock.module("react-native-purchases", () => ({
    default: {isConfigured: resolved(false), getCustomerInfo: resolved({}), configure: stub(), setLogLevel: stub(), setLogHandler: stub(), addCustomerInfoUpdateListener: stub()},
    LOG_LEVEL: {},
}));
mock.module("expo-splash-screen", () => ({hideAsync: resolved(), preventAutoHideAsync: resolved(), setOptions: stub()}));
mock.module("expo-localization", () => ({getLocales: () => [{languageCode: "pt", regionCode: "BR"}]}));
mock.module("expo-application", () => ({nativeApplicationVersion: "1.0.0", nativeBuildVersion: "1", applicationId: "com.exemplo"}));
mock.module("expo-device", () => ({isDevice: true}));
mock.module("@microsoft/react-native-clarity", () => ({initialize: stub(), LogLevel: {}}));
mock.module("expo-dev-menu", () => ({registerDevMenuItems: resolved()}));
mock.module("expo-tiktok-ads-events", () => ({default: {}, TikTokStandardEvents: {}, TikTokWaitForConfig: {}}));
mock.module("../utils/i18n", () => ({getLocalizedMessages: () => ({})}));
mock.module("../utils/hot-updater", () => ({initHotUpdater: resolved()}));
mock.module("../utils/config-integrity", () => ({reportConfigIntegrity: resolved()}));
mock.module("../utils/PremiumUtils", () => ({
    PremiumUtils: {
        getIsPremiumStatus: () => {
            log("premium");
            return Promise.resolve(state.premium);
        },
    },
}));
mock.module("../utils/link-in-bio", () => ({trackLinkInBioInstall: resolved()}));
mock.module("../utils/analytics", () => ({
    logUtilsEvent: (name: string, params?: any) => {
        if (name === "expo_utils_warn") warns.push(String(params?.message));
    },
    setUtilsUserProperty: stub(),
}));
mock.module("../utils/ad-revenue", () => ({
    initAdRevenue: stub(),
    logAdRevenue: (format: string, placement: string) => state.revenue.push([format, placement]),
}));
mock.module("../utils/attribution", () => ({runAttributionPhase1: resolved(), runAttributionPhase2: resolved(), setRcAttributesLate: stub(), refreshAttributionAfterAtt: resolved()}));
mock.module("../utils/push-analytics", () => ({logPushOpened: stub(), logPushReceived: stub()}));
mock.module("../utils/rc-status", () => ({getRevenueCatStatus: stub(), syncRcStatus: resolved()}));
mock.module("../utils/retention-events", () => ({showRetentionPreview: stub()}));

// Utils e appopen-ads se importam: o import de cada um aponta para a instância da abertura em teste.
let lib: any = null;
let appOpen: any = null;
const UTILS_USED = ["expoUtilsLog", "expoUtilsWarn", "hasFormAfterOthers", "isAdsConsentReady", "isAttPending", "waitAttFlowDone", "whenAdsConsentReady", "whenConsentFlowDone"];
mock.module("../utils/Utils", () => Object.fromEntries(UTILS_USED.map((name) => [name, (...args: any[]) => lib[name](...args)])));
mock.module("../utils/appopen-ads", () => ({startLaunchAppOpen: (...args: any[]) => appOpen.startLaunchAppOpen(...args)}));

(globalThis as any).__DEV__ = false;
(globalThis as any).disableExpoUtilsWarnings = true;
(globalThis as any).disableExpoUtilsLogs = true;
const realFetch = globalThis.fetch;
(globalThis as any).fetch = () =>
    Promise.resolve({status: 200, json: async () => ({results: [{version: state.storeVersion}]}), text: async () => `"141":[[["${state.storeVersion}"]]]`});

const appConfig = {expo: {slug: "exemplo", plugins: []}};
const appStrings = {adUnits: {appOpen: UNIT}} as any;
const ON = {appOpenOnLaunch: true};

const flush = async () => {
    for (let i = 0; i < 200; i++) await Promise.resolve();
};
const advance = async (ms: number) => {
    await flush();
    jest.advanceTimersByTime(ms);
    await flush();
};
const ads = () => FakeAd.created;
const isReady = () => trace.includes("app:liberado");
/** Avisos deste assunto (o boot dos testes também avisa que não há chave do RevenueCat). */
const adWarns = () => warns.filter((message) => /appopen|handleReady/i.test(message));

let serial = 0;
/** Instâncias novas dos dois módulos, como numa abertura do zero: sem timers, ouvintes nem anúncios da anterior. */
const load = async () => {
    const id = ++serial;
    jest.clearAllTimers();
    appStateListeners.clear();
    trace = [];
    FakeAd.created = [];
    appOpen = await import(`../utils/appopen-ads.tsx?abertura=${id}`);
    lib = await import(`../utils/Utils.ts?abertura=${id}`);
};
/** Abre o app como o layout: o prepare e, quando ele libera, o ouvinte da volta. Não espera o prepare: o anúncio o segura. */
const open = async (options?: any, strings: any = appStrings) => {
    await load();
    void lib.default
        .prepare((value: boolean) => log(value ? "app:liberado" : "app:preso"), appConfig, strings, options)
        .then(() => appOpen.setupAppOpenListener());
    await flush();
};
const leaveAndReturn = async () => {
    changeAppState("background");
    await flush();
    changeAppState("active");
    await flush();
};

beforeAll(() => jest.useFakeTimers());
afterAll(() => {
    jest.useRealTimers();
    globalThis.fetch = realFetch;
});
let day = 0;
beforeEach(() => {
    jest.setSystemTime(new Date(Date.UTC(2026, 11, 1 + day++))); // um dia por teste: a pausa de um não vaza para o outro
    for (const key of ["isAdsEnabled", "remoteConfigUtils", "remoteConfigs", "remoteConfigScreens", "adUnits", "adsDisabledByStoreGate"]) delete (globalThis as any)[key];
    Object.assign(state, {
        os: "android",
        appState: "active",
        premium: false,
        att: "granted",
        storage: new Map([[CONSENT_KEY, "not_required|granted|granted"]]),
        ump: {status: "NOT_REQUIRED", canRequestAds: true},
        umpUpdate: () => Promise.resolve({status: "NOT_REQUIRED", canRequestAds: true}),
        initialize: () => Promise.resolve([]),
        showFails: false,
        rcUtils: {},
        storeVersion: "1.0.0",
        revenue: [],
    });
    warns.length = 0;
});

describe("desligado (o padrão): a abertura de sempre", () => {
    test("sem a opção e sem a chave, no formato novo e no antigo: libera no fim do boot, sem UMP, initialize nem anúncio antes", async () => {
        for (const options of [undefined, {}, {pushDialogOnOpen: false}, {appOpenOnLaunch: false}, {appOpenOnLaunch: undefined}, true, false]) {
            await open(options);
            expect(trace).toEqual(["app:liberado"]);
            expect(ads()).toHaveLength(0);
            expect(jest.getTimerCount()).toBe(2); // os de antes: o teto do Remote Config e o aviso do handleReady
        }
    });

    test("appopen_on_launch_enabled false no Remote Config vence a opção do app", async () => {
        state.rcUtils = {appopen_on_launch_enabled: false};
        await open(ON);
        expect(trace).toEqual(["app:liberado"]);
    });

    test("valor inválido na chave não liga nem desliga: vale a opção do app", async () => {
        state.rcUtils = {appopen_on_launch_enabled: "true"};
        await open();
        expect(trace).toEqual(["app:liberado"]);
        await open(ON);
        expect(trace).toContain("anuncio:carrega");
    });
});

describe("ligado: sobre o carregamento, e o app só aparece depois", () => {
    test("premium, consentimento guardado, initialize, carga e exibição, nessa ordem; libera quando fecha", async () => {
        await open(ON);
        const before = ["premium", "ump:consulta", "ump:guardado", "sdk:initialize", "anuncio:carrega"];
        expect(trace).toEqual(before);
        expect(ads()[0].unitId).toBe(UNIT);
        ads()[0].emit("loaded");
        await flush();
        await ads()[0].open();
        await advance(60_000); // a pessoa deixa o anúncio na tela
        expect(trace).toEqual([...before, "anuncio:mostra"]);
        await ads()[0].close();
        expect(trace).toEqual([...before, "anuncio:mostra", "app:liberado"]);
        expect(adWarns()).toEqual([]);
    });

    test("a cadeia da abertura usa o mesmo initialize e só começa depois do anúncio", async () => {
        await open(ON);
        ads()[0].emit("loaded");
        await flush();
        await ads()[0].open();
        await ads()[0].close();
        trace = [];
        lib.default.handleReady();
        await flush();
        expect(trace.slice(0, 3)).toEqual(["premium", "ump:consulta", "ump:formulario"]);
        expect(trace).not.toContain("sdk:initialize");
    });

    test("desligado, o initialize continua sendo o da cadeia", async () => {
        await open();
        lib.default.handleReady();
        await flush();
        expect(trace).toEqual(["app:liberado", "premium", "ump:consulta", "ump:formulario", "sdk:initialize"]);
    });

    test("appopen_on_launch_enabled true liga sem a opção do app", async () => {
        state.rcUtils = {appopen_on_launch_enabled: true};
        await open();
        expect(trace).toContain("anuncio:carrega");
        expect(isReady()).toBe(false);
    });

    test("initialize que demora: o pedido de anúncio espera por ele", async () => {
        let ready: (value: any) => void = () => {};
        state.initialize = () => new Promise((resolve) => (ready = resolve));
        await open(ON);
        await advance(1500);
        expect(ads()).toHaveLength(0);
        ready([]);
        await flush();
        expect(ads()).toHaveLength(1);
    });

    test("rede de mediação que não termina de subir: passada a metade da espera, pede com as que já subiram e mostra", async () => {
        state.initialize = never;
        await open(ON);
        await advance(1999);
        expect(ads()).toHaveLength(0);
        await advance(1);
        expect(ads()).toHaveLength(1);
        ads()[0].emit("loaded");
        await flush();
        expect(trace.slice(-1)).toEqual(["anuncio:mostra"]);
        expect(isReady()).toBe(false);
        await ads()[0].open();
        await ads()[0].close();
        expect(isReady()).toBe(true);
    });

    test("a metade conta a espera do Remote Config e começa antes do consentimento", async () => {
        state.rcUtils = {appopen_on_launch_max_wait_seconds: 10};
        state.initialize = never;
        state.storage.set(CONSENT_KEY, "error|granted|granted");
        state.ump = {status: "UNKNOWN", canRequestAds: false};
        let answer: (value: any) => void = () => {};
        state.umpUpdate = () => new Promise((resolve) => (answer = resolve));
        await open(ON);
        await advance(3000);
        answer({status: "NOT_REQUIRED", canRequestAds: true});
        await flush();
        expect(trace).toContain("sdk:initialize");
        await advance(1999);
        expect(ads()).toHaveLength(0);
        await advance(1);
        expect(ads()).toHaveLength(1);
    });

    test("receita com o placement fixo da abertura", async () => {
        await open(ON);
        ads()[0].emit("loaded");
        await flush();
        ads()[0].emit("paid", {value: 0.01, currency: "USD"});
        expect(state.revenue).toEqual([["appopen", "launch_appopen_1"]]);
    });

    test("prepare chamado 2x (StrictMode): um anúncio só, e as duas chamadas esperam por ele", async () => {
        await load();
        const {prepare} = lib.default;
        void prepare(() => log("app:liberado"), appConfig, appStrings, ON);
        void prepare(() => log("app:liberado"), appConfig, appStrings, ON);
        await flush();
        expect(ads()).toHaveLength(1);
        expect(isReady()).toBe(false);
        ads()[0].emit("loaded");
        await flush();
        await ads()[0].open();
        await ads()[0].close();
        expect(trace.filter((entry) => entry === "app:liberado")).toHaveLength(2);
    });
});

describe("nunca prende a pessoa", () => {
    test("sem anúncio para mostrar ou exibição que falha: libera na hora, e a próxima volta tenta de novo", async () => {
        await open(ON);
        ads()[0].emit("error", new Error("no fill"));
        await flush();
        expect(isReady()).toBe(true);
        await leaveAndReturn();
        expect(ads()).toHaveLength(2);

        state.showFails = true;
        await open(ON);
        ads()[0].emit("loaded");
        await flush();
        expect(trace.slice(-2)).toEqual(["anuncio:mostra", "app:liberado"]);
    });

    test("espera máxima padrão de 4 s: o que chega depois não aparece por cima do app e fica para a próxima volta", async () => {
        await open(ON);
        await advance(3999);
        expect(isReady()).toBe(false);
        await advance(1);
        expect(isReady()).toBe(true);
        ads()[0].emit("loaded");
        await advance(2000);
        expect(trace).not.toContain("anuncio:mostra");
        // Sem a pré-carga ligada: a volta mostra o guardado, sem outro pedido.
        await leaveAndReturn();
        expect(trace.slice(-1)).toEqual(["anuncio:mostra"]);
        expect(ads()).toHaveLength(1);
    });

    test("appopen_on_launch_max_wait_seconds troca a espera, com teto de 10 s; 0 não mostra; inválido é o padrão", async () => {
        for (const [seconds, ms] of [[2, 2000], [60, 10_000], ["2", 4000], [-1, 4000]] as Array<[any, number]>) {
            state.rcUtils = {appopen_on_launch_max_wait_seconds: seconds};
            await open(ON);
            await advance(ms - 1);
            expect({seconds, pronto: isReady()}).toEqual({seconds, pronto: false});
            await advance(1);
            expect({seconds, pronto: isReady()}).toEqual({seconds, pronto: true});
        }
        state.rcUtils = {appopen_on_launch_max_wait_seconds: 0};
        await open(ON);
        expect(trace).toEqual(["app:liberado"]);
    });

    test("initialize ou consulta do UMP presos: libera na espera máxima e não pede outro anúncio depois", async () => {
        let ready: (value: any) => void = () => {};
        state.initialize = () => new Promise((resolve) => (ready = resolve));
        await open(ON);
        await advance(2000);
        expect(ads()).toHaveLength(1); // o pedido da metade da espera
        await advance(2000);
        expect(isReady()).toBe(true);
        ready([]);
        ads()[0].emit("loaded");
        await flush();
        expect(trace).not.toContain("anuncio:mostra");
        expect(ads()).toHaveLength(1);

        // A consulta que responde depois da espera também não sobe o SDK: agora quem faz isso é a cadeia da abertura.
        state.storage.set(CONSENT_KEY, "error|granted|granted");
        state.ump = {status: "UNKNOWN", canRequestAds: false};
        state.umpUpdate = () => new Promise((resolve) => (ready = resolve));
        await open(ON);
        await advance(4000);
        expect(isReady()).toBe(true);
        ready({status: "NOT_REQUIRED", canRequestAds: true});
        await flush();
        expect(trace).not.toContain("sdk:initialize");
        expect(ads()).toHaveLength(0);
    });

    test("timer suspenso pelo Android (Activity pausada): quem decide no LOADED é a hora", async () => {
        await open(ON);
        jest.setSystemTime(Date.now() + 5000); // passaram 5 s sem o timer disparar
        ads()[0].emit("loaded");
        await flush();
        expect(trace).not.toContain("anuncio:mostra");
        expect(isReady()).toBe(true);
    });

    test("mandou mostrar e o anúncio não abriu: libera em 5 s", async () => {
        await open(ON);
        ads()[0].emit("loaded");
        await advance(4999);
        expect(isReady()).toBe(false);
        await advance(1);
        expect(isReady()).toBe(true);
        expect(adWarns().some((message) => message.includes("não avisou o fim"))).toBe(true);
    });

    test("Android, a pessoa sai com o anúncio na tela e volta pelo ícone (ele some sem avisar): libera 3 s depois da volta", async () => {
        await open(ON);
        ads()[0].emit("loaded");
        await flush();
        await ads()[0].open();
        await advance(5 * 60_000); // na tela, ou a pessoa em outro app: nenhum limite corre
        expect(isReady()).toBe(false);
        changeAppState("active");
        await advance(2999);
        expect(isReady()).toBe(false);
        await advance(1);
        expect(isReady()).toBe(true);
        expect(appStateListeners.size).toBe(1); // só o da volta ao app: os da abertura saíram
        // Vale como fechado: a leitura volta a false na hora e o próximo app open sai depois de 10 s.
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
        await leaveAndReturn();
        expect(ads()).toHaveLength(1);
        await advance(10_000);
        await leaveAndReturn();
        expect(ads()).toHaveLength(2);
    });

    test("anúncio que não tira o app de active (iPhone, ou rede que desenha na mesma tela): sem o aviso de que fechou, 3 min", async () => {
        for (const os of ["ios", "android"] as const) {
            state.os = os;
            await open(ON);
            ads()[0].emit("loaded");
            await flush();
            ads()[0].emit("opened");
            await advance(179_999);
            expect({os, pronto: isReady()}).toEqual({os, pronto: false});
            await advance(1);
            expect({os, pronto: isReady()}).toEqual({os, pronto: true});
        }
    });

    test("iPhone, a pessoa toca no anúncio, vai à App Store e volta: ele ainda está na tela, e o app continua esperando", async () => {
        state.os = "ios";
        await open(ON);
        ads()[0].emit("loaded");
        await flush();
        await ads()[0].open();
        changeAppState("inactive");
        changeAppState("background");
        await advance(60_000);
        changeAppState("active");
        await advance(60_000);
        expect(isReady()).toBe(false);
        await ads()[0].close();
        expect(isReady()).toBe(true);
    });

    test("iPhone com a react-native-google-mobile-ads anterior à 17.3.0 (o aviso de fechar podia se perder): não mostra e avisa", async () => {
        state.os = "ios";
        for (const version of ["16.4.0", "17.0.1", "17.2.0"]) {
            useSdk(version);
            await open(ON);
            expect({version, trace}).toEqual({version, trace: ["app:liberado"]});
        }
        expect(adWarns().some((message) => message.includes("17.3.0"))).toBe(true);
        for (const [os, version] of [["ios", "17.3.0"], ["ios", "18.0.0"], ["android", "16.4.0"], ["ios", "17.5.0"]] as const) {
            state.os = os;
            useSdk(version);
            await open(ON);
            expect({os, version, carrega: trace.includes("anuncio:carrega")}).toEqual({os, version, carrega: true});
        }
    });

    test("erro no caminho (leitura do consentimento falha): libera e avisa", async () => {
        state.umpUpdate = () => {
            throw new Error("sem Activity");
        };
        await open(ON);
        expect(isReady()).toBe(true);
        expect(adWarns().some((message) => message.includes("appOpenOnLaunch"))).toBe(true);
    });

    test("o aviso de que o layout não chamou o handleReady conta do fim do anúncio", async () => {
        await open(ON);
        ads()[0].emit("loaded");
        await flush();
        await ads()[0].open();
        await advance(60_000);
        expect(adWarns()).toEqual([]);
        await ads()[0].close();
        await advance(29_999);
        expect(adWarns()).toEqual([]);
        await advance(1);
        expect(adWarns().some((message) => message.includes("handleReady"))).toBe(true);
    });
});

describe("respeita tudo o que já vale para anúncio", () => {
    const opensWithoutAd = async (strings?: any) => {
        await open(ON, strings);
        expect(isReady()).toBe(true);
        expect(ads()).toHaveLength(0);
        // Nem o SDK de anúncios sobe por causa dele.
        expect(trace).not.toContain("sdk:initialize");
    };

    test("premium, anúncio desligado, trava da loja e sem unitId: o app abre na hora, sem pedir anúncio", async () => {
        state.premium = true;
        await opensWithoutAd();
        state.premium = false;
        state.rcUtils = {is_ads_enabled: false};
        await opensWithoutAd();
        expect(trace).toEqual(["app:liberado"]);
        state.rcUtils = {};
        state.storeVersion = "0.9.0"; // build mais novo que a loja
        await opensWithoutAd();
        expect((globalThis as any).adsDisabledByStoreGate).toBe(true);
        state.storeVersion = "1.0.0";
        delete (globalThis as any).adsDisabledByStoreGate;
        delete (globalThis as any).adUnits;
        await opensWithoutAd({});
    });

    test("ad_blocklist: tudo, o tipo, a abertura ou o placement exato; bloqueio de outra tela não vale", async () => {
        for (const pattern of ["*", "appopen", "launch", "launch_appopen", "launch_appopen_1"]) {
            state.rcUtils = {ad_blocklist: [pattern]};
            await opensWithoutAd();
        }
        state.rcUtils = {ad_blocklist: ["home", "interstitial", "index_appopen"]};
        await open(ON);
        expect(ads()).toHaveLength(1);
    });

    test("1ª abertura da vida do app: não mostra, mesmo sem diálogo pendente", async () => {
        state.storage = new Map();
        await opensWithoutAd();
        expect(trace).not.toContain("ump:consulta");
    });

    test("iPhone com o ATT sem resposta: não mostra; respondido (sim ou não), mostra", async () => {
        Object.assign(state, {os: "ios", att: "undetermined"});
        await opensWithoutAd();
        for (const att of ["granted", "denied", "restricted"]) {
            state.att = att;
            await open(ON);
            expect({att, anuncios: ads().length}).toEqual({att, anuncios: 1});
        }
    });

    test("UMP: formulário pendente, recusado ou nunca consultado não mostra; resposta guardada mostra sem esperar a consulta", async () => {
        for (const [ump, outcome] of [
            [{status: "REQUIRED", canRequestAds: false}, "required"],
            [{status: "OBTAINED", canRequestAds: false}, "denied"],
            [{status: "UNKNOWN", canRequestAds: false}, "skipped"], // a sessão anterior não consultou (era premium)
            [{status: "UNKNOWN", canRequestAds: false}, "not_asked"],
        ] as const) {
            state.ump = {...ump};
            state.storage.set(CONSENT_KEY, `${outcome}|granted|granted`);
            await opensWithoutAd();
        }
        state.ump = {status: "OBTAINED", canRequestAds: true};
        state.umpUpdate = never;
        await open(ON);
        expect(ads()).toHaveLength(1);
    });

    test("UMP que falhou na última abertura (app sem mensagem no AdMob, sem rede): vale a consulta desta; falhou de novo, libera", async () => {
        state.ump = {status: "UNKNOWN", canRequestAds: false};
        for (const [outcome, update, shows] of [
            ["error", () => Promise.reject(new Error("no form(s) configured")), true],
            ["timeout", () => Promise.resolve({status: "NOT_REQUIRED", canRequestAds: true}), true],
            ["error", () => Promise.resolve({status: "REQUIRED", canRequestAds: false}), false],
        ] as Array<[string, () => Promise<any>, boolean]>) {
            state.storage.set(CONSENT_KEY, `${outcome}|granted|granted`);
            state.umpUpdate = update;
            await open(ON);
            expect({outcome, anuncios: ads().length}).toEqual({outcome, anuncios: shows ? 1 : 0});
        }
    });

    test("ads_wait_consent_enabled: a resposta da abertura anterior já serve", async () => {
        state.rcUtils = {ads_wait_consent_enabled: true};
        await open(ON);
        expect(lib.isAdsConsentReady()).toBe(false); // a cadeia desta abertura ainda nem começou
        expect(ads()).toHaveLength(1);
    });

    test("app aberto em segundo plano: não pede; a pessoa sai durante a carga: não mostra lá e fica para a próxima volta", async () => {
        state.appState = "background";
        await opensWithoutAd();

        state.appState = "active";
        await open(ON);
        changeAppState("background");
        ads()[0].emit("loaded");
        await flush();
        expect(trace).not.toContain("anuncio:mostra");
        expect(isReady()).toBe(true);
        changeAppState("active"); // a abertura terminou fora de vista: esta volta ainda é a da abertura
        await flush();
        expect(trace).not.toContain("anuncio:mostra");
        await leaveAndReturn();
        expect(trace.slice(-1)).toEqual(["anuncio:mostra"]);
        expect(ads()).toHaveLength(1);
    });
});

test("na hora de mostrar, ATT pendente ou outra tela cheia aberta: não aparece por cima e fica para a próxima volta", async () => {
    for (const blocked of ["att", "tela cheia"]) {
        await open(ON);
        const real = lib;
        const release = blocked === "att" ? () => {} : holdAppOpen();
        if (blocked === "att") lib = {...real, isAttPending: () => true};
        ads()[0].emit("loaded");
        await flush();
        expect({blocked, trace: trace.slice(-1)}).toEqual({blocked, trace: ["app:liberado"]});
        lib = real;
        release(false);
        await leaveAndReturn();
        expect({blocked, trace: trace.slice(-1)}).toEqual({blocked, trace: ["anuncio:mostra"]});
        expect(ads()).toHaveLength(1);
    }
});

describe("a volta ao app depois do anúncio da abertura", () => {
    test("a hora em que ele fechou fica no lastFullscreenAdClosedAt; sem anúncio, ela não muda", async () => {
        const before = lastFullscreenAdClosedAt();
        await open(ON);
        await advance(4000);
        expect(lastFullscreenAdClosedAt()).toBe(before);
        await open(ON);
        ads()[0].emit("loaded");
        await flush();
        await ads()[0].open();
        await advance(20_000);
        expect(lastFullscreenAdClosedAt()).toBe(before);
        await ads()[0].close();
        expect(lastFullscreenAdClosedAt()).toBe(Date.now());
    });

    test("fechar o anúncio não conta como volta, e outro app open só depois de 10 s", async () => {
        for (const os of ["android", "ios"] as const) {
            state.os = os;
            await open(ON);
            ads()[0].emit("loaded");
            await flush();
            await ads()[0].open();
            await ads()[0].close();
            expect(ads()).toHaveLength(1);
            await leaveAndReturn();
            expect({os, anuncios: ads().length}).toEqual({os, anuncios: 1});
            await advance(10_000);
            await leaveAndReturn();
            expect({os, anuncios: ads().length}).toEqual({os, anuncios: 2});
        }
    });

    test("com a pré-carga ligada, o atrasado da abertura é o pronto da volta: nenhum pedido a mais", async () => {
        state.rcUtils = {appopen_preload_enabled: true};
        await open(ON);
        await advance(4000);
        lib.default.handleReady(); // fim do UMP/ATT: é quando a pré-carga pediria o 1º
        await flush();
        expect(ads()).toHaveLength(1);
        ads()[0].emit("loaded");
        await leaveAndReturn();
        expect(trace.slice(-1)).toEqual(["anuncio:mostra"]);
        expect(ads()).toHaveLength(1);
    });
});

describe("isAppOpenOnScreen: o app não abre uma folha junto com o anúncio", () => {
    test("abertura: true da carga até fechar; desligado, sempre false", async () => {
        await open();
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
        await open(ON);
        expect(appOpen.isAppOpenOnScreen()).toBe(true);
        ads()[0].emit("loaded");
        await flush();
        expect(appOpen.isAppOpenOnScreen()).toBe(true);
        await ads()[0].open();
        await advance(60_000);
        expect(appOpen.isAppOpenOnScreen()).toBe(true);
        await ads()[0].close();
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
    });

    test("abertura sem anúncio (espera máxima, falha, premium): false assim que a lib desiste", async () => {
        await open(ON);
        await advance(4000);
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
        await open(ON);
        ads()[0].emit("error", new Error("no fill"));
        await flush();
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
        state.premium = true;
        await open(ON);
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
    });

    test("volta: já é true para o ouvinte do app que roda antes do da lib, segue true na carga e na tela, false depois", async () => {
        for (const os of ["android", "ios"] as const) {
            state.os = os;
            const seen: boolean[] = [];
            await load();
            appStateListeners.add((next) => {
                if (next === "active") seen.push(appOpen.isAppOpenOnScreen()); // assinado antes do prepare
            });
            await lib.default.prepare(() => {}, appConfig, appStrings).then(() => appOpen.setupAppOpenListener());
            expect(appOpen.isAppOpenOnScreen()).toBe(false);
            await leaveAndReturn();
            expect({os, seen}).toEqual({os, seen: [true]});
            expect(appOpen.isAppOpenOnScreen()).toBe(true); // carregando
            ads()[0].emit("loaded");
            await ads()[0].open();
            expect(appOpen.isAppOpenOnScreen()).toBe(true);
            await ads()[0].close();
            expect(appOpen.isAppOpenOnScreen()).toBe(false);
            seen.length = 0;
            await leaveAndReturn(); // dentro dos 10 s não vem outro: o app pode abrir a folha dele
            expect({os, seen}).toEqual({os, seen: [false]});
        }
    });

    test("volta sem anúncio possível (premium, desligado, bloqueado, sem unitId): false", async () => {
        await open();
        state.premium = true;
        await leaveAndReturn();
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
        state.premium = false;
        (globalThis as any).isAdsEnabled = false;
        await leaveAndReturn();
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
        (globalThis as any).isAdsEnabled = true;
        (globalThis as any).adUnits = {};
        await leaveAndReturn();
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
    });

    test("para o ouvinte do app que roda antes do da lib, a leitura já respeita tudo o que impede o anúncio da volta", async () => {
        const seen: boolean[] = [];
        await load();
        appStateListeners.add((next) => {
            if (next === "active") seen.push(appOpen.isAppOpenOnScreen());
        });
        await lib.default.prepare(() => {}, appConfig, appStrings).then(() => appOpen.setupAppOpenListener());
        const real = lib;
        const release = holdAppOpen();
        await leaveAndReturn(); // outra tela cheia aberta
        release(false);
        (globalThis as any).isAdsEnabled = false;
        await leaveAndReturn();
        (globalThis as any).isAdsEnabled = true;
        (globalThis as any).adUnits = {};
        await leaveAndReturn();
        (globalThis as any).adUnits = {appOpen: UNIT};
        for (const blocked of [{isAttPending: () => true}, {isAdsConsentReady: () => false}]) {
            lib = {...real, ...blocked};
            await leaveAndReturn();
        }
        lib = real;
        expect(seen).toEqual([false, false, false, false, false]);
        expect(ads()).toHaveLength(0);
        await leaveAndReturn();
        expect(seen.at(-1)).toBe(true);
    });

    test("evento que o nativo nunca mandou não deixa a leitura presa: 60 s carregando, 5 s sem abrir, 3 min na tela", async () => {
        await open();
        await leaveAndReturn();
        await advance(59_999);
        expect(appOpen.isAppOpenOnScreen()).toBe(true);
        await advance(1);
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
        ads()[0].emit("loaded"); // chegou depois: aparece como sempre, e a leitura volta a valer
        await flush();
        expect(appOpen.isAppOpenOnScreen()).toBe(true);
        await advance(5000);
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
        ads()[0].emit("opened");
        await advance(179_999);
        expect(appOpen.isAppOpenOnScreen()).toBe(true);
        await advance(1);
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
    });

    test("com ad_load_max_wait_seconds, a carga da volta só conta até o limite dela", async () => {
        state.rcUtils = {ad_load_max_wait_seconds: 5};
        await open();
        await leaveAndReturn();
        await advance(4999);
        expect(appOpen.isAppOpenOnScreen()).toBe(true);
        await advance(1);
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
    });
});

describe("whenLaunchAppOpenSettled: quando o app open da abertura já não pode aparecer", () => {
    /** Assina antes do prepare, como um módulo do app, e diz se já respondeu. */
    const watch = () => {
        const seen = {settled: false};
        appOpen.whenLaunchAppOpenSettled().then(() => (seen.settled = true));
        return seen;
    };
    const boot = (options?: any) => lib.default.prepare(() => log("app:liberado"), appConfig, appStrings, options);

    test("desligado ou sem anúncio possível: responde no fim do boot", async () => {
        const cases: Array<[string, any, () => void]> = [
            ["desligado", undefined, () => {}],
            ["premium", ON, () => (state.premium = true)],
            ["1ª abertura", ON, () => (state.storage = new Map())],
            ["anúncio desligado", ON, () => (state.rcUtils = {is_ads_enabled: false})],
        ];
        for (const [name, options, setup] of cases) {
            setup();
            await load();
            const seen = watch();
            await flush();
            expect({name, settled: seen.settled}).toEqual({name, settled: false}); // o boot nem começou
            await boot(options);
            await flush();
            expect({name, settled: seen.settled}).toEqual({name, settled: true});
        }
        expect(ads()).toHaveLength(0);
    });

    test("com anúncio: só quando ele fecha, junto com o app liberado", async () => {
        await load();
        const seen = watch();
        void boot(ON);
        await flush();
        ads()[0].emit("loaded");
        await flush();
        await ads()[0].open();
        await advance(120_000); // passou dos 30 s do caso sem boot: com o anúncio na tela, não responde
        expect(seen.settled).toBe(false);
        await ads()[0].close();
        expect(seen.settled).toBe(true);
        expect(isReady()).toBe(true);
        const late = watch(); // quem pergunta depois recebe na hora
        await flush();
        expect(late.settled).toBe(true);
    });

    test("espera máxima, falha de carga e erro no caminho: responde (nunca rejeita)", async () => {
        await load();
        let seen = watch();
        void boot(ON);
        await advance(3999);
        expect(seen.settled).toBe(false);
        await advance(1);
        expect(seen.settled).toBe(true);

        await load();
        seen = watch();
        void boot(ON);
        await flush();
        ads()[0].emit("error", new Error("no fill"));
        await flush();
        expect(seen.settled).toBe(true);

        state.initialize = () => Promise.reject(new Error("initialize"));
        await load();
        seen = watch();
        void boot(ON);
        await flush();
        expect(seen.settled).toBe(true);
    });

    test("sem o boot da lib: responde em 30 s, e depois disso o anúncio da abertura não sai mais", async () => {
        await load();
        const seen = watch();
        await advance(29_999);
        expect(seen.settled).toBe(false);
        await advance(1);
        expect(seen.settled).toBe(true);
        await boot(ON);
        expect(isReady()).toBe(true);
        await flush();
        expect(ads()).toHaveLength(0);
    });
});
