// Abertura (Utils.startBootRequests + Utils.prepare): o Remote Config e a versão na loja saem na hora, junto com a
// checagem de OTA, e o prepare usa as mesmas idas à rede, sem repetir. As regras continuam: o app só fica pronto com o
// Remote Config da rede e o veredito da trava da loja; sem resposta da loja, vale a versão do Remote Config (válvula).
// Trava da loja (1.5.10): a versão que a loja confirmou fica gravada no aparelho e a abertura seguinte não consulta a
// loja; no Android a versão é lida da página da Play nas duas formas em que a página a escreve.
// Importa o Utils.ts de verdade, com as dependências mockadas; cada teste usa uma instância nova do módulo.
import {afterAll, beforeAll, beforeEach, describe, expect, jest, mock, test} from "bun:test";
import {PLAY_PAGE_LABEL, PLAY_PAGE_NO_VERSION, PLAY_PAGE_NOT_FOUND, PLAY_PAGE_POSITION, PLAY_PAGE_POSITION_NOTES} from "./helpers/play-store-fixtures";

const stub = () => () => {};
const resolved = (value?: any) => () => Promise.resolve(value);

// Promessa que o teste resolve na hora que quiser.
const deferred = <T>() => {
    let resolve: (value: T) => void = () => {};
    let reject: (error: unknown) => void = () => {};
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return {promise, resolve, reject};
};

const state = {
    rcFetches: 0,
    rcUtils: {} as Record<string, any>,
    rcScreens: {} as Record<string, any>,
    rcFail: false, // o fetchAndActivate da saída falha (sem rede, limite do Firebase)
    rcAnswer: null as ReturnType<typeof deferred<void>> | null, // null = o fetchAndActivate responde na hora
    lookups: [] as string[],
    lookupAnswer: null as ReturnType<typeof deferred<any>> | null, // null = a loja responde na hora com storeVersion
    storeVersion: "1.0.0",
    otaChecks: 0,
    otaAnswer: null as ReturnType<typeof deferred<void>> | null, // null = a checagem de OTA responde na hora
    storage: {} as Record<string, string>, // AsyncStorage
    storageHangs: false, // a leitura da memória da trava nunca responde
    events: [] as Array<{name: string; params: any}>, // logUtilsEvent
    playStatus: 200,
    playHtml: "",
};
const STORE_GATE_KEY = "@expo_utils_store_gate";
// Platform do react-native: o Utils.ts lê `Platform.OS` na hora, então o teste troca a plataforma por aqui.
const platform = {OS: "ios", Version: "26.5", select: (o: any) => o[platform.OS] ?? o.default};
const appStateListeners = new Set<(next: string) => void>();
const setAppState = async (next: string) => {
    for (const listener of [...appStateListeners]) listener(next);
    await flush();
};
const flush = async () => {
    for (let i = 0; i < 100; i++) await Promise.resolve();
};

mock.module("react-native", () => ({
    Alert: {alert: stub()},
    AppState: {
        currentState: "active",
        addEventListener: (_type: string, listener: (next: string) => void) => {
            appStateListeners.add(listener);
            return {remove: () => appStateListeners.delete(listener)};
        },
    },
    Platform: platform,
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
    getMessaging: stub(),
    requestPermission: resolved(1),
    onMessage: stub(),
    subscribeToTopic: resolved(),
    getToken: resolved(),
    setBackgroundMessageHandler: stub(),
    experimentalSetDeliveryMetricsExportedToBigQueryEnabled: resolved(),
    registerDeviceForRemoteMessages: resolved(),
    isDeviceRegisteredForRemoteMessages: () => true,
    getAPNSToken: resolved(),
    onNotificationOpenedApp: stub(),
    getInitialNotification: resolved(null),
}));
mock.module("@react-native-firebase/remote-config", () => ({
    getRemoteConfig: () => ({setConfigSettings: resolved(), setDefaults: resolved()}),
    fetchAndActivate: () => {
        state.rcFetches++;
        if (state.rcFail) return Promise.reject(new Error("throttled"));
        return state.rcAnswer ? state.rcAnswer.promise : Promise.resolve();
    },
    getValue: () => ({asString: () => ""}),
}));
mock.module("@react-native-firebase/app", () => ({getApp: () => ({})}));
mock.module("../utils/settings", () => ({
    readRemoteConfigBlocks: () => ({utils: state.rcUtils, screens: state.rcScreens, source: "settings"}),
    mergeRemoteConfigBlocks: (utils: any, screens: any) => ({...screens, ...utils}),
}));
mock.module("../utils/attribution", () => ({runAttributionPhase1: resolved(), runAttributionPhase2: resolved(), setRcAttributesLate: stub(), refreshAttributionAfterAtt: resolved()}));
mock.module("../utils/analytics", () => ({
    logUtilsEvent: (name: string, params: any) => {
        state.events.push({name, params});
    },
    setUtilsUserProperty: stub(),
}));
mock.module("@react-native-async-storage/async-storage", () => ({
    default: {
        getItem: (key: string) => {
            if (state.storageHangs && key === STORE_GATE_KEY) return new Promise(() => {});
            return Promise.resolve(key in state.storage ? state.storage[key] : null);
        },
        setItem: (key: string, value: string) => {
            state.storage[key] = value;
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
mock.module("../utils/i18n", () => ({getLocalizedMessages: () => ({})}));
mock.module("../utils/hot-updater", () => ({
    initHotUpdater: () => {
        state.otaChecks++;
        return state.otaAnswer ? state.otaAnswer.promise : Promise.resolve();
    },
}));
mock.module("../utils/config-integrity", () => ({reportConfigIntegrity: resolved()}));
mock.module("../utils/AdPlacementTracker", () => ({setBlocklist: stub()}));
mock.module("../utils/PremiumUtils", () => ({PremiumUtils: {getIsPremiumStatus: resolved(false)}}));
mock.module("../utils/link-in-bio", () => ({trackLinkInBioInstall: resolved()}));
mock.module("../utils/ad-revenue", () => ({initAdRevenue: stub()}));
mock.module("../utils/push-analytics", () => ({logPushOpened: stub(), logPushReceived: stub()}));
mock.module("../utils/rc-status", () => ({getRevenueCatStatus: stub(), syncRcStatus: resolved()}));
mock.module("../utils/retention-events", () => ({showRetentionPreview: stub()}));

(globalThis as any).__DEV__ = false;
(globalThis as any).disableExpoUtilsWarnings = true;
(globalThis as any).disableExpoUtilsLogs = true;
const realFetch = globalThis.fetch;
(globalThis as any).fetch = (url: string) => {
    state.lookups.push(String(url));
    if (state.lookupAnswer) return state.lookupAnswer.promise;
    if (String(url).includes("play.google.com")) return Promise.resolve({status: state.playStatus, text: async () => state.playHtml});
    return Promise.resolve({json: async () => ({results: [{version: state.storeVersion}]})});
};

const appConfig = {expo: {slug: "exemplo", plugins: []}};
const appStrings = {} as any;

let serial = 0;
const load = async () => import(`../utils/Utils.ts?case=${++serial}`);

beforeAll(() => jest.useFakeTimers());
afterAll(() => {
    jest.useRealTimers();
    globalThis.fetch = realFetch;
});
beforeEach(() => {
    jest.clearAllTimers();
    delete (globalThis as any).adsDisabledByStoreGate;
    delete (globalThis as any).isAdsEnabled;
    appStateListeners.clear();
    platform.OS = "ios";
    Object.assign(state, {rcFetches: 0, rcUtils: {}, rcScreens: {}, rcFail: false, rcAnswer: null, lookups: [], lookupAnswer: null, storeVersion: "1.0.0", otaChecks: 0, otaAnswer: null});
    Object.assign(state, {storage: {}, storageHangs: false, events: [], playStatus: 200, playHtml: ""});
});

test("layout próprio (initHotUpdater → prepare): o Remote Config sai junto com a checagem de OTA; a loja, no começo do prepare", async () => {
    state.otaAnswer = deferred<void>();
    const {default: Utils, initHotUpdater} = await load();
    const ota = initHotUpdater("https://ota.exemplo", {apiKey: "chave"});
    await flush();
    expect(state.otaChecks).toBe(1);
    expect(state.rcFetches).toBe(1); // antes de a checagem de OTA terminar
    expect(state.lookups).toEqual([]);

    state.otaAnswer.resolve();
    await ota;
    let ready = false;
    await Utils.prepare((value: boolean) => (ready = value), appConfig, appStrings);
    expect(ready).toBe(true);
    expect(state.rcFetches).toBe(1); // o prepare usou a mesma busca
    expect(state.lookups.length).toBe(1);
});

test("Remote Config e loja saem na hora, antes do OTA terminar; o prepare usa as mesmas e só fica pronto com as duas", async () => {
    state.rcAnswer = deferred<void>();
    state.lookupAnswer = deferred<any>();
    const {default: Utils} = await load();
    Utils.startBootRequests(appConfig);
    await flush();
    expect(state.rcFetches).toBe(1);
    expect(state.lookups).toEqual(["https://itunes.apple.com/lookup?bundleId=com.exemplo&country=br"]);

    // O OTA terminou: o prepare começa e não repete nenhuma das duas.
    let ready = false;
    Utils.prepare((value: boolean) => (ready = value), appConfig, appStrings);
    await flush();
    expect(state.rcFetches).toBe(1);
    expect(state.lookups.length).toBe(1);
    expect(ready).toBe(false);

    state.lookupAnswer.resolve({json: async () => ({results: [{version: "1.0.0"}]})});
    await flush();
    expect(ready).toBe(false); // a loja respondeu, mas o Remote Config ainda não

    state.rcAnswer.resolve();
    await flush();
    expect(ready).toBe(true);
    expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
});

test("chamar de novo não repete as idas à rede", async () => {
    const {default: Utils} = await load();
    Utils.startBootRequests(appConfig);
    Utils.startBootRequests(appConfig);
    await flush();
    expect(state.rcFetches).toBe(1);
    expect(state.lookups.length).toBe(1);
});

test("trava da loja desligada no app.json: não consulta a loja", async () => {
    const {default: Utils} = await load();
    Utils.startBootRequests({expo: {plugins: [["expo-utils", {disableAdsIfBuildIsNewerThanStore: false}]]}});
    await flush();
    expect(state.rcFetches).toBe(1);
    expect(state.lookups).toEqual([]);
});

test("loja sem resposta: vale a versão do Remote Config, lida depois de o Remote Config chegar", async () => {
    state.rcAnswer = deferred<void>();
    state.lookupAnswer = deferred<any>();
    state.rcUtils = {ios_store_version: "1.0.0"};
    const {default: Utils} = await load();
    Utils.startBootRequests(appConfig);
    let ready = false;
    Utils.prepare((value: boolean) => (ready = value), appConfig, appStrings);
    await flush();
    state.lookupAnswer.reject(new Error("sem rede")); // as duas URLs falham
    await flush();
    state.rcAnswer.resolve();
    await flush();
    expect(ready).toBe(true);
    expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined(); // 1.0.0 local = 1.0.0 no Remote Config
});

test("loja sem resposta e sem versão no Remote Config: anúncios desligados (fail-closed, como antes)", async () => {
    state.lookupAnswer = deferred<any>();
    const {default: Utils} = await load();
    Utils.startBootRequests(appConfig);
    state.lookupAnswer.reject(new Error("sem rede"));
    let ready = false;
    await Utils.prepare((value: boolean) => (ready = value), appConfig, appStrings);
    expect(ready).toBe(true);
    expect((globalThis as any).adsDisabledByStoreGate).toBe(true);
    expect((globalThis as any).isAdsEnabled).toBe(false);
});

describe("resume_config na saída do app", () => {
    const boot = async (utils: Record<string, any>, screens: Record<string, any> = {}) => {
        state.rcUtils = utils;
        state.rcScreens = screens;
        const loaded = await load();
        await loaded.default.prepare(() => {}, appConfig, appStrings);
        loaded.default.setupResumeConfig();
        return loaded;
    };

    // iOS (estes testes): a config buscada na saída vale no começo da saída seguinte.
    const leaveTwice = async () => {
        await setAppState("background");
        await setAppState("active");
        await setAppState("background");
    };

    test("on_leave: mudou → na saída seguinte troca os globais, desliga o anúncio, sobe a versão e a busca memoizada vê a nova", async () => {
        const {default: Utils, getConfigVersion, onConfigApplied} = await boot({resume_config: "on_leave"}, {botao: true});
        expect((globalThis as any).isAdsEnabled).toBe(true);
        let notified = 0;
        onConfigApplied(() => notified++);
        state.rcUtils = {resume_config: "on_leave", is_ads_enabled: false, ad_blocklist: ["home"]};
        state.rcScreens = {botao: false};
        await setAppState("background");
        expect(state.rcFetches).toBe(2);
        expect(getConfigVersion()).toBe(0); // buscou; a pessoa pode estar voltando
        await setAppState("active");
        await setAppState("background");
        expect(getConfigVersion()).toBe(1);
        expect(notified).toBe(1);
        expect((globalThis as any).isAdsEnabled).toBe(false);
        expect((globalThis as any).remoteConfigScreens).toEqual({botao: false});
        expect((globalThis as any).remoteConfigs).toMatchObject({botao: false, is_ads_enabled: false});
        expect((await Utils.getRemoteConfigUtils()).is_ads_enabled).toBe(false);
        expect(await Utils.getRemoteConfigScreens()).toEqual({botao: false});
    });

    test("igual à config da abertura: não troca nada", async () => {
        const {getConfigVersion} = await boot({resume_config: "on_leave"}, {botao: true});
        await setAppState("background");
        expect(state.rcFetches).toBe(2);
        expect(getConfigVersion()).toBe(0);
    });

    test("busca da saída falha: a config fica como está (nada de default)", async () => {
        const {getConfigVersion} = await boot({resume_config: "on_leave"}, {botao: true});
        state.rcFail = true;
        await setAppState("background");
        expect(getConfigVersion()).toBe(0);
        expect((globalThis as any).isAdsEnabled).toBe(true);
        expect((globalThis as any).remoteConfigScreens).toEqual({botao: true});
    });

    test("trava da loja: anúncio religado no Remote Config novo continua desligado na sessão", async () => {
        state.storeVersion = "0.9.0"; // build 1.0.0 mais novo que a loja: anúncios desligados pela trava
        const {getConfigVersion} = await boot({resume_config: "on_leave", is_ads_enabled: false});
        expect((globalThis as any).adsDisabledByStoreGate).toBe(true);
        state.rcUtils = {resume_config: "on_leave", is_ads_enabled: true};
        await leaveTwice();
        expect(getConfigVersion()).toBe(1);
        expect((globalThis as any).isAdsEnabled).toBe(false);
        expect((globalThis as any).remoteConfigUtils.is_ads_enabled).toBe(false);
    });

    test("anúncio desligado na abertura e religado no Remote Config novo: sem o UMP e o initialize da sessão, fica para a próxima abertura", async () => {
        const {getConfigVersion} = await boot({resume_config: "on_leave", is_ads_enabled: false});
        expect((globalThis as any).isAdsEnabled).toBe(false);
        state.rcUtils = {resume_config: "on_leave", is_ads_enabled: true};
        await leaveTwice();
        expect(getConfigVersion()).toBe(1);
        expect((globalThis as any).isAdsEnabled).toBe(false);
    });

    test("off (padrão): a saída não busca", async () => {
        await boot({});
        await setAppState("background");
        expect(state.rcFetches).toBe(1);
    });
});

// A versão instalada do teste é a 1.0.0 (mock do expo-application).
describe("memória da trava da loja: versão que a loja já confirmou neste aparelho", () => {
    const remember = (local: string, store: string) => (state.storage[STORE_GATE_KEY] = JSON.stringify({local, store}));
    const boot = async () => {
        const {default: Utils} = await load();
        Utils.startBootRequests(appConfig);
        await flush();
        const lookupsBeforePrepare = state.lookups.length;
        let ready = false;
        await Utils.prepare((value: boolean) => (ready = value), appConfig, appStrings);
        expect(ready).toBe(true);
        return {lookupsBeforePrepare};
    };

    test("a loja confirma a versão instalada: fica gravado no aparelho", async () => {
        await boot();
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
        expect(JSON.parse(state.storage[STORE_GATE_KEY])).toEqual({local: "1.0.0", store: "1.0.0"});
    });

    test("versão já confirmada: a abertura seguinte não consulta a loja, nem com a loja fora do ar", async () => {
        remember("1.0.0", "1.0.0");
        state.lookupAnswer = deferred<any>(); // se consultasse, a abertura ficaria esperando esta resposta
        await boot();
        expect(state.lookups).toEqual([]);
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
        expect((globalThis as any).isAdsEnabled).toBe(true);
    });

    test("confirmada quando a loja já tinha versão mais nova que a instalada: também vale", async () => {
        remember("1.0.0", "1.2.0");
        await boot();
        expect(state.lookups).toEqual([]);
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
    });

    test("app atualizado para uma versão ainda não confirmada: a memória da versão antiga não vale", async () => {
        remember("0.9.0", "0.9.0");
        state.storeVersion = "0.9.0"; // a loja ainda está na antiga: o build 1.0.0 é mais novo
        const {lookupsBeforePrepare} = await boot();
        expect(lookupsBeforePrepare).toBe(1);
        expect((globalThis as any).adsDisabledByStoreGate).toBe(true);
        expect(JSON.parse(state.storage[STORE_GATE_KEY])).toEqual({local: "0.9.0", store: "0.9.0"}); // nada gravado por cima
    });

    test("build mais novo que a loja: desliga e não grava", async () => {
        state.storeVersion = "0.9.0";
        await boot();
        expect((globalThis as any).adsDisabledByStoreGate).toBe(true);
        expect(state.storage[STORE_GATE_KEY]).toBeUndefined();
    });

    test("confirmação só pela válvula do Remote Config: liga na sessão e não grava", async () => {
        state.rcUtils = {ios_store_version: "1.0.0"};
        state.lookupAnswer = deferred<any>();
        const {default: Utils} = await load();
        Utils.startBootRequests(appConfig);
        state.lookupAnswer.reject(new Error("sem rede"));
        let ready = false;
        await Utils.prepare((value: boolean) => (ready = value), appConfig, appStrings);
        expect(ready).toBe(true);
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
        expect(state.storage[STORE_GATE_KEY]).toBeUndefined();
    });

    test("memória corrompida: ignora, consulta a loja e grava de novo", async () => {
        state.storage[STORE_GATE_KEY] = "{isto não é json";
        const {lookupsBeforePrepare} = await boot();
        expect(lookupsBeforePrepare).toBe(1);
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
        expect(JSON.parse(state.storage[STORE_GATE_KEY])).toEqual({local: "1.0.0", store: "1.0.0"});
    });

    test("memória sem a versão da loja, ou com a loja mais antiga que a instalada: não vale", async () => {
        state.storage[STORE_GATE_KEY] = JSON.stringify({local: "1.0.0"});
        expect((await boot()).lookupsBeforePrepare).toBe(1);
        state.lookups = [];
        remember("1.0.0", "0.9.0");
        expect((await boot()).lookupsBeforePrepare).toBe(1);
    });

    test("AsyncStorage pendurado: depois de 1 s a trava segue para a loja", async () => {
        state.storageHangs = true;
        const {default: Utils} = await load();
        Utils.startBootRequests(appConfig);
        await flush();
        expect(state.lookups).toEqual([]);
        jest.advanceTimersByTime(1000);
        await flush();
        expect(state.lookups.length).toBe(1);
        let ready = false;
        await Utils.prepare((value: boolean) => (ready = value), appConfig, appStrings);
        expect(ready).toBe(true);
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
    });

    test("trava desligada no app.json: não lê a memória nem consulta a loja", async () => {
        remember("1.0.0", "1.0.0");
        const semTrava = {expo: {slug: "exemplo", plugins: [["expo-utils", {disableAdsIfBuildIsNewerThanStore: false}]]}};
        const {default: Utils} = await load();
        Utils.startBootRequests(semTrava);
        let ready = false;
        await Utils.prepare((value: boolean) => (ready = value), semTrava, appStrings);
        expect(ready).toBe(true);
        expect(state.lookups).toEqual([]);
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
    });
});

describe("Android: versão lida da página da Play", () => {
    const PLAY_URL = "https://play.google.com/store/apps/details?id=com.exemplo";
    const bootAndroid = async (html: string, status = 200) => {
        platform.OS = "android";
        state.playHtml = html;
        state.playStatus = status;
        const {default: Utils} = await load();
        let ready = false;
        await Utils.prepare((value: boolean) => (ready = value), appConfig, appStrings);
        expect(ready).toBe(true);
        expect(state.lookups.filter((url) => url.includes("play.google.com"))).toEqual([PLAY_URL]);
    };
    const gateWarnings = () =>
        state.events.filter((event) => event.name === "expo_utils_warn" && String(event.params?.message).startsWith("Store gate:")).map((event) => event.params.message);
    const saved = () => (state.storage[STORE_GATE_KEY] ? JSON.parse(state.storage[STORE_GATE_KEY]) : undefined);

    test("página com rótulo (ficha sem notas da versão): anúncios ligados", async () => {
        await bootAndroid(PLAY_PAGE_LABEL);
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
        expect(saved()).toEqual({local: "1.0.0", store: "1.7.1"});
        expect(gateWarnings()).toEqual([]);
    });

    test("página por posição, ficha com notas da versão (o caso de 18/11/2026): anúncios ligados", async () => {
        await bootAndroid(PLAY_PAGE_POSITION_NOTES);
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
        expect((globalThis as any).isAdsEnabled).toBe(true);
        expect(saved()).toEqual({local: "1.0.0", store: "1.2.0"});
        expect(gateWarnings()).toEqual([]);
    });

    test("página por posição sem notas da versão: anúncios ligados", async () => {
        await bootAndroid(PLAY_PAGE_POSITION);
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
        expect(saved()).toEqual({local: "1.0.0", store: "1.2.1"});
    });

    test("loja com versão mais antiga que o build (em revisão): desliga, sem aviso e sem gravar", async () => {
        await bootAndroid(PLAY_PAGE_POSITION_NOTES.replace('"1.2.0"', '"0.9.0"'));
        expect((globalThis as any).adsDisabledByStoreGate).toBe(true);
        expect(saved()).toBeUndefined();
        expect(gateWarnings()).toEqual([]);
    });

    test("página abre e não traz a versão: desliga (fail-closed) e avisa no Analytics", async () => {
        await bootAndroid(PLAY_PAGE_NO_VERSION);
        expect((globalThis as any).adsDisabledByStoreGate).toBe(true);
        expect(saved()).toBeUndefined();
        expect(gateWarnings()).toEqual(["Store gate: página da Play sem versão legível (HTTP 200)"]);
    });

    test("app fora da loja (404, revisão da 1ª versão): desliga, sem aviso", async () => {
        await bootAndroid(PLAY_PAGE_NOT_FOUND, 404);
        expect((globalThis as any).adsDisabledByStoreGate).toBe(true);
        expect(gateWarnings()).toEqual([]);
    });

    test("página sem versão e android_store_version no Remote Config: a válvula liga, o aviso sai e nada é gravado", async () => {
        state.rcUtils = {android_store_version: "1.0.0"};
        await bootAndroid(PLAY_PAGE_NO_VERSION);
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
        expect(saved()).toBeUndefined();
        expect(gateWarnings()).toEqual(["Store gate: página da Play sem versão legível (HTTP 200)"]);
    });

    test("versão já confirmada: não baixa a página da Play", async () => {
        state.storage[STORE_GATE_KEY] = JSON.stringify({local: "1.0.0", store: "1.2.0"});
        platform.OS = "android";
        const {default: Utils} = await load();
        let ready = false;
        await Utils.prepare((value: boolean) => (ready = value), appConfig, appStrings);
        expect(ready).toBe(true);
        expect(state.lookups).toEqual([]);
        expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
    });
});
