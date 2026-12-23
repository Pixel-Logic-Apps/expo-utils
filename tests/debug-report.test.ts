// Os dados da tela de debug (utils/debug-report.ts): cada campo é lido sozinho (o que falha ou pendura diz isso), o motivo de
// não haver anúncio, nada de segredo, e o arquivo exportado.
import {beforeEach, describe, expect, jest, mock, test} from "bun:test";

const state = {
    os: "android" as "android" | "ios",
    premium: false,
    configured: false,
    tokenHangs: false,
    permission: "granted" as string | null,
    storage: {} as Record<string, string>,
    params: {} as Record<string, string>,
    bundle: null as string | null,
    session: {} as any,
    natives: {} as Record<string, any>,
    shared: [] as any[],
    written: [] as [string, string][],
    crash: null as string | null,
    /** O que o `initialize` do SDK de anúncios responde, e quantas vezes o chamaram. */
    networks: [] as any,
    starts: 0,
    fetchedAt: 0,
};
const session = () => ({consent: "obtained", adsReady: true, adapters: [], configSource: "settings", storeVersion: Promise.resolve("1.0"), ...state.session});

mock.module("react-native", () => ({
    Appearance: {getColorScheme: () => "dark"},
    Dimensions: {get: () => ({width: 393, height: 851, scale: 2.75, fontScale: 1.15})},
    Platform: {
        get OS() {
            return state.os;
        },
        Version: 35,
        // Na ordem em que o Android entrega.
        constants: {reactNativeVersion: {minor: 88, prerelease: null, patch: 2, major: 0}},
    },
    Share: {share: async (content: any) => void state.shared.push(["Share", content])},
}));
mock.module("expo", () => ({requireOptionalNativeModule: (name: string) => state.natives[name] ?? null}));
mock.module("expo-application", () => ({
    applicationName: "Guia de Teste",
    applicationId: "com.exemplo.app",
    nativeApplicationVersion: "1.1.0",
    nativeBuildVersion: "10",
    getInstallationTimeAsync: async () => new Date(2026, 0, 2, 3, 4, 5),
    getLastUpdateTimeAsync: async () => {
        throw new Error("sem data");
    },
    getIosApplicationReleaseTypeAsync: async () => 5,
}));
mock.module("expo-constants", () => ({default: {expoConfig: {sdkVersion: "58.0.0", runtimeVersion: "1.1.0"}}}));
mock.module("expo-device", () => ({manufacturer: "Google", modelName: "Pixel 8", osName: "Android", osVersion: "15", isDevice: true, totalMemory: 8 * 1024 ** 3}));
mock.module("expo-file-system", () => ({Paths: {availableDiskSpace: 1024 ** 3}}));
mock.module("expo-localization", () => ({getLocales: () => [{languageTag: "pt-BR", regionCode: "BR"}], getCalendars: () => [{timeZone: "America/Sao_Paulo"}]}));
mock.module("expo-tracking-transparency", () => ({getTrackingPermissionsAsync: async () => ({status: "granted"})}));
mock.module("@react-native-async-storage/async-storage", () => ({
    default: {
        getAllKeys: async () => Object.keys(state.storage),
        getItem: async (key: string) => {
            if (state.storage[key] === "grande demais") throw new Error("Row too big");
            return state.storage[key] ?? null;
        },
    },
}));
mock.module("@react-native-firebase/app", () => ({getApp: () => ({options: {projectId: "projeto", appId: "1:2:android:3", apiKey: "chave-do-firebase"}})}));
mock.module("@react-native-firebase/analytics", () => ({getAnalytics: () => ({}), getAppInstanceId: async () => "instancia"}));
mock.module("@react-native-firebase/messaging", () => ({
    getMessaging: () => ({}),
    getToken: () => (state.tokenHangs ? new Promise(() => {}) : Promise.resolve("fcm:APA91bXYZ")),
    getAPNSToken: async () => "apns",
}));
mock.module("@react-native-firebase/remote-config", () => ({
    getRemoteConfig: () => ({fetchTimeMillis: state.fetchedAt, lastFetchStatus: state.fetchedAt > 0 ? "success" : "no_fetch_yet"}),
    getAll: () => Object.fromEntries(Object.entries(state.params).map(([key, value]) => [key, {asString: () => value}])),
}));
mock.module("react-native-google-mobile-ads", () => ({
    AdsConsent: {getConsentInfo: async () => ({status: "OBTAINED", canRequestAds: true})},
    MobileAds: () => ({getVersion: () => "17.6.1", initialize: async () => ((state.starts += 1), state.networks)}),
}));
mock.module("react-native-purchases", () => ({
    default: {
        isConfigured: async () => state.configured,
        getAppUserID: async () => "$RCAnonymousID:1",
        getCustomerInfo: async () => ({activeSubscriptions: ["anual"], entitlements: {active: {}}, allPurchasedProductIdentifiers: ["anual"], firstSeen: "2026-01-01T00:00:00Z"}),
    },
}));
mock.module("../utils/AdPlacementTracker", () => ({getCurrentRoute: () => "mais"}));
mock.module("../utils/debug-capture", () => ({
    readLastCrash: async () => state.crash,
    writeCacheFile: (name: string, text: string) => (state.written.push([name, text]), `file:///cache/${name}`),
}));
mock.module("../utils/hot-updater", () => ({
    getRunningBundleId: () => state.bundle,
    getHotUpdater: () => ({getMinBundleId: () => "0190a000-0000-7000-8000-000000000001", getChannel: () => "production", isUpdateDownloaded: () => false}),
    hotUpdaterGeneration: () => 1,
    readOtaMessage: async () => "corrige as datas",
}));
mock.module("../utils/PremiumUtils", () => ({PremiumUtils: {getIsPremiumStatus: async () => state.premium}}));
mock.module("../utils/push-prompt-config", () => ({currentPushPrompt: () => ({type: "bottomsheet"})}));
mock.module("../utils/push-status", () => ({peekPushPermission: async () => state.permission}));
mock.module("../utils/Utils", () => ({getBootAppStrings: () => ({hotUpdaterUrl: "https://ota.exemplo.dev", hotUpdaterApiKey: "chave-do-ota"}), getSessionState: session}));

const {exportDebug, readDebugSections} = await import("../utils/debug-report");
const {addDebugSection, debugLog} = await import("../utils/debug-log");
const {noteAd} = await import("../utils/debug-ads");

const read = async () => Object.fromEntries((await readDebugSections()).map(({title, rows}) => [title, Object.fromEntries(rows.map(({label, value}) => [label, value]))]));

beforeEach(() => {
    Object.assign(state, {os: "android", premium: false, configured: false, tokenHangs: false, permission: "granted", storage: {}, params: {}, bundle: null, session: {}, natives: {}, shared: [], written: [], crash: null, networks: [], starts: 0, fetchedAt: 0});
    Object.assign(globalThis as any, {__DEV__: false, isAdsEnabled: true, adsDisabledByStoreGate: undefined, adUnits: {banner: "ca-app-pub-1/2", native: ""}, remoteConfigUtils: {is_ads_enabled: true}, remoteConfigScreens: {inicio: {titulo: "Oi"}}});
});

test("as seções, na ordem, e o que cada uma diz", async () => {
    const sections = await readDebugSections();
    expect(sections.map(({title}) => title)).toEqual(["App", "OTA", "Anúncios", "Notificações", "Compras", "Remote Config", "Guardado no aparelho", "Aparelho", "Erro que fechou o app"]);
    const data = await read();
    expect(data.App).toMatchObject({Versão: "1.1.0 (10)", "Versão na loja": "1.0", Pacote: "com.exemplo.app", Tela: "mais", "React Native": "0.88.2", "Instalado em": "02/01/2026 03:04:05", "ID no Analytics": "instancia"});
    expect(data.OTA).toMatchObject({Rodando: "sem OTA nesta sessão", Servidor: "https://ota.exemplo.dev", "Hot Updater": "v1"});
    expect(data.Anúncios).toMatchObject({"Anúncios ligados": "sim", "Consentimento nesta abertura": "respondido, e libera anúncio", "Bloco banner": "ca-app-pub-1/2", "Bloco native": "nenhum"});
    expect(data.Notificações).toMatchObject({Permissão: "ligada", "Token (FCM)": "fcm:APA91bXYZ", "Tópico de estado": "nenhum"});
    expect(data.Compras).toEqual({RevenueCat: "sem compras neste app"});
    expect(data["Guardado no aparelho"]).toEqual({Guardado: "nada"});
    expect(data.Aparelho).toMatchObject({Aparelho: "Google Pixel 8", Sistema: "Android 15 (API 35)", Tema: "escuro", Tela: "393 × 851 (densidade 2.75, letra 115%)"});
    expect(data["Erro que fechou o app"]).toEqual({Último: "nenhum"});
});

test("um campo que falha ou pendura não atrapalha os outros", async () => {
    state.tokenHangs = true;
    jest.useFakeTimers();
    try {
        const pending = read();
        for (let i = 0; i < 80; i++) {
            jest.advanceTimersByTime(100);
            for (let j = 0; j < 20; j++) await Promise.resolve();
        }
        const data = await pending;
        expect(data.App["Atualizado em"]).toBe("não deu para ler (sem data)");
        expect(data.Notificações["Token (FCM)"]).toBe("sem resposta em 3 s");
        expect(data.Notificações.Permissão).toBe("ligada");
    } finally {
        jest.useRealTimers();
    }
});

describe("por que não há anúncio", () => {
    const verdict = async () => (await read()).Anúncios["Anúncios ligados"];
    test("premium", async () => {
        state.premium = true;
        expect(await verdict()).toBe("não: a pessoa é premium");
    });
    test("trava da loja vem antes do Remote Config, que ela também desliga", async () => {
        Object.assign(globalThis as any, {adsDisabledByStoreGate: true, isAdsEnabled: false, remoteConfigUtils: {is_ads_enabled: false}});
        expect(await verdict()).toContain("trava da loja");
    });
    test("Remote Config", async () => {
        (globalThis as any).remoteConfigUtils = {is_ads_enabled: false};
        expect(await verdict()).toBe("não: desligados no Remote Config");
    });
    test("o app", async () => {
        (globalThis as any).isAdsEnabled = false;
        expect(await verdict()).toBe("não: o app desligou");
    });
    test("consentimento negado", async () => {
        state.session = {consent: "denied", adsReady: false};
        expect(await verdict()).toContain("consentimento");
    });
    test("SDK ainda não iniciou", async () => {
        state.session = {adsReady: false};
        expect(await verdict()).toBe("sim, mas o SDK ainda não iniciou");
    });
});

test("redes de mediação do initialize", async () => {
    state.session = {adapters: [{name: "com.google.ads.mediation.applovin.AppLovinMediationAdapter", state: 1, description: "<GADAdapterStatus: 0x151cc5cc0; state = Ready>"}, {name: "GADMediationAdapterUnity", state: 0, description: "Timeout"}]};
    expect((await read()).Anúncios).toMatchObject({"Rede AppLovinMediationAdapter": "pronta", "Rede GADMediationAdapterUnity": "não iniciou (Timeout)"});
    expect(state.starts).toBe(0);
});

test("a última busca do Remote Config, e quando ainda não houve nenhuma", async () => {
    expect((await read())["Remote Config"]).toMatchObject({"Última busca": "nenhuma ainda", "Resultado da busca": "no_fetch_yet"});
    state.fetchedAt = new Date(2026, 11, 23, 13, 38, 4).getTime();
    expect((await read())["Remote Config"]).toMatchObject({"Última busca": "23/12/2026 13:38:04", "Resultado da busca": "success"});
});

describe("OTA", () => {
    test("rodando um baixado: id, dia em que foi publicado e mensagem do deploy", async () => {
        const at = Date.UTC(2026, 11, 20, 12);
        const hex = at.toString(16).padStart(12, "0");
        state.bundle = `${hex.slice(0, 8)}-${hex.slice(8)}-7000-8000-000000000002`;
        const {OTA} = await read();
        expect(OTA).toMatchObject({Rodando: "um OTA baixado", Pacote: state.bundle, Mensagem: "corrige as datas", "Outro já baixado": "não", Canal: "production"});
        expect(OTA["Publicado em"]).toStartWith("20/12/2026");
    });
    test("rodando o que veio com o app", async () => {
        state.bundle = "0190a000-0000-7000-8000-000000000001";
        const {OTA} = await read();
        expect(OTA.Rodando).toBe("o que veio com o app da loja");
        expect(OTA.Pacote).toBeUndefined();
    });
});

test("compras do RevenueCat", async () => {
    state.configured = true;
    expect((await read()).Compras).toMatchObject({Premium: "não", "Assinaturas ativas": "anual", "Direitos ativos": "(vazio)"});
});

test("Remote Config inteiro e o que está guardado, com o JSON aberto", async () => {
    state.params = {settings: '{"utils":{"is_ads_enabled":true}}', chave_api: "nada", server_token: "abcdef"};
    state.storage = {"@b": "1", "@a": '{"x":[1,2]}', "@session_token": "abcdef"};
    const data = await read();
    expect(data["Remote Config"]).toMatchObject({"De onde veio": "parâmetro settings", "utils em uso": '{\n  "is_ads_enabled": true\n}', "Parâmetro server_token": "[oculto]"});
    expect(data["Remote Config"]["Parâmetro settings"]).toContain('"is_ads_enabled": true');
    expect(Object.keys(data["Guardado no aparelho"])).toEqual(["@a", "@b", "@session_token"]);
    expect(data["Guardado no aparelho"]).toMatchObject({"@b": "1", "@session_token": "[oculto]"});
});

test("um valor guardado que não abre não leva os outros junto", async () => {
    state.storage = {"@b": "1", "@foto": "grande demais"};
    expect((await read())["Guardado no aparelho"]).toEqual({"@b": "1", "@foto": "não deu para ler (Row too big)"});
});

test("seção do app, e uma que lança", async () => {
    const remove = [addDebugSection("Calendário", async () => ({linhas: 12, senha: "abcdef"})), addDebugSection("Ruim", () => { throw new Error("caiu"); })];
    const data = await read();
    expect(data.Calendário).toEqual({linhas: "12", senha: "[oculto]"});
    expect(data.Ruim).toEqual({Seção: "não deu para ler (caiu)"});
    remove.forEach((off) => off());
});

describe("exportar", () => {
    test("um arquivo de texto só, com os dados e o log, sem as chaves do app", async () => {
        const shareAsync = mock(async () => {});
        state.natives.ExpoSharing = {shareAsync};
        debugLog("error", "linha do log");
        await exportDebug();
        const [[name, text]] = state.written;
        expect(name).toMatch(/^debug-guia-de-teste-1\.1\.0-10-\d{8}-\d{4}\.txt$/);
        expect(shareAsync).toHaveBeenCalledWith(`file:///cache/${name}`, {mimeType: "text/plain", UTI: "public.plain-text", dialogTitle: name});
        expect(text).toContain("Guia de Teste 1.1.0 (10) · Android");
        expect(text).toContain("linha do log");
        expect(text).not.toContain("chave-do-firebase");
        expect(text).not.toContain("chave-do-ota");
    });
    test("sem o expo-sharing: arquivo no iPhone, texto no Android", async () => {
        await exportDebug();
        expect(state.written).toEqual([]);
        expect(state.shared[0][1].message).toContain("DEBUG ·");
        state.os = "ios";
        await exportDebug();
        expect(state.shared[1][1]).toEqual({url: `file:///cache/${state.written[0][0]}`});
    });
});

// Por último neste arquivo: a conta dos anúncios é da sessão inteira e não volta a zero.
describe("consentimento com erro: a lib não confirma o início do SDK", () => {
    test("sem anúncio pedido: não iniciou, e a tela não o inicia", async () => {
        state.session = {consent: "error", adsReady: false};
        const {Anúncios} = await read();
        expect(Anúncios).toMatchObject({"Anúncios ligados": "sim, mas o SDK ainda não iniciou", "SDK iniciado": "não"});
        expect(Anúncios["Consentimento nesta abertura"]).toStartWith("deu erro");
        expect(state.starts).toBe(0);
    });
    test("anúncio só com falha não prova que iniciou", async () => {
        state.session = {consent: "error", adsReady: false};
        noteAd("banner", "ca-app-pub-1/2", {type: "error", error: {message: "sem rede"}});
        expect((await read()).Anúncios["SDK iniciado"]).toBe("não");
        expect(state.starts).toBe(0);
    });
    test("com anúncio carregado: iniciou, e as redes vêm do próprio SDK", async () => {
        state.session = {consent: "error", adsReady: false};
        state.networks = [{name: "com.google.ads.mediation.unity.UnityMediationAdapter", state: 1, description: ""}];
        noteAd("banner", "ca-app-pub-1/2", {type: "loaded"});
        expect((await read()).Anúncios).toMatchObject({"Anúncios ligados": "sim", "SDK iniciado": "sim", "Rede UnityMediationAdapter": "pronta"});
    });
});
