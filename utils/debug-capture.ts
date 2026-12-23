// O que o app faz, copiado para a tela de debug: console, erros, rede (método, endereço, resposta e tempo; o corpo, nunca),
// eventos do Analytics, anúncios e o app indo e voltando. Liga sozinho no import, e quem importa é o utils/debug-screen.tsx,
// que o AskForReviewOverlay traz para todo app.
//
// Tudo aqui só copia e passa adiante: a chamada original roda com os mesmos argumentos e devolve o mesmo resultado. Um erro na
// cópia nunca chega ao app.
import {getAnalytics} from "@react-native-firebase/analytics";
import {getApp} from "@react-native-firebase/app";
import {File, Paths} from "expo-file-system";
import {AppState, DeviceEventEmitter} from "react-native";
import {NativeAd, NativeAdEventType} from "react-native-google-mobile-ads";
import {noteAd, type AdNote} from "./debug-ads";
import {debugLog, getDebugLines} from "./debug-log";
import {clockText, dateText, kindName, toText} from "./debug-text";

const quietly = (install: () => void): void => {
    try {
        install();
    } catch {}
};

// ─── O último erro que fechou o app ─────────────────────────────────────────────

const CRASH_FILE = "expo-utils-debug-crash.txt";
const CRASH_LINES = 200;

/** O 58 escreve com `writeSync`; no 57 é o `write` que não espera. Devolve o endereço do arquivo. */
export const writeCacheFile = (name: string, text: string): string => {
    const file = new File(Paths.cache, name) as File & {writeSync?: (text: string) => void};
    if (file.writeSync) file.writeSync(text);
    else void file.write(text);
    return file.uri;
};

/** O log morre com o app: antes de ele fechar, as últimas linhas vão para um arquivo. */
const keepCrash = (error: unknown): void => {
    const last = getDebugLines()
        .slice(-CRASH_LINES)
        .map((line) => `${clockText(line.at)} ${kindName(line.kind)} ${line.text}`);
    writeCacheFile(CRASH_FILE, [`${dateText(Date.now())} · ${toText(error)}`, "", ...last].join("\n"));
};

/** `null`: nenhum erro de JavaScript fechou o app desde que a pessoa instalou (ou limpou o cache). */
export const readLastCrash = async (): Promise<string | null> => {
    const file = new File(Paths.cache, CRASH_FILE);
    return file.exists ? await file.text() : null;
};

// ─── O que é copiado ────────────────────────────────────────────────────────────

const LEVELS = {log: "log", info: "log", debug: "log", warn: "warn", error: "error"} as const;

quietly(() => {
    for (const level of Object.keys(LEVELS) as (keyof typeof LEVELS)[]) {
        const original = console[level];
        if (typeof original !== "function") continue;
        console[level] = (...args: unknown[]) => {
            debugLog(LEVELS[level], ...args);
            original.apply(console, args);
        };
    }
});

quietly(() => {
    const errors = (globalThis as any).ErrorUtils;
    const previous = errors?.getGlobalHandler?.();
    if (typeof previous !== "function") return;
    errors.setGlobalHandler((error: unknown, isFatal?: boolean) => {
        debugLog("error", isFatal ? "Fechou o app:" : "Erro:", error);
        if (isFatal && !__DEV__) quietly(() => keepCrash(error));
        return previous(error, isFatal);
    });
});

// Em produção ninguém ouve a promise sem catch (o Crashlytics escuta outra implementação, que o Hermes não usa). Em
// desenvolvimento o React Native já mostra a dele.
quietly(() => {
    if (__DEV__) return;
    (globalThis as any).HermesInternal?.enablePromiseRejectionTracker?.({
        allRejections: true,
        onUnhandled: (_id: number, reason: unknown) => debugLog("error", "Promise sem catch:", reason),
        // Sem este, o rastreador escreve dois avisos no console a cada uma.
        onHandled: (_id: number, reason: unknown) => debugLog("log", "Promise tratada depois:", reason),
    });
});

quietly(() => {
    const original = globalThis.fetch;
    if (typeof original !== "function") return;
    globalThis.fetch = ((input: any, init?: any) => {
        const startedAt = Date.now();
        const note = (result: string) => {
            const method = String(init?.method ?? input?.method ?? "GET").toUpperCase();
            debugLog("net", `${method} ${typeof input === "string" ? input : (input?.url ?? String(input))} → ${result} em ${Date.now() - startedAt} ms`);
        };
        return original(input, init).then(
            (response) => {
                note(String(response.status));
                return response;
            },
            (error) => {
                note(`falhou (${error?.message ?? error})`);
                throw error;
            },
        );
    }) as typeof fetch;
});

// Todo evento passa por aqui: os da lib, os do app e os do próprio RNFB. A instância é uma só por app.
quietly(() => {
    const analytics = getAnalytics(getApp()) as any;
    // Direto da classe: pela instância, o RNFB até o 26 avisa no console a cada chamada.
    const original = Object.getOwnPropertyDescriptor(analytics, "logEvent")?.value ?? Object.getPrototypeOf(analytics)?.logEvent;
    if (typeof original !== "function") return;
    analytics.logEvent = function (this: unknown, name: string, params?: unknown, ...rest: unknown[]) {
        debugLog("event", name, params ?? "");
        return original.call(this, name, params, ...rest);
    };
});

// Os anúncios de tela cheia chegam do nativo por estes avisos, com a cascata de redes dentro. Só escuta: quem pede ao nativo
// para mandar é o react-native-google-mobile-ads.
quietly(() => {
    for (const format of ["app_open", "interstitial", "rewarded", "rewarded_interstitial"]) {
        DeviceEventEmitter.addListener(`rnapp_google_mobile_ads_${format}_event`, (event: {adUnitId: string; body: AdNote}) => {
            quietly(() => noteAd(format, event.adUnitId, event.body));
        });
    }
});

quietly(() => {
    const original = NativeAd.createForAdRequest;
    NativeAd.createForAdRequest = async (unitId, options) => {
        let ad: NativeAd;
        try {
            ad = await original.call(NativeAd, unitId, options);
        } catch (error) {
            noteAd("native", unitId, {type: "error", error});
            throw error;
        }
        quietly(() => {
            noteAd("native", unitId, {type: "loaded", data: ad});
            for (const type of [NativeAdEventType.IMPRESSION, NativeAdEventType.CLICKED, NativeAdEventType.PAID] as const) {
                ad.addAdEventListener(type, (data?: unknown) => noteAd("native", unitId, {type, data}));
            }
        });
        return ad;
    };
});

const STATES: Record<string, string> = {active: "na frente", background: "em segundo plano", inactive: "coberto pelo sistema"};

quietly(() => {
    AppState.addEventListener("change", (state) => debugLog("app", `App ${STATES[state] ?? state}`));
    debugLog("app", "App aberto");
});
