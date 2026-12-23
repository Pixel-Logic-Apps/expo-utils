// Botão dos modais da lib (utils/glass-button.tsx): quando é o vidro nativo do iOS 26 e quando é a cápsula em RN.
import {describe, expect, test} from "bun:test";
import {Clock, freshModules} from "./helpers/fresh-modules";

const modifier = () => () => ({});

interface Phone {
    os?: string;
    version?: string | number;
}

/** O que o botão principal e o só de texto desenham: `Host` (o vidro nativo) ou `TouchableOpacity` (a cápsula). */
const draws = ({os = "ios", version = "26.5"}: Phone) => {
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
    );
    return ["filled", "text"].map((variant) => load("glass-button").GlassButton({label: "Ativar", onPress: () => {}, textColor: "#000000", variant}).type);
};

const GLASS = ["Host", "Host"];
const CAPSULE = ["TouchableOpacity", "TouchableOpacity"];

describe("vidro nativo ou cápsula", () => {
    test("no iOS 26 em diante é o vidro; antes, e no Android, a cápsula", () => {
        expect(draws({})).toEqual(GLASS);
        expect(draws({version: "27.2"})).toEqual(GLASS);
        expect(draws({version: "18.6"})).toEqual(CAPSULE);
        expect(draws({os: "android", version: 36})).toEqual(CAPSULE);
    });
});
