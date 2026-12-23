// A escuta da tela de debug (utils/debug-capture.ts): copia o que o app faz e não muda nada. Cada caso confere as duas metades:
// a linha no log e a chamada original com os mesmos argumentos e a mesma resposta.
import {beforeEach, describe, expect, mock, test} from "bun:test";

const calls: any[][] = [];
const files = new Map<string, string>();
const emitter = new Map<string, (event: any) => void>();
const appState: Array<(state: string) => void> = [];

mock.module("react-native", () => ({
    AppState: {addEventListener: (_name: string, fn: (state: string) => void) => (appState.push(fn), {remove: () => {}})},
    DeviceEventEmitter: {addListener: (name: string, fn: (event: any) => void) => (emitter.set(name, fn), {remove: () => {}})},
}));
mock.module("expo-file-system", () => ({
    Paths: {cache: "file:///cache"},
    File: class {
        uri: string;
        constructor(folder: string, name: string) {
            this.uri = `${folder}/${name}`;
        }
        get exists() {
            return files.has(this.uri);
        }
        write(text: string) {
            files.set(this.uri, text);
        }
        async text() {
            return files.get(this.uri)!;
        }
    },
}));

const nativeAd = {
    responseInfo: {loadedAdapterResponse: {adSourceName: "Rede A"}},
    listeners: new Map<string, (data?: any) => void>(),
    addAdEventListener(type: string, fn: (data?: any) => void) {
        this.listeners.set(type, fn);
    },
};
const loadFails = {now: null as Error | null};
class NativeAd {
    static async createForAdRequest(unitId: string, options: any) {
        calls.push(["native", this === NativeAd, unitId, options]);
        if (loadFails.now) throw loadFails.now;
        return nativeAd;
    }
}
mock.module("react-native-google-mobile-ads", () => ({NativeAd, NativeAdEventType: {IMPRESSION: "impression", CLICKED: "clicked", PAID: "paid"}}));

const SENTINEL = "react-native-firebase-modular-method-call";
class Analytics {
    logEvent(...args: any[]) {
        calls.push(["logEvent", this === instance, ...args]);
        return "resposta";
    }
}
const instance = new Analytics();
/** Como o RNFB até o 26 entrega a instância: chamada sem a palavra interna dele no fim avisa no console. */
const analytics: any = new Proxy(instance, {
    get(target: any, prop, receiver) {
        if (typeof target[prop] !== "function") return Reflect.get(target, prop, receiver);
        return (...args: any[]) => {
            if (!args.includes(SENTINEL)) console.warn("deprecated");
            return target[prop](...args.filter((arg) => arg !== SENTINEL));
        };
    },
});
mock.module("@react-native-firebase/app", () => ({getApp: () => ({})}));
mock.module("@react-native-firebase/analytics", () => ({getAnalytics: () => analytics}));

(globalThis as any).__DEV__ = false;
const answer = {status: 200};
const netFails = {now: null as Error | null};
globalThis.fetch = ((...args: any[]) => {
    calls.push(["fetch", ...args]);
    return netFails.now ? Promise.reject(netFails.now) : Promise.resolve(answer);
}) as any;
let globalHandler: any = (...args: any[]) => (calls.push(["erro", ...args]), "do app");
(globalThis as any).ErrorUtils = {getGlobalHandler: () => globalHandler, setGlobalHandler: (fn: any) => (globalHandler = fn)};
let rejection: any;
(globalThis as any).HermesInternal = {enablePromiseRejectionTracker: (options: any) => (rejection = options)};
const originals = {warn: console.warn, log: console.log};
console.warn = (...args: any[]) => void calls.push(["warn", ...args]);
console.log = (...args: any[]) => void calls.push(["log", ...args]);

const {readLastCrash, writeCacheFile} = await import("../utils/debug-capture");
const {getDebugLines} = await import("../utils/debug-log");
const last = () => {
    const line = getDebugLines()[getDebugLines().length - 1];
    return `${line.kind} ${line.text}`;
};

beforeEach(() => {
    calls.length = 0;
    loadFails.now = null;
    netFails.now = null;
});

test("console: copia e escreve igual", () => {
    const item = {a: 1};
    console.warn("cuidado", item);
    expect(last()).toBe('warn cuidado {"a":1}');
    expect(calls).toEqual([["warn", "cuidado", item]]);
    expect(calls[0][2]).toBe(item);
});

describe("erros", () => {
    test("o tratador de antes recebe o mesmo erro, e o fatal deixa as últimas linhas num arquivo", async () => {
        const error = new Error("quebrou");
        expect(globalHandler(error, false)).toBe("do app");
        expect(last()).toContain("error Erro: Error: quebrou");
        expect(await readLastCrash()).toBeNull();
        console.log("antes de cair");
        globalHandler(error, true);
        expect(calls.filter(([name]) => name === "erro")).toEqual([["erro", error, false], ["erro", error, true]]);
        const crash = await readLastCrash();
        expect(crash).toContain("quebrou");
        expect(crash).toContain("LOG antes de cair");
    });

    test("promise sem catch", () => {
        expect(rejection.allRejections).toBe(true);
        rejection.onUnhandled(1, new Error("ninguém pegou"));
        expect(last()).toContain("error Promise sem catch: Error: ninguém pegou");
        rejection.onHandled(1, new Error("ninguém pegou"));
        expect(last()).toContain("log Promise tratada depois: Error: ninguém pegou");
        expect(calls).toEqual([]);
    });
});

describe("rede", () => {
    test("a mesma resposta, e a linha com método, endereço e tempo", async () => {
        const options = {method: "post", body: "segredo do corpo", headers: {"x-api-key": "chave"}};
        expect(await fetch("https://a.com/x?key=abc", options)).toBe(answer as any);
        expect(calls).toEqual([["fetch", "https://a.com/x?key=abc", options]]);
        expect(last()).toMatch(/^net POST https:\/\/a\.com\/x\?key=\[oculto\] → 200 em \d+ ms$/);
        await fetch(new Request("https://a.com/pedido"));
        expect(last()).toContain("GET https://a.com/pedido → 200");
        await fetch(new URL("https://a.com/url"));
        expect(last()).toContain("GET https://a.com/url → 200");
    });

    test("o mesmo erro", async () => {
        netFails.now = new Error("sem internet");
        expect(await fetch("https://a.com").catch((error) => error)).toBe(netFails.now);
        expect(last()).toContain("→ falhou (sem internet)");
    });
});

test("evento do Analytics: os mesmos argumentos, o mesmo dono, a mesma resposta e nenhum aviso novo no console", () => {
    const params = {tela: "inicio"};
    expect(analytics.logEvent("abriu", params, {global: true}, SENTINEL)).toBe("resposta");
    expect(calls).toEqual([["logEvent", true, "abriu", params, {global: true}]]);
    expect(last()).toBe('event abriu {"tela":"inicio"}');
    analytics.logEvent("so_nome", undefined, SENTINEL);
    expect(last().trim()).toBe("event so_nome");
});

describe("anúncios", () => {
    test("tela cheia: escuta os quatro formatos", () => {
        expect([...emitter.keys()]).toEqual(["app_open", "interstitial", "rewarded", "rewarded_interstitial"].map((format) => `rnapp_google_mobile_ads_${format}_event`));
        emitter.get("rnapp_google_mobile_ads_app_open_event")!({adUnitId: "ca/1", body: {type: "loaded"}});
        expect(last()).toBe("ad app_open …/1 carregou");
        expect(() => emitter.get("rnapp_google_mobile_ads_app_open_event")!({})).not.toThrow();
    });

    test("nativo: o app recebe o mesmo anúncio e o mesmo erro", async () => {
        const options = {aspectRatio: 1};
        expect(await (NativeAd as any).createForAdRequest("ca/2", options)).toBe(nativeAd);
        expect(calls).toEqual([["native", true, "ca/2", options]]);
        nativeAd.listeners.get("impression")!();
        expect(last()).toBe("ad native …/2 apareceu");
        nativeAd.listeners.get("paid")!({value: 0.5, currency: "USD"});
        expect(last()).toBe("ad native …/2 rendeu · 0.500000 USD");
        loadFails.now = new Error("sem anúncio");
        expect(await (NativeAd as any).createForAdRequest("ca/2").catch((error: Error) => error)).toBe(loadFails.now);
        expect(last()).toBe("ad native …/2 falhou · sem anúncio");
    });
});

test("o app indo e voltando", () => {
    appState.forEach((fn) => fn("background"));
    expect(last()).toBe("app App em segundo plano");
});

test("arquivo: usa o writeSync quando ele existe (Expo 58)", async () => {
    const {File} = await import("expo-file-system");
    (File.prototype as any).writeSync = function (text: string) {
        files.set((this as any).uri, `sync ${text}`);
    };
    expect(writeCacheFile("a.txt", "oi")).toBe("file:///cache/a.txt");
    expect(files.get("file:///cache/a.txt")).toBe("sync oi");
    delete (File.prototype as any).writeSync;
    console.warn = originals.warn;
    console.log = originals.log;
});
