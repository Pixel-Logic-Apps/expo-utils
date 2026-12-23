import type {ReactElement} from "react";
import type {StyleProp, ViewStyle} from "react-native";

// Tipos dos botões do convite: em runtime o Metro carrega prompt-button.ios.tsx (SwiftUI) ou prompt-button.android.tsx (Material 3).

export interface PromptButtonProps {
    label: string;
    onPress: () => void;
    /** `filled`: o principal, com fundo; `text`: só o rótulo; `system`: o do diálogo de permissão do celular */
    kind: "filled" | "text" | "system";
    /** cor do fundo; no `system`, sem ela fica a do sistema */
    color?: string;
    /** cor do rótulo; no `system`, sem ela fica a do sistema */
    textColor?: string;
    dark: boolean;
    disabled?: boolean;
    /** mais baixo e com letra menor: os do aviso */
    compact?: boolean;
    /** `system`: sozinho, lado a lado com o outro, ou em cima e embaixo na pilha de dois */
    place?: "alone" | "row" | "first" | "last";
    /** layout no pai (flex) */
    style?: StyleProp<ViewStyle>;
}

export interface PromptCloseProps {
    label: string;
    onPress: () => void;
    /** cor do X no Android; no iPhone é o cinza do sistema */
    color: string;
    /** sobre uma imagem: com fundo, para o X aparecer em qualquer foto */
    over?: string;
    dark: boolean;
    style?: StyleProp<ViewStyle>;
}

export declare function PromptButton(props: PromptButtonProps): ReactElement;

/** O X do canto, numa área de toque de `CLOSE_SIZE`. */
export declare function PromptClose(props: PromptCloseProps): ReactElement;

export declare const CLOSE_SIZE: number;

/** O toque que começa no botão fica com o sistema, e o RN não o vê: arrastar a partir dele precisa de uma rolagem nativa em volta. */
export declare const KEEPS_TOUCH: boolean;
