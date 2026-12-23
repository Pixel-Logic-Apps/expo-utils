// Fundos com efeito, para o que a lib desenha por cima do app: o vidro do iOS (Liquid Glass), o blur e o app desfocado atrás.
//
//  - iPhone: as views nativas do `expo-glass-effect` (que vem com o expo-router) e do `expo-blur`, chamadas pelo nome e não por
//    import: o app que não tem um dos pacotes continua montando, e o binário antigo que recebe JS novo por OTA fica na cor cheia.
//  - Android: não há como desfocar só o pedaço atrás de um cartão que está em outra janela (`Modal`). Quem desfoca é a tela do
//    app inteira, com o `filter` do React Native no `BlurBehind`, que o `ExpoUtilsLayout` já põe em volta das telas; o cartão
//    fica translúcido por cima. Só do Android 12 em diante, que é quando o sistema passou a ter esse desfoque.
import React, {useEffect, useRef, useState, useSyncExternalStore} from "react";
import {Platform, StyleSheet, useColorScheme, View, type ColorValue, type ViewProps, type ViewStyle} from "react-native";
import {requireNativeView, requireOptionalNativeModule} from "expo";

export type BackgroundEffect = "none" | "blur" | "glass";

type GlassProps = ViewProps & {
    glassEffectStyle: {style: "regular" | "none"; animate: boolean; animationDuration: number};
    tintColor?: ColorValue;
    colorScheme: "light" | "dark";
};
type BlurProps = ViewProps & {tint: string; intensity: number};

const ios = Platform.OS === "ios";
const glassModule = ios
    ? requireOptionalNativeModule<{isLiquidGlassAvailable?: boolean; isGlassEffectAPIAvailable?: boolean}>("ExpoGlassEffect")
    : null;
/** O desenho novo do iPhone: iOS 26 em diante, com o módulo no binário e sem o app pedir o desenho antigo. */
export const LIQUID_GLASS = !!glassModule?.isLiquidGlassAvailable && glassModule.isGlassEffectAPIAvailable !== false;
const HAS_BLUR = ios && requireOptionalNativeModule("ExpoBlur") != null;
const NativeGlass = LIQUID_GLASS ? requireNativeView<GlassProps>("ExpoGlassEffect", "GlassView") : null;
const NativeBlur = HAS_BLUR ? requireNativeView<BlurProps>("ExpoBlur", "ExpoBlurView") : null;

/** O `filter: blur` do React Native usa o RenderEffect, do Android 12. */
const ANDROID_BLURS = Platform.OS === "android" && Number(Platform.Version) >= 31;

/** Entrada e saída dos efeitos. */
export const EFFECT_MS = 220;

// ─── O app atrás, no Android ────────────────────────────────────────────────────

let hosts = 0;
let radius = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
const setRadius = (value: number) => {
    if (value === radius) return;
    radius = value;
    notify();
};

/**
 * Em volta das telas do app: no Android, é o que fica desfocado atrás do convite. O `ExpoUtilsLayout` já usa; layout próprio
 * põe em volta do `<Stack>`. No iPhone não faz nada: lá quem desfoca é a camada de cima.
 */
export function BlurBehind({children}: {children: React.ReactNode}) {
    return ANDROID_BLURS ? <BlurredApp>{children}</BlurredApp> : children;
}

function BlurredApp({children}: {children: React.ReactNode}) {
    const blur = useSyncExternalStore(subscribe, () => radius);
    const dark = useColorScheme() === "dark";
    useEffect(() => {
        hosts++;
        notify();
        return () => {
            hosts--;
            notify();
        };
    }, []);
    // O desfoque deixa as beiras da tela meio transparentes: a cor de trás evita uma moldura clara no tema escuro.
    // collapsable={false}: sem isso as views só passariam a existir com o desfoque, e o app inteiro trocaria de pai no meio do uso.
    return (
        <View collapsable={false} style={[styles.share, blur > 0 && {backgroundColor: dark ? "#000000" : "#FFFFFF"}]}>
            <View collapsable={false} style={[styles.share, blur > 0 && {filter: [{blur}]}]}>
                {children}
            </View>
        </View>
    );
}

/** De 0 a 1, quadro a quadro: nem o `filter` nem a força do blur passam pelo driver nativo do Animated. */
function useFade(shown: boolean): number {
    const [value, setValue] = useState(0);
    const current = useRef(0);
    useEffect(() => {
        const from = current.current;
        const to = shown ? 1 : 0;
        if (from === to) return;
        const start = Date.now();
        let frame = requestAnimationFrame(function step() {
            const part = Math.min(1, (Date.now() - start) / EFFECT_MS);
            current.current = from + (to - from) * part;
            setValue(current.current);
            if (part < 1) frame = requestAnimationFrame(step);
        });
        return () => cancelAnimationFrame(frame);
    }, [shown]);
    return value;
}

/** Desvio do desfoque no Android para a força 100, em pontos. */
const ANDROID_RADIUS = 24;

/** O app desfocado atrás do convite, de 0 a 100. Uma camada no iPhone; no Android, o pedido ao `BlurBehind`. */
export function BackdropBlur({amount, dark, shown}: {amount: number; dark: boolean; shown: boolean}) {
    const fade = useFade(shown && amount > 0);
    const strength = amount * fade;
    useEffect(() => {
        if (ANDROID_BLURS) setRadius((strength / 100) * ANDROID_RADIUS);
    }, [strength]);
    useEffect(() => () => setRadius(0), []);
    if (!NativeBlur || strength === 0) return null;
    return <NativeBlur pointerEvents="none" tint={dark ? "dark" : "light"} intensity={strength} style={styles.fill} />;
}

// ─── O fundo do convite ─────────────────────────────────────────────────────────

/** O que este celular consegue mostrar do efeito pedido. */
export function useEffectHere(effect: BackgroundEffect): BackgroundEffect {
    const android = useSyncExternalStore(subscribe, () => ANDROID_BLURS && hosts > 0);
    if (effect === "none") return "none";
    if (!ios) return android ? "blur" : "none";
    if (effect === "glass" && NativeGlass) return "glass";
    return NativeBlur ? "blur" : "none";
}

interface SurfaceProps {
    /** Já o que o celular consegue (`useEffectHere`). */
    effect: Exclude<BackgroundEffect, "none">;
    /** A do fundo sem efeito: no Android é ela que fica translúcida. */
    color: ColorValue;
    /** Cor escolhida para tingir o efeito. Sem ela, a do sistema. */
    tint?: ColorValue;
    dark: boolean;
    shown: boolean;
    /** Os cantos. */
    shape?: ViewStyle;
}

/** Quanto a cor cobre o desfoque no Android. */
const ANDROID_COVER = 0.78;

/** O fundo, atrás do conteúdo: põe como primeiro filho de uma view sem cor, sem corte e sem opacidade (ela apaga o vidro). */
export function Surface({effect, color, tint, dark, shown, shape}: SurfaceProps) {
    const fade = useFade(shown);
    if (effect === "glass" && NativeGlass) {
        return (
            <NativeGlass
                pointerEvents="none"
                // Montado já com vidro, ele apareceria de uma vez: entra sem e, com a view na tela, o UIKit anima a troca.
                glassEffectStyle={{style: shown && fade > 0.15 ? "regular" : "none", animate: true, animationDuration: EFFECT_MS / 1000}}
                tintColor={tint}
                colorScheme={dark ? "dark" : "light"}
                style={[styles.fill, shape]}
            />
        );
    }
    if (NativeBlur) {
        return (
            <View pointerEvents="none" style={[styles.fill, styles.clip, shape]}>
                <NativeBlur tint={dark ? "systemMaterialDark" : "systemMaterialLight"} intensity={100 * fade} style={styles.fill} />
                {tint ? <View style={[styles.fill, {backgroundColor: tint, opacity: 0.6 * fade}]} /> : null}
            </View>
        );
    }
    return <View pointerEvents="none" style={[styles.fill, shape, {backgroundColor: tint ?? color, opacity: ANDROID_COVER * fade}]} />;
}

const styles = StyleSheet.create({
    share: {
        flex: 1,
    },
    fill: {
        ...StyleSheet.absoluteFill,
    },
    clip: {
        overflow: "hidden",
    },
});
