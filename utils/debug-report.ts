// Tudo o que a tela de debug mostra e exporta, lido na hora: app, OTA, anúncios, notificações, compras, Remote Config, o que
// está guardado no aparelho e o próprio aparelho. Só lê: não pede permissão, não inicia SDK, não busca config e não muda nada.
// Cada campo é lido sozinho, com limite de tempo: o que falha ou não responde diz isso no lugar do valor.
import AsyncStorage from "@react-native-async-storage/async-storage";
import {getAnalytics, getAppInstanceId} from "@react-native-firebase/analytics";
import {getApp} from "@react-native-firebase/app";
import {getAPNSToken, getMessaging, getToken} from "@react-native-firebase/messaging";
import {getAll, getRemoteConfig} from "@react-native-firebase/remote-config";
import {requireOptionalNativeModule} from "expo";
import * as Application from "expo-application";
import Constants from "expo-constants";
import * as Device from "expo-device";
import {Paths} from "expo-file-system";
import {getCalendars, getLocales} from "expo-localization";
import {getTrackingPermissionsAsync} from "expo-tracking-transparency";
import {Appearance, Dimensions, Platform, Share} from "react-native";
import {AdsConsent, MobileAds, type AdapterStatus} from "react-native-google-mobile-ads";
import Purchases from "react-native-purchases";
import pkg from "../package.json";
import {getCurrentRoute} from "./AdPlacementTracker";
import {getAdStats, shortUnit, statsText} from "./debug-ads";
import {readLastCrash, writeCacheFile} from "./debug-capture";
import {debugStartedAt, getDebugLines, getDebugSections} from "./debug-log";
import {dateText, durationText, readable, reportFileName, reportText, toRows, type DebugSectionRows} from "./debug-text";
import {getHotUpdater, getRunningBundleId, hotUpdaterGeneration, readOtaMessage} from "./hot-updater";
import {TIMED_OUT, withTimeout} from "./permission-gate";
import {PremiumUtils} from "./PremiumUtils";
import {currentPushPrompt} from "./push-prompt-config";
import {peekPushPermission} from "./push-status";
import {getBootAppStrings, getSessionState} from "./Utils";

const READ_LIMIT_MS = 3000;

type Readers = Record<string, () => unknown>;

const read = async (reader: () => unknown): Promise<unknown> => {
    try {
        const value = await withTimeout(Promise.resolve().then(reader), READ_LIMIT_MS);
        return value === TIMED_OUT ? "sem resposta em 3 s" : value;
    } catch (error) {
        return `não deu para ler (${(error as Error)?.message ?? error})`;
    }
};

const readAll = async (readers: Readers): Promise<Record<string, unknown>> =>
    Object.fromEntries(await Promise.all(Object.entries(readers).map(async ([label, reader]) => [label, await read(reader)])));

const RELEASE_TYPES = ["desconhecido", "simulador", "enterprise", "desenvolvimento", "ad hoc", "App Store"];

const app: Readers = {
    Nome: () => Application.applicationName,
    Versão: () => `${Application.nativeApplicationVersion} (${Application.nativeBuildVersion})`,
    "Versão na loja": async () => {
        const lookup = getSessionState().storeVersion;
        return lookup ? ((await lookup) ?? "não encontrada") : "não consultada nesta abertura";
    },
    Pacote: () => Application.applicationId,
    Tela: getCurrentRoute,
    "Aberto há": () => durationText(Date.now() - debugStartedAt),
    "Instalado em": Application.getInstallationTimeAsync,
    "Atualizado em": () => (Platform.OS === "android" ? Application.getLastUpdateTimeAsync() : undefined),
    "Tipo de instalação": async () =>
        Platform.OS === "ios" ? RELEASE_TYPES[(await Application.getIosApplicationReleaseTypeAsync()) as number] : undefined,
    Modo: () => (__DEV__ ? "desenvolvimento" : "produção"),
    "expo-utils": () => pkg.version,
    Expo: () => Constants.expoConfig?.sdkVersion,
    "React Native": () => {
        const {major, minor, patch} = Platform.constants.reactNativeVersion;
        return `${major}.${minor}.${patch}`;
    },
    runtimeVersion: () => Constants.expoConfig?.runtimeVersion,
    Firebase: () => getApp().options.projectId,
    "App no Firebase": () => getApp().options.appId,
    "ID no Analytics": () => getAppInstanceId(getAnalytics(getApp())),
};

const NIL_BUNDLE = "00000000-0000-0000-0000-000000000000";

/** O id do pacote é um UUIDv7: os 48 primeiros bits são a hora em que ele foi publicado. */
const bundleDate = (id: string): string | undefined => {
    const at = parseInt(id.replace(/-/g, "").slice(0, 12), 16);
    return at > 1.6e12 && at < 4e12 ? dateText(at) : undefined;
};

/** O pacote baixado que está rodando. `null`: o JavaScript é o que veio com o app da loja. */
const runningOta = (): string | null => {
    const id = getRunningBundleId();
    return id && id !== NIL_BUNDLE && id !== getHotUpdater()?.getMinBundleId?.() ? id : null;
};

const ota: Readers = {
    Rodando: () => {
        if (!getRunningBundleId()) return "sem OTA nesta sessão";
        return runningOta() ? "um OTA baixado" : "o que veio com o app da loja";
    },
    Pacote: () => runningOta() ?? undefined,
    "Publicado em": () => {
        const id = runningOta();
        return id ? bundleDate(id) : undefined;
    },
    Mensagem: async () => {
        const id = runningOta();
        return id ? ((await readOtaMessage(id)) ?? undefined) : undefined;
    },
    "Outro já baixado": () => (getRunningBundleId() ? getHotUpdater()?.isUpdateDownloaded?.() : undefined),
    Canal: () => (getRunningBundleId() ? getHotUpdater()?.getChannel?.() : undefined),
    Servidor: () => getBootAppStrings()?.hotUpdaterUrl || "nenhum",
    "Hot Updater": () => `v${hotUpdaterGeneration()}`,
};

/** O consentimento desta abertura (`umpOutcome`, no Utils.ts). */
const CONSENT: Record<string, string> = {
    skipped: "não perguntado (anúncio desligado ou SDK ainda não iniciado)",
    obtained: "respondido, e libera anúncio",
    denied: "não libera anúncio",
    not_required: "não precisa neste país",
    timeout: "o Google não respondeu",
    error: "deu erro (o motivo está no Log, em setupMobileAds)",
};

/** Com erro no consentimento a lib não confirma o início do SDK, e o primeiro anúncio pedido pelo app o inicia. */
const adsRunning = (): boolean => getSessionState().adsReady || getAdStats().some(({loaded}) => loaded > 0);

/** As redes de mediação. Pergunta de novo ao SDK só quando ele já está rodando: a tela não o inicia. */
const mediationNetworks = async (): Promise<AdapterStatus[]> => {
    const {adapters} = getSessionState();
    if (adapters.length > 0 || !adsRunning()) return adapters;
    const statuses = await read(() => MobileAds().initialize());
    return Array.isArray(statuses) ? statuses : [];
};

/** Por que há ou não há anúncio agora, na ordem em que a lib decide. */
const adsVerdict = async (): Promise<string> => {
    const {consent} = getSessionState();
    const config = (globalThis as any).remoteConfigUtils;
    if (await PremiumUtils.getIsPremiumStatus()) return "não: a pessoa é premium";
    if (global.adsDisabledByStoreGate) return "não: trava da loja (esta versão ainda não saiu, ou a loja não respondeu)";
    if (config?.is_ads_enabled === false) return __DEV__ ? "não: app em desenvolvimento" : "não: desligados no Remote Config";
    if (global.isAdsEnabled !== true) return "não: o app desligou";
    if (consent === "denied") return "não: a pessoa negou no consentimento do Google";
    return adsRunning() ? "sim" : "sim, mas o SDK ainda não iniciou";
};

const ads = async (): Promise<Readers> => {
    const units = Object.entries((global.adUnits ?? {}) as Record<string, string>);
    const stats = getAdStats();
    return {
        "Anúncios ligados": adsVerdict,
        "SDK iniciado": adsRunning,
        "react-native-google-mobile-ads": () => (MobileAds() as {getVersion?: () => string}).getVersion?.(),
        "Consentimento nesta abertura": () => {
            const {consent} = getSessionState();
            return CONSENT[consent] ?? consent;
        },
        "Consentimento guardado": () => AdsConsent.getConsentInfo(),
        "Rastreamento (ATT)": async () => (Platform.OS === "ios" ? (await getTrackingPermissionsAsync()).status : undefined),
        ...Object.fromEntries(units.map(([name, unit]) => [`Bloco ${name}`, () => unit || "nenhum"])),
        ...Object.fromEntries(stats.map((entry) => [`${entry.format} ${shortUnit(entry.unitId)}`, () => statsText(entry)])),
        "Nesta sessão": () => (stats.length === 0 ? "nenhum anúncio pedido" : undefined),
        ...Object.fromEntries(
            (await mediationNetworks()).map(({name, state, description}) => [
                `Rede ${name.split(".").pop()}`,
                () => (state === 1 ? "pronta" : `não iniciou${description ? ` (${description})` : ""}`),
            ]),
        ),
    };
};

const PERMISSIONS = {
    granted: "ligada",
    can_ask: "desligada, e o sistema ainda pergunta",
    blocked: "desligada, e só liga nos ajustes do celular",
};

const push: Readers = {
    Permissão: async () => {
        const permission = await peekPushPermission();
        return permission ? PERMISSIONS[permission] : "não deu para ler";
    },
    "Token (FCM)": () => getToken(getMessaging(getApp())),
    "Token (APNs)": () => (Platform.OS === "ios" ? getAPNSToken(getMessaging(getApp())) : undefined),
    "Tópico de estado": async () => (await AsyncStorage.getItem("FCM_CURRENT_TOPIC")) ?? "nenhum",
    "Convite (push_prompt)": currentPushPrompt,
};

const purchases = async (): Promise<Readers> => {
    if (!(await Purchases.isConfigured())) return {RevenueCat: () => "sem compras neste app"};
    const info = Purchases.getCustomerInfo();
    info.catch(() => {});
    return {
        Premium: () => PremiumUtils.getIsPremiumStatus(),
        "ID no RevenueCat": () => Purchases.getAppUserID(),
        "Assinaturas ativas": async () => (await info).activeSubscriptions.join(", ") || "nenhuma",
        "Direitos ativos": async () => (await info).entitlements.active,
        "Tudo que comprou": async () => (await info).allPurchasedProductIdentifiers.join(", ") || "nada",
        "Primeira vez": async () => new Date((await info).firstSeen),
    };
};

const CONFIG_SOURCES = {
    settings: "parâmetro settings",
    legacy: "parâmetros utils e screens",
    default: "padrões do app (a config não chegou)",
};

const config = async (): Promise<Readers> => {
    const remote = getRemoteConfig(getApp());
    const parsed = readable(Object.fromEntries(Object.entries(getAll(remote)).map(([key, value]) => [key, value.asString()])));
    return {
        "De onde veio": () => CONFIG_SOURCES[getSessionState().configSource],
        "Última busca": () => (remote.fetchTimeMillis > 0 ? new Date(remote.fetchTimeMillis) : "nenhuma ainda"),
        "Resultado da busca": () => remote.lastFetchStatus,
        "utils em uso": () => (globalThis as any).remoteConfigUtils ?? "ainda não chegou",
        "screens em uso": () => (globalThis as any).remoteConfigScreens ?? "ainda não chegou",
        ...Object.fromEntries(Object.entries(parsed).map(([key, value]) => [`Parâmetro ${key}`, () => value])),
    };
};

const storage = async (): Promise<Readers> => {
    const keys = [...(await AsyncStorage.getAllKeys())].sort();
    // Um a um: no Android, o valor que não cabe no cursor do banco (2 MB) falha sozinho.
    const values = await Promise.all(keys.map((key) => AsyncStorage.getItem(key).catch((error) => `não deu para ler (${error?.message ?? error})`)));
    const parsed = readable(Object.fromEntries(keys.map((key, index) => [key, values[index]])));
    return keys.length === 0 ? {Guardado: () => "nada"} : Object.fromEntries(keys.map((key) => [key, () => parsed[key]]));
};

const megabytes = (bytes: number): string => `${Math.round(bytes / 1024 / 1024).toLocaleString("pt-BR")} MB`;

const device: Readers = {
    Aparelho: () => [Device.manufacturer, Device.modelName].filter(Boolean).join(" "),
    Sistema: () => `${Device.osName} ${Device.osVersion}${Platform.OS === "android" ? ` (API ${Platform.Version})` : ""}`,
    "De verdade": () => (Device.isDevice ? "sim" : "não, é simulador ou emulador"),
    Memória: () => (Device.totalMemory ? megabytes(Device.totalMemory) : undefined),
    "Espaço livre": () => megabytes(Paths.availableDiskSpace),
    Internet: async () => {
        const state = await requireOptionalNativeModule<{getNetworkStateAsync: () => Promise<{type?: string; isInternetReachable?: boolean}>}>("ExpoNetwork")?.getNetworkStateAsync();
        return state && `${state.type ?? "?"}${state.isInternetReachable === false ? ", sem internet" : ""}`;
    },
    Idiomas: () => getLocales().map((locale) => locale.languageTag).join(", "),
    Região: () => getLocales()[0]?.regionCode,
    Fuso: () => getCalendars()[0]?.timeZone,
    Tema: () => (Appearance.getColorScheme() === "dark" ? "escuro" : "claro"),
    Tela: () => {
        const {width, height, scale, fontScale} = Dimensions.get("window");
        return `${Math.round(width)} × ${Math.round(height)} (densidade ${scale}, letra ${Math.round(fontScale * 100)}%)`;
    },
};

const crash = async (): Promise<Readers> => {
    const last = await readLastCrash();
    return {Último: () => last ?? "nenhum"};
};

/** As seções da tela, na ordem. Uma que não abre inteira vira uma linha com o motivo. */
export const readDebugSections = async (): Promise<DebugSectionRows[]> => {
    const sources: [string, () => Readers | Promise<Readers>][] = [
        ["App", () => app],
        ["OTA", () => ota],
        ["Anúncios", ads],
        ["Notificações", () => push],
        ["Compras", purchases],
        ...getDebugSections().map(([title, reader]): [string, () => Promise<Readers>] => [
            title,
            async () => Object.fromEntries(Object.entries(readable(await reader())).map(([label, value]) => [label, () => value])),
        ]),
        ["Remote Config", config],
        ["Guardado no aparelho", storage],
        ["Aparelho", () => device],
        ["Erro que fechou o app", crash],
    ];
    return Promise.all(
        sources.map(async ([title, source]) => {
            const readers = await read(source);
            const data = typeof readers === "object" && readers !== null ? await readAll(readers as Readers) : {Seção: readers};
            return {title, rows: toRows(data)};
        }),
    );
};

export const debugTitle = (): string =>
    `${Application.applicationName ?? "App"} ${Application.nativeApplicationVersion} (${Application.nativeBuildVersion}) · ${Platform.OS === "ios" ? "iPhone" : "Android"}`;

/** O compartilhar só de texto do Android passa por uma caixa de 1 MB. */
const MAX_SHARED_TEXT = 200_000;

type Sharing = {shareAsync: (uri: string, options: {mimeType: string; UTI: string; dialogTitle: string}) => Promise<void>};

/**
 * Lê tudo de novo e abre a folha de compartilhar com um arquivo de texto só. Sem o expo-sharing no binário: no iPhone, o
 * arquivo pelo compartilhar do sistema; no Android, o texto.
 */
export const exportDebug = async (): Promise<void> => {
    const now = Date.now();
    const text = reportText(debugTitle(), now, await readDebugSections(), getDebugLines());
    const name = reportFileName(
        Application.applicationName ?? "app",
        Application.nativeApplicationVersion ?? "",
        Application.nativeBuildVersion ?? "",
        now,
    );
    const sharing = requireOptionalNativeModule<Sharing>("ExpoSharing");
    if (sharing) return sharing.shareAsync(writeCacheFile(name, text), {mimeType: "text/plain", UTI: "public.plain-text", dialogTitle: name});
    await Share.share(Platform.OS === "ios" ? {url: writeCacheFile(name, text)} : {title: name, message: text.slice(0, MAX_SHARED_TEXT)});
};
