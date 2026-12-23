// Botões do convite das notificações (utils/prompt-button.*): os do sistema, com o SwiftUI no iPhone e o Material 3 no Android.
import {describe, expect, test} from "bun:test";
import {Clock, freshModules} from "./helpers/fresh-modules";

type Element = {type: string; props: any};
const createElement = (type: unknown, props: any, ...children: unknown[]) => ({type, props: {...props, children}});
/** Cada modificador vira `[nome, ...argumentos]`. */
const modifiers = (...names: string[]) => Object.fromEntries(names.map((name) => [name, (...args: unknown[]) => [name, ...args]]));

const BASE = {label: "Continuar", onPress: () => {}, dark: false};
/** Versão do expo-modules-core do binário; `null`: um que não diz qual é. */
type Core = [number, number, number] | null;
const binary = (core: Core) => (core ? {expo: {expoModulesCoreVersion: {major: core[0], minor: core[1], patch: core[2]}}} : {});
const reactNative = (os: string, version: string | number, fontScale: number) => ({
    Platform: {OS: os, Version: version},
    PlatformColor: (name: string) => name,
    Pressable: "Pressable",
    StyleSheet: {create: (styles: unknown) => styles},
    Text: "RNText",
    useWindowDimensions: () => ({fontScale}),
    View: "View",
});

describe("iPhone", () => {
    interface Phone {
        version?: string;
        core?: Core;
        expoUI?: boolean;
        fontScale?: number;
        /** largura do botão, já medida */
        width?: number;
    }
    const phone = ({version = "27.2", core = [58, 2, 3], expoUI = true, fontScale = 1, width = 0}: Phone = {}) =>
        freshModules(
            {
                react: {__esModule: true, default: {createElement}, useState: () => [width, () => {}]},
                "react-native": reactNative("ios", version, fontScale),
                expo: {requireOptionalNativeModule: () => (expoUI ? {} : null)},
                "@expo/ui/swift-ui": {Button: "Button", Host: "Host", Text: "Text"},
                "@expo/ui/swift-ui/modifiers": {
                    ...modifiers(
                        ...["buttonBorderShape", "buttonStyle", "contentShape", "controlSize", "font", "foregroundStyle", "frame", "labelStyle", "lineLimit"],
                        ...["minimumScaleFactor", "multilineTextAlignment", "opacity", "padding", "tint"],
                    ),
                    shapes: {rectangle: () => "rectangle"},
                },
            },
            new Clock(),
            binary(core),
        )("prompt-button.ios");
    const button = (props: Record<string, unknown>, options?: Phone): Element => phone(options).PromptButton({...BASE, ...props});
    /** O botão do SwiftUI dentro do botão do convite, com os modificadores dele e os do rótulo. */
    const native = (props: Record<string, unknown>, options?: Phone) => {
        const swiftUI = button(props, options).props.children[0].props.children[0] as Element;
        return {type: swiftUI.type, look: Object.fromEntries(swiftUI.props.modifiers), text: Object.fromEntries(swiftUI.props.children[0].props.modifiers)};
    };

    test("é o botão do SwiftUI; em binário com o expo-modules-core antigo, ou sem o @expo/ui, onde ele não aparece, é o desenhado", () => {
        for (const kind of ["filled", "text", "system"]) {
            for (const core of [[58, 2, 3], [58, 3, 0], [59, 0, 0]] as Core[]) expect(native({kind}, {core}).type).toBe("Button");
            // Até o 58.2.2, arrastar a partir do botão do SwiftUI podia contar como toque nele.
            for (const core of [[57, 9, 9], [58, 0, 30], [58, 2, 2], null] as Core[]) expect(button({kind}, {core}).type).toBe("Pressable");
            expect(button({kind}, {expoUI: false}).type).toBe("Pressable");
        }
        // Só o do SwiftUI fica com o dedo, e pede a rolagem em volta para arrastar a partir dele.
        expect(phone().KEEPS_TOUCH).toBe(true);
        expect(phone({core: [58, 2, 2]}).KEEPS_TOUCH).toBe(false);
    });

    test("o principal é o de vidro no iOS 26 em diante e o cheio antes; o de texto não tem fundo", () => {
        expect(native({kind: "filled", color: "#FFCC00"}).look).toMatchObject({buttonStyle: "glassProminent", controlSize: "large", tint: "#FFCC00"});
        expect(native({kind: "filled", color: "#FFCC00"}, {version: "26.0"}).look.buttonStyle).toBe("glassProminent");
        expect(native({kind: "filled", color: "#FFCC00"}, {version: "18.6"}).look.buttonStyle).toBe("borderedProminent");
        expect(native({kind: "filled", color: "#FFCC00", compact: true}).look.controlSize).toBe("regular");
        expect(native({kind: "text"}).look).toEqual({buttonStyle: "plain"});
    });

    test("no só texto, o do alerta: sem cor escolhida, o cinza que o alerta daquela versão usa; com cor, o cheio dela", () => {
        expect(native({kind: "system"}).look).toEqual({buttonStyle: "bordered", controlSize: "regular", tint: "rgba(0,0,0,0.74)"});
        expect(native({kind: "system"}, {version: "26.4"}).look.tint).toBe("rgba(0,0,0,0.5)");
        expect(native({kind: "system", dark: true}).look.tint).toBe("rgba(255,255,255,0.5)");
        expect(native({kind: "system", color: "#FFCC00"}).look).toMatchObject({buttonStyle: "borderedProminent", tint: "#FFCC00"});
        // Lado a lado o rótulo fica em uma linha; sozinho ou empilhado, quebra, como no alerta.
        expect(native({kind: "system", place: "row"}).text.lineLimit).toBe(1);
        expect(native({kind: "system", place: "first"}).text.lineLimit).toBeUndefined();
        expect(native({kind: "system"}, {fontScale: 1.35}).text.font).toEqual({size: 17 * 1.35, weight: "medium"});
    });

    test("o rótulo comprido encolhe numa linha; o que não cabe nem no menor tamanho quebra em duas", () => {
        const long = "Quero receber as notícias do Pé-de-Meia agora";
        expect(native({kind: "filled"}, {width: 340}).text).toMatchObject({lineLimit: 1, minimumScaleFactor: 0.6});
        expect(native({kind: "filled", label: long}, {width: 340}).text.lineLimit).toBe(1);
        expect(native({kind: "filled", label: long}, {width: 340, fontScale: 1.6}).text.lineLimit).toBe(2);
        expect(button({kind: "filled", label: long}, {width: 340, fontScale: 1.6, core: [58, 0, 0]}).props.children[0].props.numberOfLines).toBe(2);
    });

    test("nessa camada o leitor de tela não enxerga o SwiftUI: quem responde pelo botão é uma View; travado, ninguém responde", () => {
        const taps: string[] = [];
        const onPress = () => taps.push("tocou");
        const free = button({kind: "filled", onPress, style: {flex: 1}});
        expect(free.type).toBe("View");
        expect(free.props).toMatchObject({accessible: true, accessibilityRole: "button", accessibilityLabel: "Continuar", accessibilityState: {disabled: false}, pointerEvents: "auto", style: {flex: 1}});
        free.props.onAccessibilityTap();
        expect(taps).toEqual(["tocou"]);
        const locked = button({kind: "system", onPress, disabled: true});
        expect(locked.props).toMatchObject({accessibilityState: {disabled: true}, pointerEvents: "none"});
        expect(locked.props.onAccessibilityTap).toBeUndefined();
        expect(native({kind: "system", disabled: true}).text.opacity).toBe(0.38);
        expect(button({kind: "system", disabled: true}, {core: [58, 0, 0]}).props).toMatchObject({disabled: true, onPress: undefined});
    });

    test("o X é o do sistema, redondo; por cima de uma imagem, o de vidro", () => {
        const close = (props: Record<string, unknown>, options?: Phone) => phone(options).PromptClose({label: "Fechar", onPress: () => {}, color: "#000000", dark: false, ...props}).props.children[0] as Element;
        const look = (props: Record<string, unknown>, options?: Phone) => {
            const {systemImage, modifiers: all} = close(props, options).props.children[0].props;
            return {systemImage, ...Object.fromEntries(all)};
        };
        expect(look({})).toMatchObject({systemImage: "xmark", labelStyle: "iconOnly", buttonStyle: "bordered", buttonBorderShape: "circle"});
        expect(look({over: "#FFFFFF"}).buttonStyle).toBe("glass");
        expect(look({over: "#FFFFFF"}, {version: "18.6"}).buttonStyle).toBe("bordered");
        expect(close({}, {core: [58, 2, 2]}).type).toBe("View");
    });
});

describe("Android", () => {
    /** `width`: largura do botão; `labelWidth`: a do rótulo numa linha só. As duas, já medidas. */
    interface Phone {
        version?: number;
        core?: Core;
        width?: number;
        labelWidth?: number;
    }
    const phone = ({version = 36, core = [58, 2, 0], width = 0, labelWidth = 0}: Phone = {}) => {
        const measured = [width, labelWidth];
        return freshModules(
            {
                react: {__esModule: true, default: {createElement}, useState: () => [measured.shift(), () => {}]},
                "react-native": reactNative("android", version, 1),
                "@expo/ui/jetpack-compose": {
                    ...Object.fromEntries(["Button", "FilledTonalIconButton", "Host", "Icon", "IconButton", "Text", "TextButton"].map((name) => [name, name])),
                    getMaterialColors: ({scheme}: {scheme: string}) => ({primaryContainer: `primaryContainer ${scheme}`, onSurface: `onSurface ${scheme}`}),
                    Shape: {RoundedCorner: ({cornerRadii}: any) => cornerRadii},
                },
                "@expo/ui/jetpack-compose/modifiers": modifiers("defaultMinSize", "fillMaxWidth"),
            },
            new Clock(),
            binary(core),
        )("prompt-button.android");
    };
    const button = (props: Record<string, unknown>, options?: Phone): Element => phone(options).PromptButton({...BASE, ...props}).props.children[0].props.children[0];
    const text = (element: Element) => element.props.children[0].props;
    /** A área do dedo, por cima do botão ou do X, e o `Pressable` dela. */
    const finger = (drawn: Element) => {
        const {type, props} = drawn.props.children[1];
        const area = (type as unknown as (props: any) => Element)(props);
        return {box: Object.assign({}, ...area.props.style.flat()), press: area.props.children[0] as Element};
    };

    test("é o botão do Material 3, com a cor do convite; o de texto não tem fundo", () => {
        const filled = button({kind: "filled", color: "#FFCC00", textColor: "#000000"});
        expect(filled.type).toBe("Button");
        expect(filled.props).toMatchObject({enabled: true, colors: {containerColor: "#FFCC00", contentColor: "#000000"}});
        const plain = button({kind: "text", color: "#FFCC00", textColor: "#0044CC", disabled: true});
        expect(plain.type).toBe("TextButton");
        expect(plain.props).toMatchObject({enabled: false, colors: {containerColor: undefined, contentColor: "#0044CC"}});
    });

    test("o dedo é do RN, com a onda no contorno do botão: com o Compose, a folha não arrastaria mais a partir dele", () => {
        const onPress = () => {};
        const over = (props: Record<string, unknown>) => finger(phone().PromptButton({...BASE, onPress, ...props}));
        expect(over({kind: "filled"}).press).toMatchObject({type: "Pressable", props: {onPress, disabled: false, accessible: false, focusable: false, importantForAccessibility: "no"}});
        expect(over({kind: "text", disabled: true}).press.props.disabled).toBe(true);
        // O leitor de tela toca no do Compose.
        expect(button({kind: "filled", onPress}).props.onClick).toBe(onPress);
        expect(over({kind: "filled"}).box).toMatchObject({overflow: "hidden", top: 0, borderTopStartRadius: 999});
        // O do aviso tem 40 de altura, e o Material reserva 48.
        expect(over({kind: "filled", compact: true}).box).toMatchObject({top: 4, bottom: 4});
        expect(over({kind: "system", place: "first"}).box).toMatchObject({borderTopStartRadius: 12, borderBottomEndRadius: 4});
        expect(finger(phone().PromptClose({...BASE, onPress, color: "#111111"}))).toMatchObject({box: {top: 4, left: 4, borderRadius: 20}, press: {props: {onPress}}});
        expect(phone().KEEPS_TOUCH).toBe(false);
    });

    test("em binário de antes do Expo 58.1 é o desenhado, e quem fala com o leitor de tela é a área do dedo", () => {
        const onPress = () => {};
        for (const core of [[57, 9, 9], [58, 1, 9], null] as Core[]) {
            const drawn = phone({core}).PromptButton({...BASE, onPress, kind: "filled", color: "#FFCC00", textColor: "#000000", disabled: true});
            expect(drawn.props.children[0].type).toBe("View");
            const [label, ...others] = drawn.props.children[0].props.children;
            expect(others).toEqual([]);
            expect(label).toMatchObject({type: "RNText", props: {children: ["Continuar"]}});
            expect(Object.assign({}, ...label.props.style)).toMatchObject({fontSize: 17, color: "#000000", opacity: 0.38});
            expect(finger(drawn).press.props).toMatchObject({accessible: true, focusable: true, accessibilityLabel: "Continuar", accessibilityState: {disabled: true}, importantForAccessibility: "yes", onPress});
            expect(phone({core}).PromptClose({...BASE, color: "#111111"}).props.children[0].type).toBe("View");
        }
        // Os dois tons do pedido do sistema, sem pedir ao @expo/ui.
        const system = phone({core: [58, 1, 0]}).PromptButton({...BASE, kind: "system"}).props.children[0];
        expect(Object.assign({}, ...system.props.style)).toMatchObject({backgroundColor: "@android:color/system_accent1_100", minHeight: 56});
    });

    test("no só texto, os do pedido do Android: cores do papel de parede do 12 em diante e cantos de dentro mais retos na pilha", () => {
        expect(button({kind: "system"}).props.colors).toEqual({containerColor: "primaryContainer light", contentColor: "onSurface light"});
        expect(button({kind: "system", dark: true}).props.colors.containerColor).toBe("primaryContainer light");
        expect(button({kind: "system"}, {version: 30}).props.colors).toEqual({containerColor: "#DAE2FF", contentColor: "#1A1B21"});
        expect(button({kind: "system", color: "#FFCC00", textColor: "#000000"}).props.colors).toEqual({containerColor: "#FFCC00", contentColor: "#000000"});
        expect(button({kind: "system", place: "first"}).props.shape).toEqual({topStart: 12, topEnd: 12, bottomStart: 4, bottomEnd: 4});
        expect(button({kind: "system", place: "last"}).props.shape).toEqual({topStart: 4, topEnd: 4, bottomStart: 12, bottomEnd: 12});
        for (const place of ["alone", "row", undefined]) expect(button({kind: "system", place}).props.shape).toEqual({topStart: 12, topEnd: 12, bottomStart: 12, bottomEnd: 12});
        expect(button({kind: "filled"}).props.shape).toBeUndefined();
    });

    test("o rótulo que não cabe numa linha diminui, até um limite, e daí quebra em duas; o do só texto só quebra, como no do sistema", () => {
        expect(text(button({kind: "filled"}))).toMatchObject({style: {fontSize: 17}});
        expect(text(button({kind: "filled"})).maxLines).toBeUndefined();
        expect(text(button({kind: "filled"}, {width: 300, labelWidth: 135})).style.fontSize).toBe(17);
        // Lado a lado no cartão: "Ativar notificações" tem 135 e sobram 125.
        expect(text(button({kind: "filled"}, {width: 149, labelWidth: 135})).style.fontSize).toBeCloseTo((17 * 125) / 135);
        expect(text(button({kind: "filled"}, {width: 149, labelWidth: 500})).style.fontSize).toBeCloseTo(17 * 0.6);
        expect(text(button({kind: "system"}, {width: 149})).style.fontSize).toBe(14);
    });

    test("quem mede o rótulo é um texto invisível, com a mesma letra dele, fora do leitor de tela; o só texto não precisa", () => {
        const ruler = (props: Record<string, unknown>) => phone().PromptButton({...BASE, ...props}).props.children[2];
        for (const props of [{kind: "filled"}, {kind: "text"}, {kind: "filled", compact: true}]) {
            const {importantForAccessibility, children} = ruler(props).props;
            expect(importantForAccessibility).toBe("no-hide-descendants");
            const {fontSize, fontWeight} = text(button(props)).style;
            expect(children[0].props.style).toEqual({fontSize, fontWeight});
        }
        expect(ruler({kind: "system"})).toBe(false);
    });

    test("o X é o botão de ícone do Material; por cima de uma imagem, o de fundo cheio", () => {
        const close = (props: Record<string, unknown>) => phone().PromptClose({label: "Fechar", onPress: () => {}, color: "#111111", dark: false, ...props}).props.children[0].props.children[0] as Element;
        expect(close({}).type).toBe("IconButton");
        expect(close({}).props.children[0].props).toMatchObject({tint: "#111111", contentDescription: "Fechar"});
        expect(close({over: "#FFFFFF"})).toMatchObject({type: "FilledTonalIconButton", props: {colors: {containerColor: "#FFFFFF", contentColor: "#111111"}}});
    });
});
