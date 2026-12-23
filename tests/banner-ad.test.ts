// BannerAdComponent (utils/banner-ad.tsx): sem prop e sem chave no Remote Config, o BannerAd recebe os mesmos argumentos de
// sempre; tamanho grande (prop size e banner_size), recolhível em cima ou embaixo (placement), desligado
// (banner_collapsible_enabled) e com intervalo mínimo (banner_collapsible_min_interval_seconds); e o lugar guardado no iPhone
// até a 1ª carga terminar (banner-slot.tsx). React não está instalado neste repo: os hooks são por índice e o re-render é na
// mão, lendo a árvore que o componente devolve.
import {afterAll, beforeAll, beforeEach, describe, expect, jest, mock, test} from "bun:test";

let states: any[] = [];
let hook = 0;
let effects: Array<() => any> = [];
const session = {remote: {is_ads_enabled: true} as any, premium: false, consent: Promise.resolve() as Promise<void>};
const element = (type: any, props: any) => ({type, props});
mock.module("react", () => ({
    default: {},
    memo: (fn: any) => fn,
    useState: (initial: any) => {
        const i = hook++;
        if (!(i in states)) states[i] = typeof initial === "function" ? initial() : initial;
        return [states[i], (value: any) => (states[i] = typeof value === "function" ? value(states[i]) : value)];
    },
    useRef: (initial: any) => {
        const i = hook++;
        if (!(i in states)) states[i] = {current: initial};
        return states[i];
    },
    useEffect: (fn: () => any) => effects.push(fn),
}));
mock.module("react/jsx-runtime", () => ({jsx: element, jsxs: element, Fragment: "Fragment"}));
mock.module("react/jsx-dev-runtime", () => ({jsxDEV: element, Fragment: "Fragment"}));
const View = () => null;
const device = {OS: "ios", width: 440, height: 956};
mock.module("react-native", () => ({Platform: {get OS() { return device.OS; }}, View, useWindowDimensions: () => device}));
const BannerAd = () => null;
mock.module("react-native-google-mobile-ads", () => ({
    BannerAd,
    BannerAdSize: {ANCHORED_ADAPTIVE_BANNER: "ANCHORED_ADAPTIVE_BANNER", LARGE_ANCHORED_ADAPTIVE_BANNER: "LARGE_ANCHORED_ADAPTIVE_BANNER"},
    TestIds: {BANNER: "test-banner"},
}));
mock.module("../utils/Utils", () => ({
    default: {getRemoteConfigUtils: async () => session.remote},
    expoUtilsLog: () => {},
    whenAdsConsentReady: () => session.consent,
}));
mock.module("../utils/PremiumUtils", () => ({PremiumUtils: {getIsPremiumStatus: async () => session.premium}}));
const revenue: any[][] = [];
mock.module("../utils/ad-revenue", () => ({logAdRevenue: (...args: any[]) => revenue.push(args)}));

(globalThis as any).__DEV__ = false;
const {default: BannerAdComponent} = await import("../utils/banner-ad");
const {bannerHeight} = await import("../utils/banner-options");
const {setBlocklist} = await import("../utils/AdPlacementTracker");

const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
};
type Props = {unitId?: string; tag?: string; size?: any; placement?: any};
/** Monta um banner novo e devolve como renderizar de novo e desmontar. */
const mount = async (props: Props = {}) => {
    const own: any[] = [];
    let slot: any = null;
    const render = (next: Props = props): any => {
        states = own;
        hook = 0;
        const tree: any = BannerAdComponent(next);
        if (!tree) return tree;
        slot = tree.type(tree.props);
        expect([slot.type, slot.props.collapsable, slot.props.children.type]).toEqual([View, false, BannerAd]);
        return slot.props.children.props;
    };
    /** O tamanho guardado para o banner neste render; undefined = o do próprio BannerAd. */
    const reserved = () => {
        render();
        return slot.props.style;
    };
    effects = [];
    const first = render();
    const cleanups = effects.map((fn) => fn()); // deps []: só os efeitos do 1º render rodam
    const unmount = () => cleanups.forEach((fn) => fn?.());
    await flush();
    return {first, render, reserved, unmount};
};
/** O que o BannerAd pede ao SDK: tamanho e extra do recolhível (null = banner comum). */
const request = async (props: Props = {}) => {
    const {size, requestOptions} = (await mount(props)).render();
    return [size, requestOptions?.networkExtras?.collapsible ?? null];
};
const STANDARD = "ANCHORED_ADAPTIVE_BANNER";
const LARGE = "LARGE_ANCHORED_ADAPTIVE_BANNER";

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
let day = 0;
beforeEach(() => {
    jest.setSystemTime(new Date(Date.UTC(2026, 11, 1 + day++))); // um dia por teste: o intervalo de um não vaza para o outro
    revenue.length = 0;
    session.remote = {is_ads_enabled: true};
    session.premium = false;
    session.consent = Promise.resolve();
    setBlocklist([]);
    (globalThis as any).isAdsEnabled = true;
    (globalThis as any).adUnits = {banner: "ca-app-pub-1/banner"};
    Object.assign(device, {OS: "ios", width: 440, height: 956});
});

describe("sem prop e sem chave = o banner de sempre", () => {
    test("os mesmos argumentos no BannerAd, e só eles", async () => {
        const {first, render} = await mount({tag: "home"});
        expect(first).toBe(false); // nada antes da confirmação
        const props = render();
        expect(props).toEqual({
            size: STANDARD,
            requestOptions: {networkExtras: {collapsible: "bottom"}},
            unitId: "ca-app-pub-1/banner",
            onAdLoaded: expect.any(Function),
            onAdFailedToLoad: expect.any(Function),
            // Só avisam o JavaScript, para a tela de debug: o nativo recebe o mesmo.
            onAdImpression: expect.any(Function),
            onAdClicked: expect.any(Function),
            onPaid: expect.any(Function),
        });
        expect(JSON.stringify(props.requestOptions)).toBe('{"networkExtras":{"collapsible":"bottom"}}'); // é o texto que vai ao nativo
        props.onPaid({value: 1});
        expect(revenue[0][0]).toBe("banner");
        expect(revenue[0][1]).toMatch(/_banner_\d+$/);
    });

    test("todo banner pede o recolhível, sem intervalo, como antes", async () => {
        for (let i = 0; i < 3; i++) expect(await request()).toEqual([STANDARD, "bottom"]);
    });

    test("unitId da prop, premium, desligado, bloqueado e sem unitId: como antes", async () => {
        expect((await mount({unitId: "outro"})).render().unitId).toBe("outro");
        session.premium = true;
        expect((await mount()).render()).toBe(false);
        session.premium = false;
        session.remote = {is_ads_enabled: false};
        expect((await mount()).render()).toBe(false);
        session.remote = {is_ads_enabled: true};
        setBlocklist(["banner"]);
        expect((await mount()).render()).toBeNull();
        setBlocklist([]);
        (globalThis as any).adUnits = {};
        expect((await mount()).render()).toBeNull();
    });
});

describe("tamanho grande", () => {
    test("prop size large, recolhível junto", async () => {
        expect(await request({size: "large"})).toEqual([LARGE, "bottom"]);
        expect(await request({size: "standard"})).toEqual([STANDARD, "bottom"]);
    });

    test("banner_size no Remote Config liga sem a prop e vence a prop, nos dois sentidos", async () => {
        session.remote = {is_ads_enabled: true, banner_size: "large"};
        expect(await request()).toEqual([LARGE, "bottom"]);
        expect(await request({size: "standard"})).toEqual([LARGE, "bottom"]);
        session.remote = {is_ads_enabled: true, banner_size: "standard"};
        expect(await request({size: "large"})).toEqual([STANDARD, "bottom"]);
    });

    test("valor inválido não vale: Remote Config inválido deixa a prop; prop inválida deixa o padrão", async () => {
        for (const banner_size of ["", "LARGE", "grande", 1, true, null, {}]) {
            session.remote = {is_ads_enabled: true, banner_size};
            expect(await request({size: "large"})).toEqual([LARGE, "bottom"]);
            expect(await request()).toEqual([STANDARD, "bottom"]);
        }
        session.remote = {is_ads_enabled: true};
        expect(await request({size: "enorme"})).toEqual([STANDARD, "bottom"]);
    });
});

describe("posição", () => {
    test("placement top: o recolhível ancora em cima, nos dois tamanhos; bottom ou inválido, embaixo", async () => {
        expect(await request({placement: "top"})).toEqual([STANDARD, "top"]);
        expect(await request({placement: "top", size: "large"})).toEqual([LARGE, "top"]);
        expect(await request({placement: "bottom", size: "large"})).toEqual([LARGE, "bottom"]);
        expect(await request({placement: "meio"})).toEqual([STANDARD, "bottom"]);
    });
});

describe("recolhível pelo Remote Config", () => {
    test("banner_collapsible_enabled false: banner comum, do tamanho pedido; outro valor não desliga", async () => {
        session.remote = {is_ads_enabled: true, banner_collapsible_enabled: false};
        expect((await mount()).render().requestOptions).toBeUndefined();
        expect(await request({size: "large", placement: "top"})).toEqual([LARGE, null]);
        for (const value of [true, undefined, null, "false", 0]) {
            session.remote = {is_ads_enabled: true, banner_collapsible_enabled: value};
            expect(await request()).toEqual([STANDARD, "bottom"]);
        }
    });

    test("intervalo mínimo: dentro dele o banner sai comum, seja qual for; ele conta do último pedido que abre grande", async () => {
        session.remote = {is_ads_enabled: true, banner_collapsible_min_interval_seconds: 180};
        expect(await request({tag: "home"})).toEqual([STANDARD, "bottom"]);
        jest.setSystemTime(Date.now() + 100_000);
        expect(await request({tag: "calendario", size: "large"})).toEqual([LARGE, null]);
        jest.setSystemTime(Date.now() + 79_999); // 179,999 s depois do 1º: o comum do meio não reinicia a conta
        expect(await request({tag: "home"})).toEqual([STANDARD, null]);
        jest.setSystemTime(Date.now() + 1);
        expect(await request({tag: "chat", placement: "top"})).toEqual([STANDARD, "top"]);
        expect(await request({tag: "home"})).toEqual([STANDARD, null]);
    });

    test("0, negativo ou inválido: sem intervalo; relógio que voltou não prende", async () => {
        for (const value of [0, -5, "180", null, NaN]) {
            session.remote = {is_ads_enabled: true, banner_collapsible_min_interval_seconds: value};
            expect(await request()).toEqual([STANDARD, "bottom"]);
            expect(await request()).toEqual([STANDARD, "bottom"]);
        }
        session.remote = {is_ads_enabled: true, banner_collapsible_min_interval_seconds: 180};
        jest.setSystemTime(Date.now() - 3_600_000);
        expect(await request()).toEqual([STANDARD, "bottom"]);
    });

    test("banner que não chega a pedir anúncio (desmontou antes, premium, desligado) não gasta o intervalo", async () => {
        session.remote = {is_ads_enabled: true, banner_collapsible_min_interval_seconds: 180};
        let release: () => void = () => {};
        session.consent = new Promise<void>((resolve) => (release = resolve));
        const gone = await mount();
        gone.unmount();
        release();
        await flush();
        expect(gone.render()).toBe(false);
        session.consent = Promise.resolve();
        session.premium = true;
        await mount();
        session.premium = false;
        session.remote = {...session.remote, is_ads_enabled: false};
        await mount();
        session.remote = {...session.remote, is_ads_enabled: true};
        expect(await request()).toEqual([STANDARD, "bottom"]);
    });
});

describe("lugar guardado no iPhone", () => {
    test("do pedido até o anúncio chegar, do tamanho que ele vai ter; depois, o tamanho é o do BannerAd", async () => {
        for (const [size, height] of [["large", 138], ["standard", 68]]) {
            const {render, reserved} = await mount({size});
            expect(reserved()).toMatchObject({width: 440, height});
            render().onAdLoaded({width: 440, height});
            expect(reserved()).toBeUndefined();
        }
    });

    test("1ª carga sem anúncio: não sobra espaço vazio, e o BannerAd continua montado para a próxima tentativa", async () => {
        const {render, reserved} = await mount({size: "large"});
        render().onAdFailedToLoad(new Error("no-fill"));
        expect(reserved()).toBeUndefined();
        expect(render().unitId).toBe("ca-app-pub-1/banner");
    });

    test("Android: a altura vem do próprio BannerAd", async () => {
        device.OS = "android";
        expect((await mount({size: "large"})).reserved()).toBeUndefined();
    });

    test("a altura é a do SDK do Google (medida na 13.13): em pé, e deitado numa tela de 440", () => {
        const measured: Array<[number, number, number]> = [
            [320, 50, 100], [350, 55, 109], [360, 56, 113], [375, 59, 117], [390, 61, 122], [393, 61, 123], [402, 63, 126],
            [414, 65, 129], [420, 66, 131], [428, 67, 134], [430, 67, 134], [440, 68, 138], [480, 68, 150], [500, 68, 150],
            [600, 77, 150], [678, 84, 150], [694, 86, 150], [744, 90, 150], [834, 90, 150], [1032, 90, 150],
        ];
        for (const [width, standard, large] of measured) {
            expect([width, bannerHeight("standard", width, 1366), bannerHeight("large", width, 1366)]).toEqual([width, standard, large]);
        }
        for (const width of [568, 844, 956]) {
            expect([bannerHeight("standard", width, 440), bannerHeight("large", width, 440)]).toEqual([66, 88]);
        }
    });
});

test("o formato é decidido uma vez por banner: re-render, prop nova ou Remote Config novo não recarregam o anúncio", async () => {
    session.remote = {is_ads_enabled: true, banner_collapsible_min_interval_seconds: 180};
    const {render} = await mount({size: "large"});
    const before = [render().size, JSON.stringify(render().requestOptions)];
    session.remote = {is_ads_enabled: true, banner_size: "standard", banner_collapsible_enabled: false};
    jest.setSystemTime(Date.now() + 10_000);
    const after = render({size: "standard", placement: "top"});
    expect([after.size, JSON.stringify(after.requestOptions)]).toEqual(before);
});
