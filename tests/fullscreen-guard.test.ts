// Nenhum app open junto de outra tela cheia (utils/fullscreen-guard.ts): setupAppOpenListener, LoadAdsManager, PaywallUtils e a
// compra da retenção de verdade, com o SDK de anúncios e a loja simulados. Com um intersticial, um rewarded ou uma compra
// na tela, e nos 10 s depois que fecham, a volta ao app não mostra app open. No fim, a hora do último anúncio de tela cheia
// que fechou (lastFullscreenAdClosedAt).
import {afterAll, beforeAll, beforeEach, describe, expect, jest, mock, test} from "bun:test";
import {FakeAd, ads, flush, installAdsMocks, resetAds} from "./helpers/ads-mocks";

installAdsMocks();

// Loja: cada compra fica na tela até o teste responder. `heldNow` lê a trava na hora em que a folha abriria.
const shop = {answer: {resolve: (_value: any) => {}, reject: (_error: any) => {}}, opened: [] as Array<{name: string; held: boolean}>, heldNow: () => false};
const purchase = (name: string) => () => {
    shop.opened.push({name, held: shop.heldNow()});
    return new Promise((resolve, reject) => (shop.answer = {resolve, reject}));
};
const Purchases = {
    isConfigured: () => Promise.resolve(true),
    purchasePackage: purchase("purchasePackage"),
    purchaseStoreProduct: purchase("purchaseStoreProduct"),
    purchaseSubscriptionOption: purchase("purchaseSubscriptionOption"),
    purchaseDiscountedProduct: purchase("purchaseDiscountedProduct"),
    purchaseProductWithWinBackOffer: purchase("purchaseProductWithWinBackOffer"),
    getPromotionalOffer: () => Promise.resolve({signature: "ok"}),
};
mock.module("react-native-purchases", () => ({default: Purchases, PRODUCT_CATEGORY: {}}));
mock.module("react", () => ({useCallback: (fn: any) => fn, useEffect: () => {}, useMemo: (fn: any) => fn(), useRef: (current: any) => ({current}), useState: (value: any) => [value, () => {}]}));
mock.module("@react-native-async-storage/async-storage", () => ({default: {getItem: () => Promise.resolve(null), setItem: () => Promise.resolve()}}));
mock.module("../utils/analytics", () => ({logUtilsEvent: () => {}}));
mock.module("../utils/rc-status", () => ({getLifecycleEntitlement: () => null}));
mock.module("../utils/PremiumUtils", () => ({
    PremiumUtils: {getIsPremiumStatus: () => Promise.resolve(ads.premium), setIsPremiumStatus: () => Promise.resolve()},
    isPremiumEntitlement: () => false,
}));

const guard = await import("../utils/fullscreen-guard");
const {isAppOpenHeld, lastFullscreenAdClosedAt, withoutAppOpen} = guard;
const {PaywallUtils} = await import("../utils/PaywallUtils");
const {purchaseRetentionOffer} = await import("../utils/retention-store");
const {setBlocklist, setCurrentRoute} = await import("../utils/AdPlacementTracker");
shop.heldNow = () => isAppOpenHeld();

let serial = 0;
/** App aberto, com o ouvinte da volta: instâncias novas (o registro único e a janela de 10 s são estado de sessão). */
const boot = async () => {
    const id = ++serial;
    const appOpen: typeof import("../utils/appopen-ads") = await import(`../utils/appopen-ads.tsx?guarda=${id}`);
    const {default: manager}: typeof import("../utils/LoadAdsManager") = await import(`../utils/LoadAdsManager.ts?guarda=${id}`);
    appOpen.setupAppOpenListener();
    await flush();
    return {appOpen, manager};
};
type Manager = Awaited<ReturnType<typeof boot>>["manager"];

const advance = async (ms: number) => {
    await flush();
    jest.advanceTimersByTime(ms);
    await flush();
};
const setAppState = async (next: string) => {
    ads.appStateCurrent = next;
    for (const listener of [...ads.appStateListeners]) listener(next);
    await flush();
};
const lifecycle = async (type: string) => {
    for (const {fn} of ads.lifecycleListeners) fn({type});
    await flush();
};
/** A pessoa sai do app e volta (os dois gatilhos possíveis; a lib assina um só). */
const leaveAndReturn = async () => {
    await setAppState("background");
    await lifecycle("ON_STOP");
    await setAppState("active");
    await lifecycle("ON_START");
};
const ofKind = (format: string) => FakeAd.created.filter((ad) => ad.format === format);
const appOpens = () => ofKind("app_open");

type Kind = "interstitial" | "rewarded";
/** O app pede o anúncio e ele carrega: a lib manda mostrar. */
const present = async (manager: Manager, kind: Kind, prepare: (ad: FakeAd) => void = () => {}) => {
    const result = kind === "interstitial" ? manager.showInterstitial() : manager.showRewarded();
    await flush();
    const ad = ofKind(kind).at(-1)!;
    prepare(ad);
    ad.loaded = true;
    ad.emit(kind === "interstitial" ? "loaded" : "rewarded_loaded");
    await flush();
    return {ad, result};
};

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
let day = 0;
beforeEach(() => {
    resetAds();
    ads.lifecycleModule = false; // Android sem o react-native-applifecycle: o gatilho é o AppState, que muda com cada Activity
    jest.clearAllTimers();
    jest.setSystemTime(new Date(Date.UTC(2026, 11, 1 + day++))); // um dia por teste: a pausa de um não vaza para o outro
    setBlocklist([]);
    setCurrentRoute("/home");
    shop.opened = [];
    (globalThis as any).isAdsEnabled = true;
    (globalThis as any).adUnits = {appOpen: "ca-app-pub-1/appopen", interstitial: "ca-app-pub-1/interstitial", rewarded: "ca-app-pub-1/rewarded"};
    (globalThis as any).remoteConfigUtils = {};
});

describe("intersticial e rewarded", () => {
    for (const kind of ["interstitial", "rewarded"] as const) {
        for (const order of ["CLOSED antes do active", "active antes do CLOSED"]) {
            test(`${kind}, ${order}: fechar não abre app open, nem nos 10 s seguintes; depois, a volta mostra`, async () => {
                const {manager} = await boot();
                const {ad, result} = await present(manager, kind);
                await setAppState("background"); // a Activity do anúncio cobre a do app
                ad.emit("opened");
                await advance(30_000);
                if (order.startsWith("CLOSED")) {
                    ad.emit("closed");
                    await setAppState("active");
                } else {
                    await setAppState("active");
                    ad.emit("closed");
                }
                await flush();
                expect(await result).toBe(kind === "interstitial");
                expect(appOpens()).toHaveLength(0);
                await advance(9_999);
                await leaveAndReturn();
                expect(appOpens()).toHaveLength(0);
                await advance(1);
                await leaveAndReturn();
                expect(appOpens()).toHaveLength(1);
            });
        }

        test(`${kind}: tocar no anúncio leva à loja ou ao navegador; voltar, com ele na tela, não abre app open por cima`, async () => {
            for (const [os, lifecycleModule] of [["android", true], ["android", false], ["ios", true]] as const) {
                Object.assign(ads, {os, lifecycleModule});
                FakeAd.created.length = 0;
                const {manager} = await boot();
                const {ad} = await present(manager, kind);
                ad.emit("opened");
                await leaveAndReturn();
                await leaveAndReturn();
                expect({os, lifecycleModule, appOpens: appOpens().length}).toEqual({os, lifecycleModule, appOpens: 0});
                ad.emit("closed");
                await advance(10_000);
                await leaveAndReturn();
                expect({os, lifecycleModule, appOpens: appOpens().length}).toEqual({os, lifecycleModule, appOpens: 1});
            }
        });

        test(`${kind}: exibição que falha não conta; a volta logo depois mostra app open, como antes`, async () => {
            const failures: Array<(ad: FakeAd) => void> = [(ad) => (ad.showFails = true), (ad) => queueMicrotask(() => ad.emit("error", new Error("falhou")))];
            for (const fail of failures) {
                FakeAd.created.length = 0;
                const {manager} = await boot();
                const {result} = await present(manager, kind, fail);
                expect(await result).toBe(false);
                await leaveAndReturn();
                expect(appOpens()).toHaveLength(1);
            }
        });
    }

    test("carregando ainda não segura: só a partir de quando ele vai aparecer", async () => {
        const {manager} = await boot();
        void manager.showInterstitial();
        await flush();
        await leaveAndReturn();
        expect(appOpens()).toHaveLength(1);
    });

    test("o app open da volta estava carregando quando o intersticial abriu: não aparece por cima, e a próxima volta mostra outro", async () => {
        const {appOpen, manager} = await boot();
        await leaveAndReturn();
        const {ad} = await present(manager, "interstitial");
        appOpens()[0].emit("loaded");
        await flush();
        expect(appOpens()[0].shows).toBe(0);
        expect(appOpen.isAppOpenOnScreen()).toBe(false);
        ad.emit("closed");
        await advance(10_000);
        await leaveAndReturn();
        expect(appOpens()).toHaveLength(2);
    });

    test("intersticial que abriu enquanto o premium da volta respondia: não pede o app open", async () => {
        const {manager} = await boot();
        await setAppState("background");
        const {ad} = await present(manager, "interstitial");
        ads.appStateCurrent = "active";
        for (const listener of [...ads.appStateListeners]) listener("active"); // a volta, sem esperar as respostas dela
        await flush();
        expect(appOpens()).toHaveLength(0);
        ad.emit("closed");
    });

    test("aviso de fechar que se perdeu: segura por 10 min, não para sempre; relógio que voltou não prende", async () => {
        const {manager} = await boot();
        await present(manager, "interstitial");
        await advance(10 * 60_000 - 1);
        await leaveAndReturn();
        expect(appOpens()).toHaveLength(0);
        await advance(1);
        await leaveAndReturn();
        expect(appOpens()).toHaveLength(1);

        const release = guard.holdAppOpen();
        expect(isAppOpenHeld()).toBe(true);
        jest.setSystemTime(Date.now() - 3_600_000);
        expect(isAppOpenHeld()).toBe(false);
        release();
        expect(isAppOpenHeld()).toBe(true);
        jest.setSystemTime(Date.now() - 3_600_000);
        expect(isAppOpenHeld()).toBe(false);
    });
});

describe("compra", () => {
    const product = {identifier: "mensal"} as any;
    const offer = (store: any) => ({name: "oferta", type: "lifetime", store}) as any;
    const flows: Record<string, () => Promise<any>> = {
        "PaywallUtils.purchaseItem (pacote)": () => PaywallUtils.purchaseItem({id: "mensal", package: {product}, product} as any),
        "PaywallUtils.purchaseItem (produto)": () => PaywallUtils.purchaseItem({id: "mensal", product} as any),
        "oferta da retenção: produto": () => purchaseRetentionOffer(offer({kind: "product", product})),
        "oferta da retenção: opção de assinatura": () => purchaseRetentionOffer(offer({kind: "option", option: {}})),
        "oferta da retenção: promocional": () => purchaseRetentionOffer(offer({kind: "promotional", product, discount: {}})),
        "oferta da retenção: win-back": () => purchaseRetentionOffer(offer({kind: "winback", product, offer: {}})),
        "withoutAppOpen na compra direta do app": () => withoutAppOpen(() => Purchases.purchasePackage()).catch(() => {}),
    };
    for (const [name, buy] of Object.entries(flows)) {
        test(`${name}: a volta durante a compra e nos 10 s depois não mostra app open`, async () => {
            for (const finish of [() => shop.answer.resolve({customerInfo: {entitlements: {active: {}}}}), () => shop.answer.reject({userCancelled: true})]) {
                FakeAd.created.length = 0;
                shop.opened = [];
                const {appOpen} = await boot();
                const bought = buy();
                await flush();
                expect(shop.opened).toEqual([{name: expect.any(String), held: true}]);
                await setAppState("background"); // a folha da loja, ou o app do banco, cobre o app
                const returned = setAppState("active");
                expect(appOpen.isAppOpenOnScreen()).toBe(false); // na hora, sem esperar o premium
                await returned;
                expect(appOpens()).toHaveLength(0);
                finish();
                await bought;
                await leaveAndReturn();
                expect(appOpens()).toHaveLength(0);
                await advance(10_000);
                await leaveAndReturn();
                expect(appOpens()).toHaveLength(1);
                await advance(60_000); // a pausa desta compra não conta para a próxima
            }
        });
    }

    test("withoutAppOpen devolve o mesmo valor e rejeita com o mesmo erro", async () => {
        const value = {customerInfo: {}};
        expect(await withoutAppOpen(async () => value)).toBe(value);
        const error = new Error("cancelada");
        await expect(withoutAppOpen(() => Promise.reject(error))).rejects.toBe(error);
        await expect(
            withoutAppOpen(() => {
                throw error; // fn que lança antes da promessa
            }),
        ).rejects.toBe(error);
        await advance(10_000);
        expect(isAppOpenHeld()).toBe(false);
    });

    test("duas telas cheias ao mesmo tempo: o fim de uma não libera a outra", async () => {
        const first = guard.holdAppOpen();
        const second = guard.holdAppOpen();
        first(false);
        expect(isAppOpenHeld()).toBe(true);
        second(false);
        second(); // só a 1ª chamada vale: não começa pausa
        expect(isAppOpenHeld()).toBe(false);
    });
});

describe("lastFullscreenAdClosedAt", () => {
    test("0 até o 1º fechar nesta sessão", async () => {
        const fresh: typeof guard = await import(`../utils/fullscreen-guard.ts?sessao=${++serial}`);
        expect(fresh.lastFullscreenAdClosedAt()).toBe(0);
    });

    test("a hora em que fechou o intersticial, o rewarded e o app open da volta; ler não muda nada", async () => {
        const {manager} = await boot();
        for (const kind of ["interstitial", "rewarded"] as const) {
            const before = lastFullscreenAdClosedAt();
            const {ad} = await present(manager, kind);
            ad.emit("opened");
            await advance(5000);
            expect(lastFullscreenAdClosedAt()).toBe(before); // na tela ainda não conta
            ad.emit("closed");
            expect(lastFullscreenAdClosedAt()).toBe(Date.now());
            await advance(10_000);
        }
        await leaveAndReturn();
        appOpens()[0].emit("loaded");
        appOpens()[0].emit("opened");
        await advance(7000);
        appOpens()[0].emit("closed");
        const closedAt = Date.now();
        await advance(60_000);
        expect([lastFullscreenAdClosedAt(), lastFullscreenAdClosedAt()]).toEqual([closedAt, closedAt]);
    });

    test("compra e anúncio que não chegou a aparecer não contam", async () => {
        const {manager} = await boot();
        const before = lastFullscreenAdClosedAt();
        await withoutAppOpen(async () => {});
        await present(manager, "interstitial", (ad) => (ad.showFails = true));
        await present(manager, "rewarded", (ad) => (ad.showFails = true));
        await advance(10_000);
        await leaveAndReturn();
        appOpens()[0].emit("error", new Error("no fill"));
        await flush();
        expect(lastFullscreenAdClosedAt()).toBe(before);
    });
});
