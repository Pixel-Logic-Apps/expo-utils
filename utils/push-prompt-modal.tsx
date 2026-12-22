/// <reference path="./images.d.ts" />
// Desenho do convite para ligar as notificações: aviso no alto (`notification`), folha de baixo (`bottomsheet`), tela inteira
// (`fullscreen`), cartão no meio (`dialog`) e só texto, com a cara do diálogo do sistema (`dialog-text`). Quando ele abre e o
// que o botão faz ficam no utils/push-prompt.ts; textos e cores, no utils/push-prompt-view.ts.
//
//  - Android: dentro de um `Modal`, que recebe o Voltar e fica por cima das telas nativas. iPhone: camada na janela do app
//    (`FullWindowOverlay`), por cima também das telas `modal`, e sem `Modal`: o iOS só apresenta um por vez, e o promo que
//    abrisse junto ficaria sem aparecer. O aviso no alto não usa `Modal` em nenhum dos dois: o resto da tela continua usável.
//    Essa camada fica por cima também do anúncio de tela cheia: com um aberto, ela some até ele fechar.
//  - `dialog-text` no iPhone é o alerta do próprio sistema, igual em qualquer versão. Com uma opção que ele não tem (tempo do
//    "Agora não", cores, X…), a lib desenha um com as medidas dele.
//  - Primeiro sai da tela, depois o botão age (`pushPromptGone`): o diálogo do sistema não abre por cima do convite.
import React, {useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from "react";
import {
    AccessibilityInfo,
    Animated,
    I18nManager,
    Image,
    Keyboard,
    Modal,
    PanResponder,
    Platform,
    PlatformColor,
    Pressable,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    useColorScheme,
    useWindowDimensions,
    View,
    type ColorValue,
    type ImageSourcePropType,
    type StyleProp,
    type ViewStyle,
} from "react-native";
import {SafeAreaInsetsContext} from "react-native-safe-area-context";
import {FullWindowOverlay} from "react-native-screens";
import Constants from "expo-constants";
import * as Application from "expo-application";
import {getLocales} from "expo-localization";
import BELL from "../assets/push-bell.png";
import {GlassButton} from "./glass-button";
import {showSystemAlert} from "./native-alert";
import {
    addPushPromptHost,
    isPushPromptCovered,
    leavePushPrompt,
    pushPromptFailed,
    pushPromptFor,
    pushPromptGone,
    pushPromptSeenMs,
    pushPromptShown,
    subscribePushPrompt,
    type PushPromptExit,
    type PushPromptRequest,
} from "./push-prompt";
import {buildPushPromptView, type PushPromptView} from "./push-prompt-view";
import {getBootAppStrings} from "./Utils";

const EXIT_MS = 200;
/** O alerta do iPhone ainda está saindo quando o toque chega. */
const ALERT_EXIT_MS = 400;
/** De onde o aviso desliza: mais que a altura dele, também com a letra do celular no máximo. */
const NOTICE_TRAVEL = 400;
const SHEET_MAX_WIDTH = 640;
const NO_INSETS = {top: 0, bottom: 0, left: 0, right: 0};

/** Sai do convite. `false`: esta saída não vale agora (travada, desligada no Remote Config ou já saindo). */
type Leave = (exit: PushPromptExit, source?: "button" | "body") => boolean;

interface PromptProps {
    request: PushPromptRequest;
    view: PushPromptView;
    /** 0 fora da tela, 1 no lugar. */
    progress: Animated.Value;
    leave: Leave;
    /** Segundos que faltam para o "Agora não" poder ser tocado. 0: já pode. */
    lockedFor: number;
    /** O tempo do "Agora não" acabou: ele sumiu. */
    notNowGone: boolean;
}

/** O texto corre ao contrário do app (árabe num app da esquerda para a direita): o que tem lado troca de lado. */
const isFlipped = (view: PushPromptView): boolean => view.rtl !== I18nManager.isRTL;

/** Sem SafeAreaProvider na árvore, `useSafeAreaInsets` lança; o contexto cru só volta null. */
const useInsets = () => {
    const insets = useContext(SafeAreaInsetsContext) ?? NO_INSETS;
    return {...insets, top: insets.top || (Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) : 0)};
};

/** O meio da tela como o sistema conta: no Android, sem as barras; no iPhone, a tela toda. */
const centered = ({top, bottom}: {top: number; bottom: number}) => Platform.OS === "android" && {paddingTop: top, paddingBottom: bottom};

const deviceLanguage = (): string => {
    try {
        const locale = getLocales()[0];
        return locale?.languageTag || locale?.languageCode || "en";
    } catch {
        return "en";
    }
};

const appIcon = (): string | undefined => Constants.expoConfig?.extra?.expoUtilsAppIcon;

// ─── Peças ──────────────────────────────────────────────────────────────────────

interface OverlayProps {
    /** O app atrás não recebe toque, e o leitor de tela só enxerga o que está na camada. */
    modal: boolean;
    onEscape?: () => void;
    children: React.ReactNode;
}

/** iPhone: por cima do app inteiro, menos de um anúncio (`isPushPromptCovered`). Escondida, e não desmontada: volta como estava. */
function Overlay({modal, onEscape, children}: OverlayProps) {
    const covered = useSyncExternalStore(subscribePushPrompt, isPushPromptCovered);
    if (Platform.OS !== "ios") return children;
    const blocks = modal && !covered;
    return (
        <FullWindowOverlay unstable_accessibilityContainerViewIsModal={blocks}>
            <View
                style={[styles.layer, covered && styles.invisible]}
                pointerEvents={covered ? "none" : modal ? "auto" : "box-none"}
                accessibilityViewIsModal={blocks}
                accessibilityElementsHidden={covered}
                onAccessibilityEscape={onEscape}>
                {children}
            </View>
        </FullWindowOverlay>
    );
}

/** A camada do convite: `Modal` no Android (Voltar), por cima do app no iPhone. */
function Layer({onBack, children}: {onBack: () => void; children: React.ReactNode}) {
    if (Platform.OS === "android") {
        return (
            <Modal visible transparent animationType="none" onRequestClose={onBack}>
                {children}
            </Modal>
        );
    }
    return (
        <Overlay modal onEscape={onBack}>
            {children}
        </Overlay>
    );
}

/** O app escurecido atrás. O toque é numa peça à parte: no iOS, uma view transparente não recebe toque. */
function Backdrop({request, progress, leave}: PromptProps) {
    const opacity = progress.interpolate({inputRange: [0, 1], outputRange: [0, request.settings.overlayOpacity], extrapolate: "clamp"});
    return (
        <>
            <Animated.View pointerEvents="none" style={[styles.fill, styles.backdrop, {opacity}]} />
            {/* fora da árvore de acessibilidade: quem usa leitor de tela fecha pelo "Agora não" ou pelo Voltar */}
            <Pressable style={styles.fill} onPress={() => leave("backdrop")} accessible={false} importantForAccessibility="no" />
        </>
    );
}

interface PictureProps {
    source: ImageSourcePropType;
    onError: () => void;
    resizeMode: "cover" | "contain";
}

/** A imagem do Remote Config; se ela não carregar, a do app; sem nenhuma, `null` (fica o ícone). */
const usePicture = ({settings, image}: PushPromptRequest): PictureProps | null => {
    const [failed, setFailed] = useState(0);
    const sources = [settings.imageUrl ? {uri: settings.imageUrl} : undefined, image].filter((source) => source !== undefined);
    const source = sources[failed];
    return source ? {source, onError: () => setFailed((count) => count + 1), resizeMode: settings.imageFit} : null;
};

function Picture({height, style, ...image}: PictureProps & {height: number; style?: StyleProp<ViewStyle>}) {
    return (
        <View style={[{height}, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {/* largura e altura explícitas: a imagem do app (require) traz o tamanho do arquivo como estilo */}
            <Image {...image} style={styles.picture} />
        </View>
    );
}

/** O sino no círculo ou o ícone do app. */
function Icon({view, size}: {view: PushPromptView; size: number}) {
    const uri = view.icon === "app" ? appIcon() : undefined;
    if (view.icon === "none") return null;
    if (uri) return <Image source={{uri}} style={{width: size, height: size, borderRadius: size * 0.22}} accessible={false} />;
    return (
        <View style={[styles.bell, {width: size, height: size, borderRadius: size / 2, backgroundColor: view.colors.icon_background}]}>
            <Image source={BELL} style={{width: size / 2, height: size / 2, tintColor: view.colors.icon}} accessible={false} />
        </View>
    );
}

/** O tamanho escolhido no Remote Config, com a altura da linha na proporção; sem escolha, o do formato. */
const letters = (size: number | undefined) => (size ? {fontSize: size, lineHeight: Math.round(size * 1.35)} : undefined);

function Texts({request, view, large}: Pick<PromptProps, "request" | "view"> & {large?: boolean}) {
    const {titleSize, messageSize} = request.settings;
    const writingDirection = view.rtl ? "rtl" : "ltr";
    return (
        <View style={styles.texts}>
            <Text
                accessibilityRole="header"
                style={[styles.title, large && styles.titleLarge, letters(titleSize), {color: view.colors.title, writingDirection}]}>
                {view.title}
            </Text>
            {view.message ? (
                <Text style={[styles.message, letters(messageSize), {color: view.colors.message, writingDirection}]}>{view.message}</Text>
            ) : null}
        </View>
    );
}

/** Some esmaecendo quando o tempo do "Agora não" acaba. O espaço fica: nada muda de lugar debaixo do dedo. */
function Fading({gone, style, children}: {gone: boolean; style?: StyleProp<ViewStyle>; children: React.ReactNode}) {
    const opacity = useRef(new Animated.Value(gone ? 0 : 1)).current;
    useEffect(() => {
        if (gone) Animated.timing(opacity, {toValue: 0, duration: 300, useNativeDriver: true}).start();
    }, [gone, opacity]);
    return (
        <Animated.View
            style={[style, {opacity}]}
            pointerEvents={gone ? "none" : "auto"}
            accessibilityElementsHidden={gone}
            importantForAccessibility={gone ? "no-hide-descendants" : "auto"}>
            {children}
        </Animated.View>
    );
}

const notNowLabel = ({view, lockedFor}: Pick<PromptProps, "view" | "lockedFor">): string =>
    lockedFor > 0 ? `${view.notNow} (${lockedFor}s)` : view.notNow;

/** O botão principal e o "Agora não": um embaixo do outro ou lado a lado. */
function Actions(props: PromptProps) {
    const {request, view, leave, lockedFor, notNowGone} = props;
    const row = request.settings.buttonsLayout === "row";
    const colorScheme = view.dark ? "dark" : "light";
    const main = (
        <GlassButton
            detached
            label={view.button}
            onPress={() => leave("accept")}
            color={view.colors.button}
            textColor={view.colors.button_text}
            colorScheme={colorScheme}
            style={row && styles.share}
        />
    );
    if (!request.hasNotNow) return <View style={row && styles.actionsRow}>{main}</View>;
    const notNow = (
        <Fading gone={notNowGone} style={row && styles.share}>
            <GlassButton
                detached
                variant="text"
                label={notNowLabel(props)}
                onPress={() => leave("not_now")}
                disabled={lockedFor > 0}
                textColor={view.colors.not_now}
                colorScheme={colorScheme}
            />
        </Fading>
    );
    return row ? (
        <View style={styles.actionsRow}>
            {notNow}
            {main}
        </View>
    ) : (
        <View style={styles.actions}>
            {main}
            {notNow}
        </View>
    );
}

function CloseButton({request, view, leave, lockedFor, top, side = 8}: PromptProps & {top: number; side?: number}) {
    if (!request.settings.closeButton || lockedFor > 0) return null;
    return (
        <Pressable
            onPress={() => leave("close")}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={view.notNow}
            style={[styles.close, isFlipped(view) ? {left: side} : {right: side}, {top, backgroundColor: view.colors.background}]}>
            <Text style={[styles.closeText, {color: view.colors.message}]} allowFontScaling={false}>
                {"\u00D7"}
            </Text>
        </Pressable>
    );
}

interface Swipe {
    /** 1: para baixo; -1: para cima. */
    direction: 1 | -1;
    /** Quanto arrastar, em pontos, para fechar devagar; rápido, qualquer distância. Cabe entre o convite e a beira da tela. */
    distance: number;
    /**
     * Pega o toque já no início: dentro do `Modal`, o toque que ninguém pega vira dele, e o arrastar nunca começava (a receita
     * está no utils/retention-modal.tsx).
     */
    takesTouch: boolean;
}

/** Arrastar fecha. Com o texto rolando (`scrolls`), não pega o toque: no Android a rolagem pararia. Sem poder fechar, nem se mexe. */
function useSwipeAway({request, leave, lockedFor}: PromptProps, {direction, distance, takesTouch}: Swipe) {
    const drag = useRef(new Animated.Value(0)).current;
    const scrolls = useRef(false);
    const latest = useRef({leave, enabled: true});
    latest.current = {leave, enabled: request.settings.dismissible && lockedFor === 0};
    const {panHandlers} = useMemo(() => {
        const back = () => {
            Animated.spring(drag, {toValue: 0, useNativeDriver: true}).start();
        };
        return PanResponder.create({
            onStartShouldSetPanResponder: () => takesTouch && !scrolls.current,
            onMoveShouldSetPanResponder: (_, {dx, dy}) => dy * direction > 10 && Math.abs(dy) > Math.abs(dx),
            onPanResponderMove: (_, {dy}) => {
                if (latest.current.enabled) drag.setValue(Math.max(0, dy * direction) * direction);
            },
            onPanResponderRelease: (_, {dy, vy}) => {
                const far = dy * direction > distance || vy * direction > 0.5;
                if (!far || !latest.current.leave("swipe")) back();
            },
            onPanResponderTerminate: back,
        });
    }, [drag, direction, distance, takesTouch]);
    return {drag, panHandlers, scrolls};
}

interface ScrollingProps {
    children: React.ReactNode;
    onScrolls?: (scrolls: boolean) => void;
    /** Ocupa o espaço que sobra, com os botões no pé da tela. */
    fills?: boolean;
    style?: StyleProp<ViewStyle>;
}

/** O texto rola quando não cabe (letra grande, tela deitada); os botões ficam sempre à vista. */
function Scrolling({children, onScrolls, fills, style}: ScrollingProps) {
    const sizes = useRef({box: 0, content: 0});
    const measure = (change: Partial<{box: number; content: number}>) => {
        Object.assign(sizes.current, change);
        onScrolls?.(sizes.current.content > sizes.current.box + 1);
    };
    return (
        <ScrollView
            style={fills ? styles.share : styles.scroll}
            contentContainerStyle={style}
            alwaysBounceVertical={false}
            showsVerticalScrollIndicator={false}
            onLayout={({nativeEvent}) => measure({box: nativeEvent.layout.height})}
            onContentSizeChange={(_, content) => measure({content})}>
            {children}
        </ScrollView>
    );
}

// ─── Formatos ───────────────────────────────────────────────────────────────────

function SheetPrompt(props: PromptProps) {
    const {request, view, progress, leave} = props;
    const {settings} = request;
    const insets = useInsets();
    const {height} = useWindowDimensions();
    const {drag, panHandlers, scrolls} = useSwipeAway(props, {direction: 1, distance: 80, takesTouch: true});
    const slide = progress.interpolate({inputRange: [0, 1], outputRange: [height, 0]});
    const picture = usePicture(request);
    return (
        <Layer onBack={() => leave("back")}>
            <Backdrop {...props} />
            <View style={styles.bottom} pointerEvents="box-none">
                <Animated.View
                    {...panHandlers}
                    style={[
                        styles.sheet,
                        {
                            maxHeight: height - insets.top - 24,
                            paddingBottom: Math.max(insets.bottom, 12) + 8,
                            backgroundColor: view.colors.background,
                            borderTopLeftRadius: settings.cornerRadius,
                            borderTopRightRadius: settings.cornerRadius,
                            transform: [{translateY: Animated.add(slide, drag)}],
                        },
                    ]}>
                    <View style={[styles.handle, {backgroundColor: view.dark ? "#48484A" : "#D1D1D6"}, !settings.dismissible && styles.invisible]} />
                    <Scrolling
                        style={styles.sheetBody}
                        onScrolls={(value) => {
                            scrolls.current = value;
                        }}>
                        {picture ? <Picture {...picture} height={settings.imageHeight ?? 180} style={styles.sheetPicture} /> : <Icon view={view} size={64} />}
                        <Texts request={request} view={view} />
                    </Scrolling>
                    <View style={styles.sheetActions}>
                        <Actions {...props} />
                    </View>
                    {/* com imagem, no canto dela */}
                    <CloseButton {...props} {...(picture ? {top: 36, side: 32} : {top: 8})} />
                </Animated.View>
            </View>
        </Layer>
    );
}

function FullscreenPrompt(props: PromptProps) {
    const {request, view, progress, leave} = props;
    const insets = useInsets();
    const picture = usePicture(request);
    const rise = progress.interpolate({inputRange: [0, 1], outputRange: [48, 0], extrapolate: "clamp"});
    return (
        <Layer onBack={() => leave("back")}>
            <Animated.View style={[styles.fill, {backgroundColor: view.colors.background, opacity: progress, transform: [{translateY: rise}]}]}>
                {/* com imagem, ela passa por baixo da barra: os ícones ficam como o app deixou */}
                {!picture && <StatusBar barStyle={view.dark ? "light-content" : "dark-content"} />}
                <Scrolling fills style={[styles.fullBody, picture ? styles.fullBodyPicture : {paddingTop: insets.top + 56}]}>
                    {picture ? (
                        <Picture {...picture} height={(request.settings.imageHeight ?? 260) + insets.top} style={styles.fullPicture} />
                    ) : (
                        <Icon view={view} size={96} />
                    )}
                    <View style={styles.fullTexts}>
                        <Texts request={request} view={view} large />
                    </View>
                </Scrolling>
                <View style={[styles.fullActions, {paddingBottom: Math.max(insets.bottom, 12) + 12}]}>
                    <Actions {...props} />
                </View>
                <CloseButton {...props} top={insets.top + 8} />
            </Animated.View>
        </Layer>
    );
}

function DialogPrompt(props: PromptProps) {
    const {request, view, progress, leave} = props;
    const insets = useInsets();
    const {width, height} = useWindowDimensions();
    const picture = usePicture(request);
    const scale = progress.interpolate({inputRange: [0, 1], outputRange: [0.92, 1]});
    return (
        <Layer onBack={() => leave("back")}>
            <Backdrop {...props} />
            <View style={[styles.center, centered(insets)]} pointerEvents="box-none">
                <Animated.View
                    style={[
                        styles.card,
                        {
                            width: Math.min(width - 48, 360),
                            maxHeight: height - insets.top - insets.bottom - 48,
                            borderRadius: request.settings.cornerRadius,
                            backgroundColor: view.colors.background,
                            opacity: progress,
                            transform: [{scale}],
                        },
                    ]}>
                    <Scrolling style={[styles.dialogBody, !picture && styles.dialogBodyIcon]}>
                        {picture ? <Picture {...picture} height={request.settings.imageHeight ?? 180} style={styles.dialogPicture} /> : <Icon view={view} size={64} />}
                        <View style={styles.dialogTexts}>
                            <Texts request={request} view={view} />
                        </View>
                    </Scrolling>
                    <View style={styles.dialogActions}>
                        <Actions {...props} />
                    </View>
                    <CloseButton {...props} top={8} />
                </Animated.View>
            </View>
        </Layer>
    );
}

function NotificationPrompt(props: PromptProps) {
    const {request, view, progress, leave, lockedFor, notNowGone} = props;
    const {settings} = request;
    const insets = useInsets();
    const top = settings.position === "top";
    const {drag, panHandlers} = useSwipeAway(props, {direction: top ? -1 : 1, distance: 40, takesTouch: false});
    const slide = progress.interpolate({inputRange: [0, 1], outputRange: [top ? -NOTICE_TRAVEL : NOTICE_TRAVEL, 0]});
    const flipped = isFlipped(view);
    const flexDirection = flipped ? "row-reverse" : "row";
    const text = {textAlign: flipped ? "right" : "left", writingDirection: view.rtl ? "rtl" : "ltr"} as const;
    return (
        <Overlay modal={false}>
            <View style={[styles.layer, top ? styles.noticeTop : styles.bottom]} pointerEvents="box-none">
                <Animated.View
                    {...panHandlers}
                    accessibilityLiveRegion="polite"
                    onAccessibilityEscape={() => leave("back")}
                    style={[
                        styles.notice,
                        top ? {marginTop: insets.top + 8} : {marginBottom: insets.bottom + 8},
                        {
                            borderRadius: settings.cornerRadius,
                            backgroundColor: view.colors.background,
                            borderColor: view.dark ? "#38383A" : "#E5E5EA",
                            transform: [{translateY: Animated.add(slide, drag)}],
                        },
                    ]}>
                    <Pressable onPress={() => leave("accept", "body")} accessibilityRole="button" style={[styles.noticeRow, {flexDirection}]}>
                        <Icon view={view} size={40} />
                        <View style={styles.share}>
                            <View style={[styles.noticeHeader, {flexDirection}, settings.closeButton && (flipped ? styles.noticeCloseLeft : styles.noticeCloseRight)]}>
                                <Text style={[styles.noticeTitle, letters(settings.titleSize), {color: view.colors.title}, text]}>{view.title}</Text>
                                {/* no lugar dele fica o X */}
                                {!settings.closeButton && <Text style={[styles.noticeNow, {color: view.colors.message}]}>{view.now}</Text>}
                            </View>
                            {view.message ? (
                                <Text style={[styles.noticeMessage, letters(settings.messageSize), {color: view.colors.message}, text]}>{view.message}</Text>
                            ) : null}
                        </View>
                    </Pressable>
                    <View style={[styles.noticeActions, {flexDirection}]}>
                        {request.hasNotNow && (
                            <Fading gone={notNowGone} style={styles.share}>
                                <Pressable
                                    onPress={() => leave("not_now")}
                                    disabled={lockedFor > 0}
                                    accessibilityRole="button"
                                    style={({pressed}) => [styles.noticeButton, (pressed || lockedFor > 0) && styles.pressed]}>
                                    <Text style={[styles.noticeButtonText, {color: view.colors.not_now}]} numberOfLines={1} adjustsFontSizeToFit>
                                        {notNowLabel(props)}
                                    </Text>
                                </Pressable>
                            </Fading>
                        )}
                        <Pressable
                            onPress={() => leave("accept")}
                            accessibilityRole="button"
                            style={({pressed}) => [styles.noticeButton, styles.share, {backgroundColor: view.colors.button}, pressed && styles.pressed]}>
                            <Text style={[styles.noticeButtonText, {color: view.colors.button_text}]} numberOfLines={1} adjustsFontSizeToFit>
                                {view.button}
                            </Text>
                        </Pressable>
                    </View>
                    <CloseButton {...props} top={4} />
                </Animated.View>
            </View>
        </Overlay>
    );
}

// ─── Só texto, com a cara do diálogo do sistema ─────────────────────────────────

type SystemColors = {background: ColorValue; text: ColorValue; button: ColorValue; buttonText: ColorValue; icon: ColorValue};

/** No escuro, o fundo do pedido do Android é um cinza fixo. */
const ANDROID_DARK_BACKGROUND = "#3C4043";

/**
 * As cores do pedido de permissão do Android, medidas no Android 16. Do Android 12 em diante elas saem do papel de parede da
 * pessoa, e as daqui também (os nomes são públicos, `android.R.color`); antes disso, as da cor padrão.
 */
const androidDialogColors = (dark: boolean): SystemColors => {
    const api = Number(Platform.Version);
    if (api < 31) {
        const pill = {button: "#DAE2FF", buttonText: "#1A1B21"};
        return dark
            ? {...pill, background: ANDROID_DARK_BACKGROUND, text: "#E3E2E9", icon: "#96AAE4"}
            : {...pill, background: "#EEEDF4", text: "#1A1B21", icon: "#495D92"};
    }
    const color = (name: string) => PlatformColor(`@android:color/system_${name}`);
    // Os botões são os mesmos nos dois temas.
    const pill = {button: color("accent1_100"), buttonText: color("neutral1_900")};
    return dark
        ? {...pill, background: ANDROID_DARK_BACKGROUND, text: color("neutral1_100"), icon: color("accent1_300")}
        : {...pill, background: color(api < 34 ? "neutral1_50" : "surface_container_light"), text: color("neutral1_900"), icon: color("accent1_600")};
};

const IOS_DIALOG_COLORS: Record<"light" | "dark", SystemColors> = {
    light: {background: "#F7F7F7", text: "#000000", button: "#E3E3E8", buttonText: "#000000", icon: "#0A84FF"},
    dark: {background: "#1C1C1E", text: "#FFFFFF", button: "#3A3A3C", buttonText: "#FFFFFF", icon: "#0A84FF"},
};

function TextDialogPrompt(props: PromptProps) {
    const {request, view, progress, leave, lockedFor, notNowGone} = props;
    const insets = useInsets();
    const {width, height} = useWindowDimensions();
    const ios = Platform.OS === "ios";
    const look = ios ? iosDialog : androidDialog;
    const system = ios ? IOS_DIALOG_COLORS[view.dark ? "dark" : "light"] : androidDialogColors(view.dark);
    // As cores do sistema; por cima, só as que alguém escolheu.
    const {chosen} = view;
    const background = chosen.background ?? system.background;
    const button = chosen.button ?? system.button;
    const writingDirection = view.rtl ? "rtl" : "ltr";
    const scale = progress.interpolate({inputRange: [0, 1], outputRange: [0.92, 1]});

    const action = (label: string, exit: "accept" | "not_now", shape: StyleProp<ViewStyle>) => (
        <Pressable
            onPress={() => leave(exit)}
            disabled={exit === "not_now" && lockedFor > 0}
            accessibilityRole="button"
            android_ripple={{color: "rgba(128,128,128,0.3)"}}
            style={({pressed}) => [
                look.button,
                shape,
                {backgroundColor: button},
                ((ios && pressed) || (exit === "not_now" && lockedFor > 0)) && styles.pressed,
            ]}>
            <Text style={[look.buttonText, {color: (exit === "accept" ? chosen.button_text : chosen.not_now) ?? system.buttonText}]}>{label}</Text>
        </Pressable>
    );
    const notNow = request.hasNotNow && (
        <Fading gone={notNowGone} style={ios && styles.share}>
            {action(notNowLabel(props), "not_now", ios ? undefined : androidDialog.last)}
        </Fading>
    );
    const main = action(view.button, "accept", ios ? styles.share : request.hasNotNow ? androidDialog.first : undefined);
    return (
        <Layer onBack={() => leave("back")}>
            <Backdrop {...props} />
            <View style={[styles.center, centered(insets)]} pointerEvents="box-none">
                <Animated.View
                    style={[
                        look.card,
                        {
                            width: Math.min(width - 2 * look.margin, look.maxWidth),
                            maxHeight: height - insets.top - insets.bottom - 48,
                            backgroundColor: background,
                            opacity: progress,
                            transform: [{scale}],
                        },
                    ]}>
                    <Scrolling style={look.body}>
                        {view.icon === "bell" ? (
                            <Image source={BELL} style={[look.icon, {tintColor: chosen.icon ?? system.icon}]} accessible={false} />
                        ) : (
                            <Icon view={view} size={40} />
                        )}
                        <Text accessibilityRole="header" style={[look.title, {color: chosen.title ?? system.text, writingDirection}]}>
                            {view.titleParts.map((part, index) => (
                                <Text key={index} style={part.app && !ios && styles.strong}>
                                    {part.text}
                                </Text>
                            ))}
                        </Text>
                        {view.message ? <Text style={[look.message, {color: chosen.message ?? system.text, writingDirection}]}>{view.message}</Text> : null}
                    </Scrolling>
                    <View style={look.actions}>
                        {ios ? notNow : main}
                        {ios ? main : notNow}
                    </View>
                    <CloseButton {...props} top={8} />
                </Animated.View>
            </View>
        </Layer>
    );
}

/** O alerta do iPhone faz tudo o que este pedido precisa? */
const fitsSystemAlert = ({settings}: PushPromptRequest, view: PushPromptView): boolean =>
    Platform.OS === "ios" &&
    settings.notNow.hideAfterMs === 0 &&
    settings.notNow.delayMs === 0 &&
    settings.autoHideMs === 0 &&
    !settings.closeButton &&
    settings.theme === "auto" &&
    view.icon === "none" &&
    Object.keys(view.chosen).length === 0;

function SystemAlert({request, view}: Pick<PromptProps, "request" | "view">) {
    useEffect(() => {
        // Tela refeita com o alerta aberto: ele continua lá.
        if (request.shownAt) return;
        pushPromptShown(request, true);
        const button = (text: string, exit: "accept" | "not_now") => ({
            text,
            onPress: () => {
                leavePushPrompt(request, exit);
                setTimeout(() => pushPromptGone(request), ALERT_EXIT_MS);
            },
        });
        const main = button(view.button, "accept");
        showSystemAlert(view.title, view.message || undefined, request.hasNotNow ? [button(view.notNow, "not_now"), main] : [main]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
}

// ─── Entrada, saída e tempos ────────────────────────────────────────────────────

const FORMATS = {
    notification: NotificationPrompt,
    bottomsheet: SheetPrompt,
    fullscreen: FullscreenPrompt,
    dialog: DialogPrompt,
    "dialog-text": TextDialogPrompt,
    native: SheetPrompt,
};

/** Há quanto tempo o convite está à vista, atualizado só nos instantes que mudam alguma coisa (`marks`, em ordem). */
function useElapsed(request: PushPromptRequest, marks: number[]): number {
    const [elapsed, setElapsed] = useState(() => pushPromptSeenMs(request));
    const next = marks.find((mark) => mark > elapsed);
    useEffect(() => {
        if (next === undefined) return;
        let timer: ReturnType<typeof setTimeout>;
        const wait = () => {
            const seen = pushPromptSeenMs(request);
            if (seen >= next) return setElapsed(seen);
            // Com um anúncio por cima o tempo não anda: olha de novo daqui a pouco.
            timer = setTimeout(wait, Math.max(next - seen, 100));
        };
        wait();
        return () => clearTimeout(timer);
    }, [request, next]);
    return elapsed;
}

function AnimatedPrompt({request, view}: Pick<PromptProps, "request" | "view">) {
    const {type, notNow, autoHideMs, dismissible} = request.settings;
    const progress = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (type !== "notification") Keyboard.dismiss();
        else if (!request.shownAt) AccessibilityInfo.announceForAccessibility(`${view.title}. ${view.message}`);
        pushPromptShown(request);
        const slides = type === "notification" || type === "bottomsheet";
        const move = slides
            ? Animated.spring(progress, {toValue: 1, tension: 65, friction: 11, useNativeDriver: true})
            : Animated.timing(progress, {toValue: 1, duration: 220, useNativeDriver: true});
        move.start();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const hidesNotNowAt = notNow.hideAfterMs > 0 ? notNow.delayMs + notNow.hideAfterMs : 0;
    const marks = useMemo(() => {
        // Os segundos da contagem, o "Agora não" que some e o fechar sozinho.
        const countdown = Array.from({length: Math.ceil(notNow.delayMs / 1000)}, (_, index) => notNow.delayMs - index * 1000);
        return [...countdown, hidesNotNowAt, autoHideMs].filter((mark) => mark > 0).sort((a, b) => a - b);
    }, [notNow.delayMs, hidesNotNowAt, autoHideMs]);
    const elapsed = useElapsed(request, marks);
    const lockedFor = Math.max(0, Math.ceil((notNow.delayMs - elapsed) / 1000));

    const leave: Leave = (exit, source) => {
        const outside = exit === "backdrop" || exit === "back" || exit === "swipe";
        if (outside && !dismissible) return false;
        // Com o "Agora não" ainda travado, só o botão principal (ou o tempo do convite) tira ele da tela.
        if (lockedFor > 0 && exit !== "accept" && exit !== "timer") return false;
        if (!leavePushPrompt(request, exit, source)) return false;
        Animated.timing(progress, {toValue: 0, duration: EXIT_MS, useNativeDriver: true}).start();
        // Pelo relógio, e não no fim da animação: numa tela refeita no meio da saída ele não vem.
        setTimeout(() => pushPromptGone(request), EXIT_MS);
        return true;
    };

    const timeUp = autoHideMs > 0 && elapsed >= autoHideMs;
    useEffect(() => {
        if (timeUp) leave("timer");
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [timeUp]);

    const Format = FORMATS[type];
    return (
        <Format
            request={request}
            view={view}
            progress={progress}
            leave={leave}
            lockedFor={lockedFor}
            notNowGone={hidesNotNowAt > 0 && elapsed >= hidesNotNowAt}
        />
    );
}

function PushPrompt({request}: {request: PushPromptRequest}) {
    const systemDark = useColorScheme() === "dark";
    const view = useMemo(
        () =>
            buildPushPromptView({
                settings: request.settings,
                permission: request.permission,
                os: Platform.OS,
                language: request.locale || request.settings.language || deviceLanguage(),
                // O nome do app instalado, como o sistema escreve.
                appName: Application.applicationName || Constants.expoConfig?.name || "",
                systemDark,
                seedColor: getBootAppStrings()?.seedColor,
            }),
        [request, systemDark],
    );
    if (request.settings.type === "dialog-text" && fitsSystemAlert(request, view)) return <SystemAlert request={request} view={view} />;
    return <AnimatedPrompt request={request} view={view} />;
}

/** Erro ao desenhar não derruba o layout do app: o convite sai e quem pergunta é o sistema. */
class PromptBoundary extends React.Component<{request: PushPromptRequest; children: React.ReactNode}, {failed: boolean}> {
    state = {failed: false};

    static getDerivedStateFromError() {
        return {failed: true};
    }

    componentDidCatch(error: unknown) {
        pushPromptFailed(this.props.request, error);
    }

    render() {
        return this.state.failed ? null : this.props.children;
    }
}

/**
 * Ponto de montagem do convite. Quem monta é o AskForReviewOverlay, que o ExpoUtilsLayout sempre renderiza (o template padrão
 * o renderiza sem o layout); com mais de um slot montado, só o 1º desenha.
 */
export function PushPromptSlot() {
    const id = useId();
    const request = useSyncExternalStore(subscribePushPrompt, () => pushPromptFor(id));
    // Layout effect: o slot já conta quando o onLayout do app chama o Utils.handleReady.
    useLayoutEffect(() => addPushPromptHost(id), [id]);
    return request ? (
        <PromptBoundary key={request.id} request={request}>
            <PushPrompt request={request} />
        </PromptBoundary>
    ) : null;
}

export default PushPromptSlot;

// ─── Estilos ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
    layer: {
        ...StyleSheet.absoluteFill,
        zIndex: 9999,
        elevation: 9999,
    },
    fill: {
        ...StyleSheet.absoluteFill,
    },
    backdrop: {
        backgroundColor: "#000000",
    },
    center: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    bottom: {
        flex: 1,
        alignItems: "center",
        justifyContent: "flex-end",
    },
    share: {
        flex: 1,
    },
    scroll: {
        flexGrow: 0,
        flexShrink: 1,
    },
    invisible: {
        opacity: 0,
    },
    pressed: {
        opacity: 0.5,
    },
    strong: {
        fontWeight: "700",
    },
    picture: {
        width: "100%",
        height: "100%",
    },
    bell: {
        alignItems: "center",
        justifyContent: "center",
    },
    texts: {
        width: "100%",
        gap: 8,
    },
    title: {
        fontSize: 22,
        lineHeight: 28,
        fontWeight: "700",
        textAlign: "center",
    },
    titleLarge: {
        fontSize: 28,
        lineHeight: 34,
    },
    message: {
        fontSize: 16,
        lineHeight: 22,
        textAlign: "center",
    },
    actions: {
        gap: 4,
    },
    actionsRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
    },
    close: {
        position: "absolute",
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: "center",
        justifyContent: "center",
    },
    closeText: {
        fontSize: 26,
        lineHeight: 30,
        fontWeight: "300",
    },

    // folha de baixo
    sheet: {
        width: "100%",
        maxWidth: SHEET_MAX_WIDTH,
    },
    handle: {
        alignSelf: "center",
        width: 36,
        height: 4,
        borderRadius: 2,
        marginTop: 10,
        marginBottom: 14,
    },
    sheetBody: {
        alignItems: "center",
        paddingHorizontal: 24,
        gap: 16,
    },
    sheetPicture: {
        width: "100%",
        borderRadius: 16,
        overflow: "hidden",
    },
    sheetActions: {
        paddingHorizontal: 24,
        marginTop: 24,
    },

    // tela inteira
    fullBody: {
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingBottom: 24,
        gap: 24,
    },
    fullBodyPicture: {
        justifyContent: "flex-start",
    },
    fullPicture: {
        width: "100%",
        overflow: "hidden",
    },
    fullTexts: {
        width: "100%",
        maxWidth: 480,
        paddingHorizontal: 24,
    },
    fullActions: {
        width: "100%",
        maxWidth: 480,
        alignSelf: "center",
        paddingHorizontal: 24,
        paddingTop: 12,
    },

    // cartão no meio
    card: {
        overflow: "hidden",
        elevation: 12,
    },
    dialogBody: {
        alignItems: "center",
        gap: 16,
    },
    dialogBodyIcon: {
        paddingTop: 28,
    },
    dialogPicture: {
        width: "100%",
        overflow: "hidden",
    },
    dialogTexts: {
        width: "100%",
        paddingHorizontal: 24,
    },
    dialogActions: {
        paddingHorizontal: 24,
        paddingTop: 24,
        paddingBottom: 16,
    },

    // aviso no alto
    noticeTop: {
        alignItems: "center",
    },
    notice: {
        width: "95%",
        maxWidth: 480,
        padding: 14,
        gap: 12,
        borderWidth: StyleSheet.hairlineWidth,
        elevation: 12,
        shadowColor: "#000000",
        shadowOpacity: 0.18,
        shadowRadius: 16,
        shadowOffset: {width: 0, height: 6},
    },
    noticeRow: {
        alignItems: "flex-start",
        gap: 12,
    },
    noticeHeader: {
        alignItems: "baseline",
        gap: 8,
    },
    noticeCloseRight: {
        paddingRight: 28,
    },
    noticeCloseLeft: {
        paddingLeft: 28,
    },
    noticeTitle: {
        flex: 1,
        fontSize: 15,
        lineHeight: 20,
        fontWeight: "700",
    },
    noticeNow: {
        fontSize: 12,
        lineHeight: 16,
    },
    noticeMessage: {
        fontSize: 14,
        lineHeight: 19,
        marginTop: 2,
    },
    noticeActions: {
        alignItems: "center",
        gap: 8,
    },
    noticeButton: {
        minHeight: 40,
        borderRadius: 20,
        paddingHorizontal: 14,
        paddingVertical: 8,
        alignItems: "center",
        justifyContent: "center",
    },
    noticeButtonText: {
        fontSize: 14,
        fontWeight: "600",
        textAlign: "center",
    },
});

/** Medidas do pedido de permissão do Android 16 (tela de 411 de largura). */
const androidDialog = {
    margin: 26.7,
    maxWidth: 400,
    ...StyleSheet.create({
        card: {borderRadius: 28, overflow: "hidden"},
        body: {alignItems: "center", paddingHorizontal: 24, paddingTop: 24},
        icon: {width: 32, height: 32},
        title: {fontSize: 20, lineHeight: 24, textAlign: "center", marginTop: 16},
        message: {fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 12},
        actions: {paddingHorizontal: 24, paddingTop: 26, paddingBottom: 24, gap: 4},
        button: {minHeight: 56, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 8, alignItems: "center", justifyContent: "center", overflow: "hidden"},
        first: {borderBottomLeftRadius: 4, borderBottomRightRadius: 4},
        last: {borderTopLeftRadius: 4, borderTopRightRadius: 4},
        buttonText: {fontSize: 14, lineHeight: 20, textAlign: "center"},
    }),
};

/** Medidas do alerta do iOS 27. */
const iosDialog = {
    margin: 40,
    maxWidth: 320,
    ...StyleSheet.create({
        card: {borderRadius: 34, overflow: "hidden"},
        body: {alignItems: "flex-start", paddingHorizontal: 26, paddingTop: 22},
        icon: {width: 32, height: 32},
        title: {width: "100%", fontSize: 17, lineHeight: 22, fontWeight: "600"},
        message: {width: "100%", fontSize: 17, lineHeight: 22, marginTop: 8},
        actions: {flexDirection: "row", gap: 8, padding: 14, paddingTop: 20},
        button: {minHeight: 48, borderRadius: 24, paddingHorizontal: 12, paddingVertical: 8, alignItems: "center", justifyContent: "center"},
        buttonText: {fontSize: 17, lineHeight: 22, fontWeight: "500", textAlign: "center"},
    }),
};
