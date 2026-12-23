import React, {useState} from "react";
import {Platform, Pressable, StyleSheet, Text as RNText, useWindowDimensions, View, type LayoutChangeEvent} from "react-native";
import {requireOptionalNativeModule} from "expo";
import {Button, Host, Text} from "@expo/ui/swift-ui";
import {
    buttonBorderShape,
    buttonStyle,
    contentShape,
    controlSize,
    font,
    foregroundStyle,
    frame,
    labelStyle,
    lineLimit,
    minimumScaleFactor,
    multilineTextAlignment,
    opacity,
    padding,
    shapes,
    tint,
} from "@expo/ui/swift-ui/modifiers";
import {hasExpoCore} from "./expo-core";
import type {PromptButtonProps, PromptCloseProps} from "./prompt-button";

/**
 * Botões do convite no iPhone: os do sistema, pelo SwiftUI (@expo/ui). No iOS 26 em diante o principal é o de vidro; antes, o
 * cheio da época. Quem encolhe, clareia e responde ao dedo é o próprio iOS.
 *
 * O convite fica numa camada posta direto na janela (`FullWindowOverlay`), fora de um view controller: ali o SwiftUI só desenha
 * a partir do expo-modules-core 58.2.0; antes, o botão some. E é o 58.2.3 que esconde do RN o toque num controle do SwiftUI e
 * solta o botão quando a rolagem em volta anda. Em binário mais antigo que ele, o botão é desenhado em RN, com as mesmas medidas.
 */
const NATIVE = requireOptionalNativeModule("ExpoUI") != null && hasExpoCore(58, 2, 3);
const VERSION = parseInt(String(Platform.Version), 10);
const GLASS = VERSION >= 26;

/** Botões do alerta de verdade, medidos: 13% de preto no claro (9% no iOS 26) e de branco no escuro, e o rótulo do travado. */
const ALERT = {
    light: {fill: VERSION >= 27 ? "rgba(0,0,0,0.133)" : "rgba(0,0,0,0.09)", label: "#000000", locked: 0.38},
    dark: {fill: "rgba(255,255,255,0.126)", label: "#FFFFFF", locked: 0.26},
};
/** A cor que dá aquele fundo no `bordered`, que pinta com 18% dela no claro e 25% no escuro. */
const ALERT_TINT = {light: VERSION >= 27 ? "rgba(0,0,0,0.74)" : "rgba(0,0,0,0.5)", dark: "rgba(255,255,255,0.5)"};
const GRAY = "#8E8E93";
const LOCKED = 0.4;
/** Até quanto a letra diminui para o rótulo caber numa linha. Se nem assim couber, ele quebra em duas. */
const SMALLEST = 0.6;

/** O `SystemMenuTouchGate` do Expo esconde do RN o toque num controle do SwiftUI. */
export const KEEPS_TOUCH = NATIVE;

export function PromptButton({label, onPress, kind, color, textColor, dark, disabled = false, compact = false, place, style}: PromptButtonProps) {
    const {fontScale} = useWindowDimensions();
    const [width, setWidth] = useState(0);
    const theme = dark ? "dark" : "light";
    const alert = kind === "system" ? ALERT[theme] : undefined;
    const press = disabled ? undefined : onPress;
    const measure = ({nativeEvent}: LayoutChangeEvent) => setWidth(nativeEvent.layout.width);
    const labelColor = textColor ?? ALERT[theme].label;
    const letters = alert ? {size: 17, weight: "medium" as const} : compact ? {size: 14, weight: "semibold" as const} : undefined;
    const height = alert ? 48 : compact ? 40 : kind === "text" ? 44 : 50;
    // Uma letra tem, na média, metade do tamanho de largura.
    const lines = width > 0 && (label.length * (letters?.size ?? 17) * fontScale * SMALLEST) / 2 > width - 40 ? 2 : 1;

    if (!NATIVE) {
        return (
            <Pressable
                onPress={press}
                onLayout={measure}
                disabled={disabled}
                accessibilityRole="button"
                style={({pressed}) => [
                    styles.drawn,
                    {minHeight: height, backgroundColor: kind === "text" ? undefined : (color ?? alert?.fill)},
                    pressed && styles.pressed,
                    style,
                ]}>
                <RNText
                    numberOfLines={alert ? undefined : lines}
                    adjustsFontSizeToFit={!alert}
                    minimumFontScale={SMALLEST}
                    style={[styles.drawnText, letters && {fontSize: letters.size, fontWeight: alert ? "500" : "600"}, {color: labelColor}, disabled && {opacity: alert?.locked ?? LOCKED}]}>
                    {label}
                </RNText>
            </Pressable>
        );
    }

    // O `large` tem 50 de altura; o do alerta (48) e o do aviso (40) são o `regular`, com o rótulo mais alto que os 20 da letra.
    const look = {
        filled: () => [buttonStyle(GLASS ? "glassProminent" : "borderedProminent"), controlSize(compact ? "regular" : "large"), tint(color ?? GRAY)],
        text: () => [buttonStyle("plain")],
        system: () => [buttonStyle(color ? "borderedProminent" : "bordered"), controlSize("regular"), tint(color ?? ALERT_TINT[theme])],
    }[kind]();
    const text = [
        // sem fonte escolhida, a do próprio botão, que já acompanha o tamanho de letra do iPhone
        ...(letters ? [font({size: letters.size * fontScale, weight: letters.weight})] : []),
        foregroundStyle(labelColor),
        multilineTextAlignment("center" as const),
        ...(!alert ? [lineLimit(lines), minimumScaleFactor(SMALLEST)] : place === "row" ? [lineLimit(1), minimumScaleFactor(0.85)] : []),
        ...(disabled ? [opacity(alert?.locked ?? LOCKED)] : []),
    ];
    return (
        // Nessa camada o leitor de tela não enxerga o SwiftUI (visto no iOS 27.2): quem responde pelo botão é esta View.
        <View
            accessible
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{disabled}}
            onAccessibilityTap={press}
            pointerEvents={disabled ? "none" : "auto"}
            onLayout={measure}
            style={style}>
            <Host
                matchContents={{vertical: true}}
                // O RN já põe o botão fora das barras do sistema. Sem isto, o SwiftUI soma a área segura de baixo enquanto a folha sobe.
                ignoreSafeArea="all"
                colorScheme={theme}
                // a altura nativa só chega depois do 1º layout do SwiftUI; sem isto o cartão pula
                style={{minHeight: height}}>
                <Button onPress={onPress} modifiers={look}>
                    <Text
                        modifiers={
                            kind === "text"
                                ? // área de toque = o retângulo todo (no `plain`, só o conteúdo recebe toque)
                                  [...text, padding({horizontal: 12}), frame({maxWidth: Infinity, minHeight: height}), contentShape(shapes.rectangle())]
                                : [...text, frame({maxWidth: Infinity, minHeight: alert ? 34 : compact ? 26 : undefined})]
                        }>
                        {label}
                    </Text>
                </Button>
            </Host>
        </View>
    );
}

export const CLOSE_SIZE = 44;

export function PromptClose({label, onPress, over, dark, style}: PromptCloseProps) {
    return (
        // O botão tem uns 30 pontos; em volta dele quem recebe o toque é esta área.
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[styles.close, style]}>
            {NATIVE ? (
                <Host matchContents ignoreSafeArea="all" colorScheme={dark ? "dark" : "light"}>
                    <Button
                        label={label}
                        systemImage="xmark"
                        onPress={onPress}
                        modifiers={[labelStyle("iconOnly"), buttonStyle(over && GLASS ? "glass" : "bordered"), buttonBorderShape("circle"), controlSize("regular"), tint(GRAY)]}
                    />
                </Host>
            ) : (
                <View style={[styles.drawnClose, over ? {backgroundColor: over} : undefined]}>
                    <RNText style={styles.drawnCloseText} allowFontScaling={false}>
                        {"\u00D7"}
                    </RNText>
                </View>
            )}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    drawn: {
        borderRadius: 999,
        paddingHorizontal: 12,
        paddingVertical: 8,
        alignItems: "center",
        justifyContent: "center",
    },
    drawnText: {
        fontSize: 17,
        textAlign: "center",
    },
    pressed: {
        opacity: 0.5,
    },
    close: {
        position: "absolute",
        width: CLOSE_SIZE,
        height: CLOSE_SIZE,
        alignItems: "center",
        justifyContent: "center",
    },
    drawnClose: {
        width: 30,
        height: 30,
        borderRadius: 15,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "rgba(120,120,128,0.16)",
    },
    drawnCloseText: {
        fontSize: 24,
        lineHeight: 28,
        fontWeight: "300",
        color: GRAY,
    },
});
