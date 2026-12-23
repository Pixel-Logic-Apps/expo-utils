// review_type "popup-store" (1.5.10): o "Avaliar agora" do popup abre a loja (Android: a Play na tela inicial) em vez do
// pedido nativo e, só no Android, o card mostra o tutorial da Play. `popup` e os outros tipos seguem com o pedido nativo.
// `popup-always` / `popup-store-always` (1.5.11): o askForReview (de botão ou de tela) mostra o popup de novo para quem já
// avaliou; nos outros tipos essa pessoa recebe o pedido nativo.
import {beforeEach, expect, mock, test} from "bun:test";

const calls: string[] = [];
const events: Array<{name: string; params: any}> = [];
const storage = new Map<string, string>();
let os: "android" | "ios" = "android";
let storeOpens = true; // Utils.openReviewURL (iOS)
let linkingFails = false; // Linking.openURL (Android)

mock.module("react", () => ({default: {useState: () => [false, () => {}]}, useContext: () => null, useEffect: () => {}, useId: () => "id", useRef: (v: any) => ({current: v})}));
mock.module("react-native", () => ({
    View: "View",
    Text: "Text",
    TouchableOpacity: "TouchableOpacity",
    StyleSheet: {create: (s: any) => s},
    Image: "Image",
    Animated: {Value: class {}, View: "Animated.View"},
    Pressable: "Pressable",
    Alert: {alert: () => calls.push("Alert.alert")},
    DeviceEventEmitter: {emit: (name: string) => calls.push(`emit:${name}`), addListener: () => ({remove: () => {}})},
    Easing: {},
    Linking: {
        openURL: async (url: string) => {
            calls.push(`openURL:${url}`);
            if (linkingFails) throw new Error("sem app para o link");
        },
    },
    Platform: {
        get OS() {
            return os;
        },
        select: (spec: any) => spec[os] ?? spec.default,
    },
    StatusBar: {},
    useWindowDimensions: () => ({width: 400, height: 900}),
}));
mock.module("@react-native-async-storage/async-storage", () => ({
    default: {
        getItem: async (key: string) => storage.get(key) ?? null,
        setItem: async (key: string, value: string) => void storage.set(key, value),
    },
}));
mock.module("react-native-safe-area-context", () => ({SafeAreaInsetsContext: {}}));
mock.module("expo-store-review", () => ({requestReview: async () => void calls.push("requestReview")}));
mock.module("expo-application", () => ({applicationName: "App", applicationId: "com.exemplo.app"}));
mock.module("expo-constants", () => ({default: {expoConfig: {extra: {}}}}));
mock.module("expo-localization", () => ({getLocales: () => [{languageCode: "pt"}]}));
mock.module("../assets/banner-star.jpg", () => ({default: 1}));
mock.module("../utils/Utils", () => ({
    default: {
        openReviewURL: async () => {
            calls.push("openReviewURL");
            return storeOpens;
        },
    },
    expoUtilsLog: () => {},
}));
mock.module("../utils/analytics", () => ({logUtilsEvent: (name: string, params: any) => void events.push({name, params})}));
mock.module("../utils/review-tutorial", () => ({ReviewTutorial: "ReviewTutorial"}));
mock.module("../utils/squircle", () => ({SquircleCorners: "SquircleCorners", SquircleFill: "SquircleFill"}));
mock.module("../utils/retention-modal", () => ({RetentionModalSlot: () => null}));
mock.module("../utils/native-alert-slot", () => ({NativeAlertSlot: () => null}));
mock.module("../utils/push-prompt-modal", () => ({PushPromptSlot: () => null}));
mock.module("../utils/debug-screen", () => ({DebugSlot: () => null}));
mock.module("../utils/glass-button", () => ({GLASS_SECONDARY: "#000", GlassButton: "GlassButton"}));

const review = await import("../utils/ask-for-review");

const setReviewType = (reviewType?: string) => {
    (globalThis as any).remoteConfigUtils = reviewType === undefined ? {} : {review_type: reviewType};
};
const storeRequests = () => events.filter((e) => e.name === "review_store_requested").map((e) => e.params);

beforeEach(() => {
    calls.length = 0;
    events.length = 0;
    storage.clear();
    os = "android";
    storeOpens = true;
    linkingFails = false;
    setReviewType(undefined);
});

test("popup-store e popup-store-always: abrem a loja nas duas plataformas; o tutorial só no Android", () => {
    for (const reviewType of ["popup-store", "popup-store-always"]) {
        setReviewType(reviewType);
        os = "android";
        expect(review.popupOpensStore()).toBe(true);
        expect(review.popupShowsTutorial()).toBe(true);
        os = "ios";
        expect(review.popupOpensStore()).toBe(true);
        expect(review.popupShowsTutorial()).toBe(false);
    }
});

test("só os -always repetem o popup", () => {
    for (const reviewType of ["popup-always", "popup-store-always"]) {
        setReviewType(reviewType);
        expect(review.popupRepeats()).toBe(true);
    }
    for (const reviewType of ["popup", "popup-store", "store-review", "dialog", undefined]) {
        setReviewType(reviewType);
        expect(review.popupRepeats()).toBe(false);
    }
});

test("popup, popup-always, os outros tipos e RC sem review_type: pedido nativo, sem tutorial", () => {
    for (const reviewType of ["popup", "popup-always", "store-review", "dialog", undefined]) {
        setReviewType(reviewType);
        for (const platform of ["android", "ios"] as const) {
            os = platform;
            expect(review.popupOpensStore()).toBe(false);
            expect(review.popupShowsTutorial()).toBe(false);
        }
    }
});

test("askForReview com os 4 popups abre o popup (não o alerta do sistema)", async () => {
    for (const reviewType of ["popup", "popup-store", "popup-always", "popup-store-always"]) {
        calls.length = 0;
        setReviewType(reviewType);
        await review.askForReview(undefined, undefined, 0);
        expect(calls).toEqual(["emit:showReviewPopup"]);
    }
});

const requests = () => events.filter((e) => e.name === "review_request").map((e) => e.params);

test("quem ainda não avaliou: o pedido do review_type", async () => {
    setReviewType("popup-store");
    await review.askForReview(undefined, undefined, 0);
    expect(calls).toEqual(["emit:showReviewPopup"]);
    expect(requests()).toEqual([{type: "popup-store", repeat: false, show_delay_ms: 0}]);

    calls.length = 0;
    setReviewType("store-review");
    await review.askForReview(undefined, undefined, 0);
    expect(calls).toEqual(["requestReview"]);
});

test("quem já avaliou, com -always: o popup de novo, sem o pedido nativo", async () => {
    storage.set("@user_rated", "true");
    for (const reviewType of ["popup-always", "popup-store-always"]) {
        calls.length = 0;
        events.length = 0;
        setReviewType(reviewType);
        await review.askForReview(undefined, undefined, 0);
        expect(calls).toEqual(["emit:showReviewPopup"]);
        expect(requests()).toEqual([{type: reviewType, repeat: true, show_delay_ms: 0}]);
        expect(storeRequests()).toEqual([]);
    }
});

test("quem já avaliou, sem -always: o pedido nativo, sem popup", async () => {
    storage.set("@user_rated", "true");
    for (const reviewType of ["popup", "popup-store", "store-review", "dialog", undefined]) {
        calls.length = 0;
        events.length = 0;
        setReviewType(reviewType);
        await review.askForReview(undefined, undefined, 0);
        expect(calls).toEqual(["requestReview"]);
        expect(storeRequests()).toEqual([{origin: "repeat", target: "native"}]);
        expect(requests()).toEqual([]);
    }
});

test("quem já avaliou, sem -always: o pedido nativo espera o mesmo showDelay / review_show_delay", async () => {
    storage.set("@user_rated", "true");
    setReviewType("popup-store");
    let start = Date.now();
    await review.askForReview(undefined, undefined, 40);
    expect(Date.now() - start).toBeGreaterThanOrEqual(35);
    expect(calls).toEqual(["requestReview"]);

    calls.length = 0;
    (globalThis as any).remoteConfigUtils = {review_type: "popup", review_show_delay: 40};
    start = Date.now();
    await review.askForReview();
    expect(Date.now() - start).toBeGreaterThanOrEqual(35);
    expect(calls).toEqual(["requestReview"]);
});

const PLAY = "openURL:https://play.google.com/store/apps";

test("botão do popup-store no Android: a Play na tela inicial (link https verificado), onde o tutorial começa; sem o nativo", async () => {
    await review.handleReviewSubmission("popup", {openStore: true});
    expect(calls).toEqual([PLAY]);
    expect(storage.get("@user_rated")).toBe("true");
    expect(storeRequests()).toEqual([{origin: "popup", target: "store_page"}]);
});

test("botão do popup-store no iOS: App Store em Escrever avaliação (Utils.openReviewURL); sem o nativo", async () => {
    os = "ios";
    await review.handleReviewSubmission("popup", {openStore: true});
    expect(calls).toEqual(["openReviewURL"]);
    expect(storeRequests()).toEqual([{origin: "popup", target: "store_page"}]);
});

test("loja que não abre (Android sem app para o link; iOS sem o ID da App Store): cai no pedido nativo", async () => {
    linkingFails = true;
    await review.handleReviewSubmission("popup", {openStore: true});
    expect(calls).toEqual([PLAY, "requestReview"]);
    expect(storeRequests()).toEqual([{origin: "popup", target: "native"}]);

    calls.length = 0;
    events.length = 0;
    os = "ios";
    storeOpens = false;
    await review.handleReviewSubmission("popup", {openStore: true});
    expect(calls).toEqual(["openReviewURL", "requestReview"]);
    expect(storeRequests()).toEqual([{origin: "popup", target: "native"}]);
});

test("sem openStore (popup, dialog, botão manual do app): pedido nativo, como antes", async () => {
    setReviewType("popup-store");
    await review.handleReviewSubmission("manual");
    expect(calls).toEqual(["requestReview"]);
    expect(storage.get("@user_rated")).toBe("true");
    expect(storeRequests()).toEqual([{origin: "manual", target: "native"}]);
});
