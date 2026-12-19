// LoadAdsManager.showRewarded: o de sempre sem opções; com `maxWaitMs`, a carga tem limite e o anúncio atrasado não aparece;
// com `untilClosed`, a resposta sai quando o anúncio fecha.
import {afterAll, beforeAll, beforeEach, describe, expect, jest, test} from "bun:test";
import {FakeAd, ads, flush, installAdsMocks, resetAds} from "./helpers/ads-mocks";

installAdsMocks();
const {setBlocklist, setCurrentRoute} = await import("../utils/AdPlacementTracker");

let serial = 0;
const load = async () => (await import(`../utils/LoadAdsManager.ts?rewarded=${++serial}`)).default as typeof import("../utils/LoadAdsManager").default;
const REWARDED = "ca-app-pub-1/rewarded";
const names = () => ads.events.map((event) => event.name);

/** Começa o premiado e devolve o anúncio falso e a resposta (null enquanto não saiu). */
const start = async (options?: {maxWaitMs?: number; untilClosed?: boolean}) => {
    const manager = await load();
    const answer = {value: null as boolean | null};
    manager.showRewarded(REWARDED, "resultado", options).then((value) => (answer.value = value));
    await flush();
    const ad = FakeAd.created.filter((item) => item.format === "rewarded").at(-1)!;
    const emit = async (type: string, payload?: any) => {
        // O premiado tem o LOADED dele, e o SDK marca o `loaded` antes de chamar os listeners.
        if (type === "loaded") ad.loaded = true;
        ad.emit(type === "loaded" ? "rewarded_loaded" : type, payload);
        await flush();
    };
    return {ad, answer, emit};
};

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
beforeEach(() => {
    resetAds();
    jest.clearAllTimers();
    jest.setSystemTime(new Date("2026-12-19T12:00:00Z"));
    setBlocklist([]);
    setCurrentRoute("/consulta");
    (globalThis as any).isAdsEnabled = true;
    (globalThis as any).adUnits = {rewarded: REWARDED};
    (globalThis as any).remoteConfigUtils = {};
});

describe("sem opções = como antes", () => {
    test("o true sai na recompensa, com o anúncio na tela; nenhum timer", async () => {
        const {answer, emit} = await start();
        expect(jest.getTimerCount()).toBe(0);
        await emit("loaded");
        await emit("opened");
        expect(answer.value).toBeNull();
        await emit("rewarded_earned_reward");
        expect(answer.value).toBe(true);
        await emit("closed");
        expect(names()).toEqual(["AdLOADED", "OPENED", "REWARDED", "AdCLOSED"]);
    });

    test("fechado antes do fim e erro de carga: false", async () => {
        const closed = await start();
        await closed.emit("loaded");
        await closed.emit("closed");
        expect(closed.answer.value).toBe(false);
        const failed = await start();
        await failed.emit("error", new Error("no fill"));
        expect(failed.answer.value).toBe(false);
    });
});

describe("untilClosed", () => {
    test("com recompensa, o true só sai no fechamento", async () => {
        const {answer, emit} = await start({untilClosed: true});
        await emit("loaded");
        await emit("rewarded_earned_reward");
        expect(answer.value).toBeNull();
        await emit("closed");
        expect(answer.value).toBe(true);
    });

    test("sem recompensa: false no fechamento; exibição que falha não pendura", async () => {
        const closed = await start({untilClosed: true});
        await closed.emit("loaded");
        await closed.emit("closed");
        expect(closed.answer.value).toBe(false);
        const notShown = await start({untilClosed: true});
        notShown.ad.showFails = true;
        await notShown.emit("loaded");
        expect(notShown.answer.value).toBe(false);
    });
});

describe("maxWaitMs", () => {
    test("passou do limite: false na hora, e o anúncio atrasado não aparece", async () => {
        const {ad, answer, emit} = await start({maxWaitMs: 12_000});
        jest.advanceTimersByTime(11_999);
        await flush();
        expect(answer.value).toBeNull();
        jest.advanceTimersByTime(1);
        await flush();
        expect(answer.value).toBe(false);
        await emit("loaded");
        expect(ad.shows).toBe(0);
        expect(ad.listenerCount()).toBe(0);
        expect(names()).toEqual([]);
    });

    test("carregou antes: aparece, o timer some e o limite não corta quem está assistindo", async () => {
        const {ad, answer, emit} = await start({maxWaitMs: 12_000, untilClosed: true});
        jest.advanceTimersByTime(3000);
        await emit("loaded");
        expect(ad.shows).toBe(1);
        expect(jest.getTimerCount()).toBe(0);
        jest.advanceTimersByTime(60_000);
        await flush();
        expect(answer.value).toBeNull();
        await emit("rewarded_earned_reward");
        await emit("closed");
        expect(answer.value).toBe(true);
    });

    test("timer suspenso (Activity pausada no Android): a hora também é conferida quando carrega", async () => {
        const {ad, answer, emit} = await start({maxWaitMs: 12_000});
        jest.setSystemTime(Date.now() + 40_000);
        await emit("loaded");
        expect(ad.shows).toBe(0);
        expect(answer.value).toBe(false);
    });

    test("erro de carga solta o timer; erro depois do limite não vira evento desta chamada", async () => {
        const failed = await start({maxWaitMs: 12_000});
        await failed.emit("error", new Error("no fill"));
        expect(failed.answer.value).toBe(false);
        expect(jest.getTimerCount()).toBe(0);
        expect(names()).toEqual(["AdERROR"]);
        const late = await start({maxWaitMs: 12_000});
        jest.advanceTimersByTime(12_000);
        await late.emit("error", new Error("no fill"));
        expect(names()).toEqual(["AdERROR"]);
    });
});
