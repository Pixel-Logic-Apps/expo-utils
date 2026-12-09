// review_type "popup-store" (1.5.10): o "Avaliar agora" do popup abre a página do app na loja em vez do pedido nativo
// e, só no Android, o card mostra o tutorial da Play. `popup` e os outros tipos seguem com o pedido nativo.
import {beforeEach, expect, mock, test} from "bun:test";

const calls: string[] = [];
const events: Array<{name: string; params: any}> = [];
const storage = new Map<string, string>();
let os: "android" | "ios" = "android";
let storeOpens = true; // Utils.openReviewURL (iOS)
let linkingFails = false; // Linking.openURL (Android)

mock.module("react", () => ({default: {useState: () => [false, () => {}]}, useContext: () => null, useEffect: () => {}, useRef: (v: any) => ({current: v})}));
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

test("popup-store: abre a loja nas duas plataformas; o tutorial só no Android", () => {
    setReviewType("popup-store");
    expect(review.popupOpensStore()).toBe(true);
    expect(review.popupShowsTutorial()).toBe(true);
    os = "ios";
    expect(review.popupOpensStore()).toBe(true);
    expect(review.popupShowsTutorial()).toBe(false);
});

test("popup, os outros tipos e RC sem review_type: pedido nativo, sem tutorial", () => {
    for (const reviewType of ["popup", "store-review", "dialog", undefined]) {
        setReviewType(reviewType);
        for (const platform of ["android", "ios"] as const) {
            os = platform;
            expect(review.popupOpensStore()).toBe(false);
            expect(review.popupShowsTutorial()).toBe(false);
        }
    }
});

test("askForReview com popup-store abre o popup (não o alerta do sistema)", async () => {
    setReviewType("popup-store");
    await review.askForReview(undefined, undefined, 0);
    expect(calls).toEqual(["emit:showReviewPopup"]);
});

test("askForReview não mostra nada para quem já tocou em Avaliar agora", async () => {
    setReviewType("popup-store");
    storage.set("@user_rated", "true");
    await review.askForReview(undefined, undefined, 0);
    expect(calls).toEqual([]);
});

const PLAY = "openURL:https://play.google.com/store/apps/details?id=com.exemplo.app";

test("botão do popup-store no Android: link https da Play (App Links), não o market:// implícito; sem o nativo", async () => {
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
