// Abertura (Utils.startBootRequests + Utils.prepare): o Remote Config e a versão na loja saem na hora, junto com a
// checagem de OTA, e o prepare usa as mesmas idas à rede, sem repetir. As regras continuam: o app só fica pronto com o
// Remote Config da rede e o veredito da trava da loja; vale a maior entre a versão lida da loja e a do Remote Config
// (válvula). No Android a versão vem da página do Google Play (páginas reais em tests/fixtures/play-store).
// Importa o Utils.ts de verdade, com as dependências mockadas; cada teste usa uma instância nova do módulo.
import {afterAll, beforeAll, beforeEach, describe, expect, jest, mock, test} from "bun:test";
import {readFileSync} from "fs";
import {join} from "path";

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
    playStatus: 200, // Android: a resposta da página do Google Play
    playHtml: "",
    warns: [] as string[], // mensagens que viraram o evento expo_utils_warn
    otaChecks: 0,
    otaAnswer: null as ReturnType<typeof deferred<void>> | null, // null = a checagem de OTA responde na hora
};
const appStateListeners = new Set<(next: string) => void>();
const setAppState = async (next: string) => {
    for (const listener of [...appStateListeners]) listener(next);
    await flush();
};
const flush = async () => {
    for (let i = 0; i < 100; i++) await Promise.resolve();
};

// Os testes do Android trocam o OS aqui, antes de carregar o Utils.
const platform = {OS: "ios", Version: "26.5", select: (o: any) => o[platform.OS] ?? o.default};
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
    logUtilsEvent: (name: string, params?: Record<string, any>) => {
        if (name === "expo_utils_warn") state.warns.push(String(params?.message));
    },
    setUtilsUserProperty: stub(),
}));
mock.module("@react-native-async-storage/async-storage", () => ({default: {getItem: resolved(null), setItem: resolved()}}));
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
mock.module("../utils/AdPlacementTracker", () => ({setBlocklist: stub(), getCurrentRoute: () => "unknown"}));
mock.module("../utils/PremiumUtils", () => ({PremiumUtils: {getIsPremiumStatus: resolved(false)}}));
mock.module("../utils/link-in-bio", () => ({trackLinkInBioInstall: resolved()}));
mock.module("../utils/ad-revenue", () => ({initAdRevenue: stub()}));
mock.module("../utils/push-analytics", () => ({logPushOpened: stub(), logPushReceived: stub()}));
mock.module("../utils/rc-status", () => ({getRevenueCatStatus: stub(), syncRcStatus: resolved()}));
mock.module("../utils/retention-events", () => ({showRetentionPreview: stub()}));
mock.module("../utils/appopen-ads", () => ({startLaunchAppOpen: () => null})); // sem app open na abertura (o padrão)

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
    Object.assign(state, {rcFetches: 0, rcUtils: {}, rcScreens: {}, rcFail: false, rcAnswer: null, lookups: [], lookupAnswer: null, storeVersion: "1.0.0", playStatus: 200, playHtml: "", warns: [], otaChecks: 0, otaAnswer: null});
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

test("válvula acima da versão lida da loja: vale a válvula (lançamento gradual: a loja ainda mostra a versão antiga)", async () => {
    state.storeVersion = "0.9.0";
    state.rcUtils = {ios_store_version: "1.0.0"};
    const {default: Utils} = await load();
    await Utils.prepare(() => {}, appConfig, appStrings);
    expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
    expect((globalThis as any).isAdsEnabled).toBe(true);
});

test("válvula abaixo da versão lida da loja: vale a loja (válvula esquecida numa versão antiga não desliga anúncio)", async () => {
    state.storeVersion = "1.0.0";
    state.rcUtils = {ios_store_version: "0.5.0"};
    const {default: Utils} = await load();
    await Utils.prepare(() => {}, appConfig, appStrings);
    expect((globalThis as any).adsDisabledByStoreGate).toBeUndefined();
});

test("build mais novo que a loja e que a válvula: anúncios desligados (a válvula só sobe a versão até onde ela diz)", async () => {
    state.storeVersion = "0.8.0";
    state.rcUtils = {ios_store_version: "0.9.0"};
    const {default: Utils} = await load();
    await Utils.prepare(() => {}, appConfig, appStrings);
    expect((globalThis as any).adsDisabledByStoreGate).toBe(true);
    expect((globalThis as any).isAdsEnabled).toBe(false);
});

describe("Android: versão lida da página do Google Play", () => {
    // Páginas REAIS gravadas em 18/12/2026 (tests/fixtures/play-store): só o bloco de dados do app, sem alteração.
    const page = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "play-store", name), "utf8");
    // Uma página real com a versão trocada para 0.9.0, para o build 1.0.0 do teste ficar mais novo que a loja.
    const olderStore = (name: string, current: string) => {
        const html = page(name).replace(`[[["${current}"]]`, '[[["0.9.0"]]');
        expect(html).toContain('[[["0.9.0"]]');
        return html;
    };
    // Avisos da leitura da loja que viraram evento (a abertura manda outros, como o da chave do RevenueCat).
    const storeWarns = () => state.warns.filter((message) => message.startsWith("getStoreVersion:"));
    // Abre o app no Android e devolve se a trava desligou os anúncios.
    const boot = async (utils: Record<string, any> = {}) => {
        platform.OS = "android";
        state.rcUtils = utils;
        const {default: Utils} = await load();
        let ready = false;
        await Utils.prepare((value: boolean) => (ready = value), appConfig, appStrings);
        expect(ready).toBe(true);
        expect(state.lookups).toEqual(["https://play.google.com/store/apps/details?id=com.exemplo"]);
        return (globalThis as any).adsDisabledByStoreGate === true;
    };

    test("campo com rótulo, build igual à loja: anúncios ligados (como na 1.5.11)", async () => {
        state.playHtml = page("rotulo.html"); // loja 1.0.0
        expect(await boot()).toBe(false);
        expect((globalThis as any).isAdsEnabled).toBe(true);
        expect(storeWarns()).toEqual([]);
    });

    test("campo por posição, build já publicado: anúncios ligados (a 1.5.11 não achava a versão e desligava)", async () => {
        state.playHtml = page("posicao.html"); // loja 1.4.0
        expect(await boot()).toBe(false);
        expect((globalThis as any).isAdsEnabled).toBe(true);
        expect(storeWarns()).toEqual([]);
    });

    test("build mais novo que a loja, campo por posição: anúncios desligados (a trava continua valendo)", async () => {
        state.playHtml = olderStore("posicao.html", "1.4.0");
        expect(await boot()).toBe(true);
        expect((globalThis as any).isAdsEnabled).toBe(false);
        expect(storeWarns()).toEqual([]);
    });

    test("build mais novo que a loja, campo com rótulo: anúncios desligados", async () => {
        state.playHtml = olderStore("rotulo.html", "1.0.0");
        expect(await boot()).toBe(true);
    });

    test("lançamento gradual: a página mostra a versão antiga e a válvula do Remote Config vale por cima", async () => {
        state.playHtml = olderStore("rotulo.html", "1.0.0");
        expect(await boot({android_store_version: "1.0.0"})).toBe(false);
        expect((globalThis as any).isAdsEnabled).toBe(true);
    });

    test("válvula abaixo do build: anúncios desligados", async () => {
        state.playHtml = olderStore("rotulo.html", "1.0.0");
        expect(await boot({android_store_version: "0.9.5"})).toBe(true);
    });

    test('"Varia de acordo com o dispositivo": anúncios desligados, com aviso no Analytics', async () => {
        state.playHtml = page("varia.html");
        expect(await boot()).toBe(true);
        expect(storeWarns()).toEqual(["getStoreVersion: Play sem versão: varies"]);
    });

    test('"Varia de acordo com o dispositivo" com a válvula no Remote Config: anúncios ligados', async () => {
        state.playHtml = page("varia.html");
        expect(await boot({android_store_version: "1.0.0"})).toBe(false);
    });

    test("página sem os dados do app (o Google mudou a página): anúncios desligados, com aviso no Analytics", async () => {
        state.playHtml = "<html><body>outra página</body></html>";
        expect(await boot()).toBe(true);
        expect(storeWarns()).toEqual(["getStoreVersion: Play sem versão: no_data"]);
    });

    test("app não publicado (404): anúncios desligados, sem aviso (é o esperado na 1ª revisão)", async () => {
        state.playStatus = 404;
        state.playHtml = page("nao-publicado.html");
        expect(await boot()).toBe(true);
        expect(storeWarns()).toEqual([]);
    });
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
