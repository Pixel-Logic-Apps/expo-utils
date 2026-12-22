// Botão dos modais da lib (utils/glass-button.tsx): quando é o vidro nativo do iOS 26 e quando é a cápsula em RN.
import {describe, expect, test} from "bun:test";
import {Clock, freshModules} from "./helpers/fresh-modules";

const modifier = () => () => ({});

interface Phone {
    os?: string;
    version?: string | number;
    core?: [number, number];
    detached?: boolean;
}

/** O botão principal e o só de texto, como o React os recebe. */
const elements = ({os = "ios", version = "26.5", core, detached}: Phone, props: Record<string, unknown> = {}) => {
    const load = freshModules(
        {
            react: {__esModule: true, default: {createElement: (type: unknown, props: any, ...children: unknown[]) => ({type, props: {...props, children}})}},
            "react-native": {
                ActivityIndicator: "ActivityIndicator",
                Platform: {OS: os, Version: version},
                StyleSheet: {create: (styles: unknown) => styles},
                Text: "RNText",
                TouchableOpacity: "TouchableOpacity",
                View: "View",
            },
            expo: {requireOptionalNativeModule: () => ({})},
            "@expo/ui/swift-ui": {Button: "Button", Host: "Host", ProgressView: "ProgressView", Text: "Text"},
            "@expo/ui/swift-ui/modifiers": {
                ...Object.fromEntries(
                    ["buttonStyle", "contentShape", "controlSize", "disabled", "foregroundStyle", "frame", "lineLimit", "minimumScaleFactor", "multilineTextAlignment", "padding", "tint"].map((name) => [name, modifier()]),
                ),
                shapes: {rectangle: modifier()},
            },
        },
        new Clock(),
        core ? {expo: {expoModulesCoreVersion: {major: core[0], minor: core[1]}}} : {},
    );
    return ["filled", "text"].map((variant) => load("glass-button").GlassButton({label: "Ativar", onPress: () => {}, textColor: "#000000", variant, detached, ...props}));
};

/** O que o botão desenha: `Host` (o vidro nativo) ou `TouchableOpacity` (a cápsula). */
const draws = (phone: Phone) => elements(phone).map(({type, props}) => (type === "View" ? props.children[0].type : type));

const GLASS = ["Host", "Host"];
const CAPSULE = ["TouchableOpacity", "TouchableOpacity"];

describe("vidro nativo ou cápsula", () => {
    test("no iOS 26 em diante é o vidro; antes, e no Android, a cápsula", () => {
        expect(draws({})).toEqual(GLASS);
        expect(draws({version: "27.2"})).toEqual(GLASS);
        expect(draws({version: "18.6"})).toEqual(CAPSULE);
        expect(draws({os: "android", version: 36})).toEqual(CAPSULE);
    });

    test("na camada posta direto na janela, o vidro só com o expo-modules-core 58.2.0 ou mais novo no binário: antes ele some", () => {
        for (const core of [[58, 2], [58, 3], [59, 0]] as [number, number][]) expect(draws({detached: true, core})).toEqual(GLASS);
        for (const core of [undefined, [57, 0], [57, 9], [58, 0], [58, 1]] as ([number, number] | undefined)[]) expect(draws({detached: true, core})).toEqual(CAPSULE);
        // O antigo não muda nada nos outros modais.
        expect(draws({core: [58, 0]})).toEqual(GLASS);
        expect(draws({detached: true, core: [58, 2], version: "18.6"})).toEqual(CAPSULE);
    });

    test("nessa camada o leitor de tela não enxerga o SwiftUI: quem responde pelo botão é uma View", () => {
        const taps: string[] = [];
        const onPress = () => taps.push("tocou");
        for (const {type, props} of elements({detached: true, core: [58, 2]}, {onPress, style: {flex: 1}})) {
            expect(type).toBe("View");
            expect(props).toMatchObject({accessible: true, accessibilityRole: "button", accessibilityLabel: "Ativar", accessibilityState: {disabled: false, busy: false}, style: {flex: 1}});
            props.onAccessibilityTap();
        }
        expect(taps).toEqual(["tocou", "tocou"]);
        for (const {props} of elements({detached: true, core: [58, 2]}, {onPress, disabled: true})) {
            expect(props.accessibilityState.disabled).toBe(true);
            props.onAccessibilityTap();
        }
        expect(taps.length).toBe(2);
        expect(elements({}).map(({type}) => type)).toEqual(GLASS);
    });
});
