import React, {useId} from "react";
import {Text, type TextProps} from "react-native";
import * as Application from "expo-application";
import {debugTapAt} from "./debug-log";
import {DebugWindow} from "./debug-screen";

/**
 * A versão do app, para o pé dos ajustes ou da tela "Mais": 5 toques seguidos nela abrem a tela de debug, também dentro de uma
 * tela que abriu como janela. Sem texto dentro, sai "v1.2.0 (34)". Com texto em Compose ou SwiftUI, use o `debugTap`.
 *
 * @example <VersionLabel style={styles.versao} />
 */
export function VersionLabel({children, ...props}: Omit<TextProps, "onPress">) {
    const id = useId();
    return (
        <>
            <Text suppressHighlighting {...props} onPress={() => debugTapAt(id)}>
                {children ?? `v${Application.nativeApplicationVersion} (${Application.nativeBuildVersion})`}
            </Text>
            <DebugWindow id={id} />
        </>
    );
}

export default VersionLabel;
