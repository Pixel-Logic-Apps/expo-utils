import React, {useState} from "react";
import {Platform, PlatformColor, Pressable, StyleSheet, Text as RNText, View, type StyleProp, type ViewStyle} from "react-native";
import {Button, FilledTonalIconButton, getMaterialColors, Host, Icon, IconButton, Shape, Text, TextButton} from "@expo/ui/jetpack-compose";
import {defaultMinSize, fillMaxWidth} from "@expo/ui/jetpack-compose/modifiers";
import {hasExpoCore} from "./expo-core";
import type {PromptButtonProps, PromptCloseProps} from "./prompt-button";

/**
 * Botões do convite no Android: os do Material 3, pelo Jetpack Compose (@expo/ui). As cores são as do convite; a altura e a letra,
 * as de sempre.
 *
 * Binário de antes do Expo 58.1 (o OTA leva este JS para ele também): num `Host` com `matchContents` o app podia cair, e o
 * Compose perdia o toque dentro de quem arrasta. Nele o botão é desenhado em RN, com as mesmas medidas.
 */
const NATIVE = hasExpoCore(58, 2);

/** Quem recebe o toque é o RN (`Finger`). */
export const KEEPS_TOUCH = false;

/** O "close" do Material que o AppCompat já traz em todo app: vale no pacote da loja e no OTA, sem arquivo novo. */
const CLOSE = {uri: "abc_ic_clear_material"};

/** Botões do pedido de permissão do Android 16, iguais no claro e no escuro. Do 12 em diante as cores saem do papel de parede. */
const permissionColors = () => {
    if (Number(Platform.Version) < 31) return {color: "#DAE2FF", label: "#1A1B21"};
    // Os mesmos dois tons, pelo nome deles no Android.
    if (!NATIVE) return {color: PlatformColor("@android:color/system_accent1_100"), label: PlatformColor("@android:color/system_neutral1_900")};
    const {primaryContainer, onSurface} = getMaterialColors({scheme: "light"});
    return {color: primaryContainer, label: onSurface};
};

/** O Material reserva pelo menos isto de altura para o dedo, mesmo com o botão mais baixo. */
const TOUCH = 48;
const PILL = 999;
const OUTER = 12;
const INNER = 4;
const ALONE = {topStart: OUTER, topEnd: OUTER, bottomStart: OUTER, bottomEnd: OUTER};
const CORNERS = {
    alone: ALONE,
    row: ALONE,
    first: {topStart: OUTER, topEnd: OUTER, bottomStart: INNER, bottomEnd: INNER},
    last: {topStart: INNER, topEnd: INNER, bottomStart: OUTER, bottomEnd: OUTER},
};

/** Até quanto a letra diminui para o rótulo caber numa linha. Se nem assim couber, ele quebra em duas. */
const SMALLEST = 0.6;
const LOCKED = 0.38;

interface FingerProps {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    /** o contorno do botão: corta a onda */
    style: StyleProp<ViewStyle>;
}

/**
 * Por cima do botão, o dedo é do RN, com a onda do sistema: o Compose ficaria com o gesto inteiro, e a folha não arrastaria mais
 * a partir de um botão. O leitor de tela fala com o do Compose; sem ele, com este.
 */
function Finger({label, onPress, disabled = false, style}: FingerProps) {
    return (
        <View style={[styles.finger, style]}>
            <Pressable
                onPress={onPress}
                disabled={disabled}
                accessible={!NATIVE}
                // Com foco, a View fica clicável, e o dedo do leitor de tela pararia nela, e não no botão do Compose.
                focusable={!NATIVE}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{disabled}}
                importantForAccessibility={NATIVE ? "no" : "yes"}
                android_ripple={{color: "rgba(128,128,128,0.3)"}}
                style={StyleSheet.absoluteFill}
            />
        </View>
    );
}

export function PromptButton({label, onPress, kind, color, textColor, dark, disabled = false, compact = false, place = "alone", style}: PromptButtonProps) {
    const [width, setWidth] = useState(0);
    const [labelWidth, setLabelWidth] = useState(0);
    const system = kind === "system";
    const permission = system ? permissionColors() : undefined;
    const size = system || compact ? 14 : 17;
    const fontWeight = system ? "400" : compact ? "600" : "500";
    const side = system ? 16 : 12;
    const height = system ? 56 : compact ? 40 : kind === "text" ? 44 : 50;
    // O Compose não encolhe a letra sozinho, como o iPhone faz: a conta sai do rótulo medido numa linha só (`ruler`).
    const shrink = width > 0 && labelWidth > 0 ? Math.max(SMALLEST, Math.min(1, (width - 2 * side) / labelWidth)) : 1;
    const Native = kind === "text" ? TextButton : Button;
    const spare = Math.max(0, TOUCH - height) / 2;
    const {topStart, topEnd, bottomStart, bottomEnd} = system ? CORNERS[place] : {topStart: PILL, topEnd: PILL, bottomStart: PILL, bottomEnd: PILL};
    const outline = {borderTopStartRadius: topStart, borderTopEndRadius: topEnd, borderBottomStartRadius: bottomStart, borderBottomEndRadius: bottomEnd};
    const background = kind === "text" ? undefined : (color ?? permission?.color);
    const ink = textColor ?? permission?.label;
    const letters = {
        fontSize: size * shrink,
        lineHeight: (system || compact ? 20 : 24) * shrink,
        letterSpacing: system ? 0.25 : 0,
        fontWeight,
        textAlign: "center",
    } as const;
    return (
        <View style={[{marginVertical: -spare}, style]} onLayout={({nativeEvent}) => setWidth(nativeEvent.layout.width)}>
            {NATIVE ? (
                <Host matchContents={{vertical: true}} colorScheme={dark ? "dark" : "light"} style={{minHeight: height + 2 * spare}}>
                    <Native
                        onClick={onPress}
                        enabled={!disabled}
                        colors={{containerColor: background, contentColor: ink}}
                        contentPadding={{start: side, end: side, top: 8, bottom: 8}}
                        shape={system ? Shape.RoundedCorner({cornerRadii: CORNERS[place]}) : undefined}
                        modifiers={[fillMaxWidth(), defaultMinSize({minHeight: height})]}>
                        <Text style={{typography: "labelLarge", ...letters}}>{label}</Text>
                    </Native>
                </Host>
            ) : (
                <View style={[styles.drawn, outline, {minHeight: height, marginVertical: spare, paddingHorizontal: side, backgroundColor: background}]}>
                    <RNText style={[letters, {color: ink}, disabled && {opacity: LOCKED}]}>{label}</RNText>
                </View>
            )}
            <Finger label={label} onPress={onPress} disabled={disabled} style={[outline, {top: spare, bottom: spare}]} />
            {/* o do só texto não encolhe: quebra, como no do sistema */}
            {!system && (
                <View style={styles.ruler} pointerEvents="none" importantForAccessibility="no-hide-descendants">
                    <RNText onLayout={({nativeEvent}) => setLabelWidth(nativeEvent.layout.width)} style={{fontSize: size, fontWeight}}>
                        {label}
                    </RNText>
                </View>
            )}
        </View>
    );
}

export const CLOSE_SIZE = 48;

export function PromptClose({label, onPress, color, over, dark, style}: PromptCloseProps) {
    const Native = over ? FilledTonalIconButton : IconButton;
    return (
        <View style={[styles.close, style]}>
            {NATIVE ? (
                <Host matchContents colorScheme={dark ? "dark" : "light"}>
                    <Native onClick={onPress} colors={{containerColor: over, contentColor: color}}>
                        <Icon source={CLOSE} tint={color} size={24} contentDescription={label} />
                    </Native>
                </Host>
            ) : (
                <View style={[styles.drawnClose, over ? {backgroundColor: over} : undefined]}>
                    <RNText style={[styles.drawnCloseText, {color}]} allowFontScaling={false}>
                        {"\u00D7"}
                    </RNText>
                </View>
            )}
            <Finger label={label} onPress={onPress} style={styles.closeOutline} />
        </View>
    );
}

const styles = StyleSheet.create({
    finger: {
        position: "absolute",
        left: 0,
        right: 0,
        overflow: "hidden",
    },
    drawn: {
        paddingVertical: 8,
        alignItems: "center",
        justifyContent: "center",
    },
    /** Invisível, e larga o bastante para o rótulo nunca quebrar. */
    ruler: {
        position: "absolute",
        width: 4000,
        alignItems: "flex-start",
        opacity: 0,
    },
    close: {
        position: "absolute",
        width: CLOSE_SIZE,
        height: CLOSE_SIZE,
        alignItems: "center",
        justifyContent: "center",
    },
    /** O do Material tem 40, dentro dos 48 reservados para o dedo. */
    closeOutline: {
        top: 4,
        bottom: 4,
        left: 4,
        right: 4,
        borderRadius: 20,
    },
    drawnClose: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: "center",
        justifyContent: "center",
    },
    drawnCloseText: {
        fontSize: 28,
        lineHeight: 32,
        fontWeight: "300",
    },
});
