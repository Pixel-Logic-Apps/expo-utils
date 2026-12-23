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
    type NativeScrollEvent,
    type NativeSyntheticEvent,
    type StyleProp,
    type ViewStyle,
} from "react-native";
import {SafeAreaInsetsContext} from "react-native-safe-area-context";
import {FullWindowOverlay} from "react-native-screens";
import Constants from "expo-constants";
import * as Application from "expo-application";
import {getLocales} from "expo-localization";
import BELL from "../assets/push-bell.png";
import {BackdropBlur, LIQUID_GLASS, Surface, useEffectHere, type BackgroundEffect} from "./blur-surface";
import {showSystemAlert} from "./native-alert";
import {CLOSE_SIZE, KEEPS_TOUCH, PromptButton, PromptClose} from "./prompt-button";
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
import type {PushPromptSettings} from "./push-prompt-config";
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
    /** Saindo da tela. */
    closing: boolean;
}

/** O texto corre ao contrário do app (árabe num app da esquerda para a direita): o que tem lado troca de lado. */
const isFlipped = (view: PushPromptView): boolean => view.rtl !== I18nManager.isRTL;

/** Sem SafeAreaProvider na árvore, `useSafeAreaInsets` lança; o contexto cru só volta null. */
const useInsets = () => {
    const insets = useContext(SafeAreaInsetsContext) ?? NO_INSETS;
    return {...insets, top: insets.top || (Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) : 0)};
};

/** Folga entre o cartão e a barra do sistema, no alto e embaixo. */
const DIALOG_EDGE = 16;

/** Onde o celular põe o diálogo dele: a Xiaomi (Redmi e POCO também), embaixo; o Android puro e o iPhone, no meio. */
const phoneAsksAtBottom = (): boolean =>
    Platform.OS === "android" && /xiaomi/i.test((Platform.constants as {Manufacturer?: string}).Manufacturer ?? "");

/** O lugar do cartão nos diálogos. */
const dialogPlace = (asked: PushPromptSettings["position"], insets: {top: number; bottom: number}): StyleProp<ViewStyle> => {
    const position = asked === "auto" ? (phoneAsksAtBottom() ? "bottom" : "center") : asked;
    // O meio como os dois sistemas contam: o que sobra entre as barras.
    if (position === "center") return [styles.center, {paddingTop: insets.top, paddingBottom: insets.bottom}];
    return position === "top"
        ? [styles.atTop, {paddingTop: insets.top + DIALOG_EDGE}]
        : [styles.bottom, {paddingBottom: insets.bottom + DIALOG_EDGE}];
};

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

/**
 * O escuro atrás de quem não escolheu `overlay_opacity`. O só texto usa o do diálogo do sistema, medido no iOS 27 e no Android 16.
 * Com vidro ou blur é mais leve, para o fundo translúcido não ficar cinza. O celular que não tem o efeito fica no de sempre.
 */
const defaultDim = (type: PushPromptSettings["type"], effect: BackgroundEffect, dark: boolean): number => {
    if (effect === "none" && type !== "dialog-text") return 0.5;
    if (Platform.OS === "ios") return dark ? 0.48 : 0.2;
    if (effect === "none") return 0.6;
    return dark ? 0.4 : 0.25;
};

/** Com o fundo em blur, o Android desfoca o app inteiro atrás (utils/blur-surface.tsx): sem força escolhida, esta. */
const ANDROID_BLUR = 50;
const backdropBlur = ({overlayBlur}: PushPromptSettings, effect: BackgroundEffect): number =>
    overlayBlur || (Platform.OS === "android" && effect === "blur" ? ANDROID_BLUR : 0);

/** O app escurecido e, se pedido, desfocado atrás. O toque é numa peça à parte: no iOS, uma view transparente não recebe toque. */
function Backdrop({request, view, progress, leave, closing, effect}: PromptProps & {effect: BackgroundEffect}) {
    const dim = request.settings.overlayOpacity ?? defaultDim(request.settings.type, effect, view.dark);
    const opacity = progress.interpolate({inputRange: [0, 1], outputRange: [0, dim], extrapolate: "clamp"});
    return (
        <>
            <BackdropBlur amount={backdropBlur(request.settings, effect)} dark={view.dark} shown={!closing} />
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
    const main = (
        <PromptButton
            kind="filled"
            label={view.button}
            onPress={() => leave("accept")}
            color={view.colors.button}
            textColor={view.colors.button_text}
            dark={view.dark}
            style={row && styles.share}
        />
    );
    if (!request.hasNotNow) return <View style={row && styles.actionsRow}>{main}</View>;
    const notNow = (
        <Fading gone={notNowGone} style={row && styles.share}>
            <PromptButton
                kind="text"
                label={notNowLabel(props)}
                onPress={() => leave("not_now")}
                disabled={lockedFor > 0}
                textColor={view.colors.not_now}
                dark={view.dark}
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

/** `top` e `side`: do meio do X até a beira. */
function CloseButton({request, view, leave, lockedFor, top, side = 26, over}: PromptProps & {top: number; side?: number; over?: boolean}) {
    if (!request.settings.closeButton || lockedFor > 0) return null;
    const beside = side - CLOSE_SIZE / 2;
    return (
        <PromptClose
            label={view.notNow}
            onPress={() => leave("close")}
            color={view.colors.message}
            over={over ? view.colors.background : undefined}
            dark={view.dark}
            style={[{top: top - CLOSE_SIZE / 2}, isFlipped(view) ? {left: beside} : {right: beside}]}
        />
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
    /** Quanto andou a rolagem do `SwipeButtons`. */
    const scrolled = useRef(new Animated.Value(0)).current;
    const scrolls = useRef(false);
    const enabled = request.settings.dismissible && lockedFor === 0;
    const latest = useRef({leave, enabled});
    latest.current = {leave, enabled};
    const {panHandlers, release, both} = useMemo(() => {
        let left = false;
        /** O dedo soltou: longe ou rápido, fecha. `false`: volta para o lugar. */
        const release = (far: number, speed: number): boolean => {
            if (!left && (far > distance || speed > 0.5)) left = latest.current.leave("swipe");
            return left;
        };
        const back = () => {
            Animated.spring(drag, {toValue: 0, useNativeDriver: true}).start();
        };
        const pan = PanResponder.create({
            onStartShouldSetPanResponder: () => takesTouch && !scrolls.current,
            onMoveShouldSetPanResponder: (_, {dx, dy}) => dy * direction > 10 && Math.abs(dy) > Math.abs(dx),
            onPanResponderMove: (_, {dy}) => {
                if (latest.current.enabled) drag.setValue(Math.max(0, dy * direction) * direction);
            },
            onPanResponderRelease: (_, {dy, vy}) => {
                if (!release(dy * direction, vy * direction)) back();
            },
            onPanResponderTerminate: back,
        });
        // A rolagem anda para os dois lados; o convite, só para o de fechar.
        const pulled = scrolled.interpolate(
            direction === 1
                ? {inputRange: [-1, 0], outputRange: [1, 0], extrapolateRight: "clamp"}
                : {inputRange: [0, 1], outputRange: [0, -1], extrapolateLeft: "clamp"},
        );
        return {panHandlers: pan.panHandlers, release, both: Animated.add(drag, pulled)};
    }, [drag, scrolled, direction, distance, takesTouch]);
    return {offset: enabled ? both : drag, panHandlers, scrolls, scrolled, release, direction};
}

/**
 * Até onde a rolagem dos botões vai: mais que a altura de qualquer tela. Dos dois lados: sem folga num deles, o iOS empurraria a
 * rolagem quando os botões encolhem (a contagem que passa de duas linhas para uma), e o convite ficaria fora do lugar.
 */
const SCROLL_ROOM = {top: 3000, bottom: 3000};

/**
 * Os botões de um convite que fecha arrastando. No iPhone o toque que começa num botão do sistema não chega ao RN (`KEEPS_TOUCH`),
 * e um arrasto dali contaria como toque no botão. Quem recebe esse dedo é uma rolagem nativa: quando ela anda, o iOS solta o
 * botão, como em toda lista. O convite inteiro anda o que ela andou (`offset`), e os botões ficam no lugar deles dentro dele.
 */
function SwipeButtons({swipe, style, children}: {swipe: ReturnType<typeof useSwipeAway>; style: StyleProp<ViewStyle>; children: React.ReactNode}) {
    const {scrolled, release, direction} = swipe;
    const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
    const onScroll = useMemo(() => Animated.event([{nativeEvent: {contentOffset: {y: scrolled}}}], {useNativeDriver: true}), [scrolled]);
    if (!KEEPS_TOUCH) return <View style={style}>{children}</View>;
    const settle = ({nativeEvent: {contentOffset, velocity}}: NativeSyntheticEvent<NativeScrollEvent>) => {
        if (!release(-contentOffset.y * direction, -(velocity?.y ?? 0) * direction)) scroll.current?.scrollTo({y: 0});
    };
    return (
        <Animated.ScrollView
            ref={scroll}
            style={styles.swipeButtons}
            contentInset={SCROLL_ROOM}
            // Fica onde o dedo soltou, até o convite sair ou voltar.
            decelerationRate={0}
            // Tocar na barra do relógio levaria o convite embora.
            scrollsToTop={false}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            scrollEventThrottle={1}
            onScroll={onScroll}
            onScrollEndDrag={settle}
            // Rolagem sem dedo: leitor de tela, mouse no iPad.
            onMomentumScrollEnd={settle}>
            {/* Entre um botão e outro o toque chega ao RN: fica aqui, para o convite não andar duas vezes. */}
            <Animated.View onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false} style={[style, {transform: [{translateY: scrolled}]}]}>
                {children}
            </Animated.View>
        </Animated.ScrollView>
    );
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

/** O vidro ou o blur atrás do conteúdo, quando pedido. A cor só entra se foi escolhida junto do efeito. */
function Effect({effect, view, closing, shape, color}: Pick<PromptProps, "view" | "closing"> & {effect: BackgroundEffect; shape?: ViewStyle; color?: ColorValue}) {
    if (effect === "none") return null;
    return <Surface effect={effect} color={color ?? view.colors.background} tint={view.chosen.background} dark={view.dark} shown={!closing} shape={shape} />;
}

type CardProps = Pick<PromptProps, "view" | "progress" | "closing"> & {
    effect: BackgroundEffect;
    background: ColorValue;
    radius: number;
    width: number;
    maxHeight: number;
    style?: StyleProp<ViewStyle>;
    children: React.ReactNode;
};

/** O cartão dos diálogos. Com efeito, quem aparece aos poucos é o conteúdo: opacidade numa view acima do vidro apaga o vidro. */
function Card({effect, background, radius, width, maxHeight, style, children, ...props}: CardProps) {
    const scale = props.progress.interpolate({inputRange: [0, 1], outputRange: [0.92, 1]});
    const box = {width, maxHeight, borderRadius: radius, borderCurve: "continuous" as const, transform: [{scale}]};
    if (effect === "none") return <Animated.View style={[styles.clip, style, box, {backgroundColor: background, opacity: props.progress}]}>{children}</Animated.View>;
    // Entra depois do fundo, para o texto não ficar solto por cima do app, e sai junto com ele.
    const opacity = props.closing ? props.progress : props.progress.interpolate({inputRange: [0, 0.4, 1], outputRange: [0, 0, 1]});
    return (
        <Animated.View style={box}>
            <Effect {...props} effect={effect} shape={{borderRadius: radius, borderCurve: "continuous"}} color={background} />
            <Animated.View style={[styles.clip, styles.shrink, {borderRadius: radius, borderCurve: "continuous", opacity}]}>{children}</Animated.View>
        </Animated.View>
    );
}

// ─── Formatos ───────────────────────────────────────────────────────────────────

/** Curva dos cantos, sem uma escolhida. */
const RADIUS = 28;
/** Folga da folha de vidro para as beiras da tela, e a curva que cabe dentro da curva da tela do iPhone. */
const GLASS_GAP = 8;
const GLASS_SHEET_RADIUS = 44;

function SheetPrompt(props: PromptProps) {
    const {request, view, progress, leave} = props;
    const {settings} = request;
    const insets = useInsets();
    const {width, height} = useWindowDimensions();
    const swipe = useSwipeAway(props, {direction: 1, distance: 80, takesTouch: true});
    const slide = progress.interpolate({inputRange: [0, 1], outputRange: [height, 0]});
    const picture = usePicture(request);
    const effect = useEffectHere(settings.backgroundEffect ?? "none");
    // De vidro, ela fica solta das beiras, como as folhas do iOS 26.
    const gap = effect === "glass" ? GLASS_GAP : 0;
    const radius = settings.cornerRadius ?? (gap ? GLASS_SHEET_RADIUS : RADIUS);
    const shape = gap ? {borderRadius: radius} : {borderTopLeftRadius: radius, borderTopRightRadius: radius};
    return (
        <Layer onBack={() => leave("back")}>
            <Backdrop {...props} effect={effect} />
            <View style={styles.bottom} pointerEvents="box-none">
                <Animated.View
                    {...swipe.panHandlers}
                    style={[
                        styles.sheet,
                        gap > 0 && {width: width - 2 * gap, marginBottom: gap},
                        {
                            maxHeight: height - insets.top - 24,
                            paddingBottom: Math.max(insets.bottom - gap, 12) + 8,
                            transform: [{translateY: Animated.add(slide, swipe.offset)}],
                        },
                        effect === "none" && [shape, {backgroundColor: view.colors.background}],
                    ]}>
                    {/* sai deslizando, com o fundo inteiro */}
                    <Effect view={view} closing={false} effect={effect} shape={shape} />
                    <View style={[styles.handle, {backgroundColor: view.dark ? "#48484A" : "#D1D1D6"}, !settings.dismissible && styles.invisible]} />
                    <Scrolling
                        style={styles.sheetBody}
                        onScrolls={(value) => {
                            swipe.scrolls.current = value;
                        }}>
                        {picture ? <Picture {...picture} height={settings.imageHeight ?? 180} style={styles.sheetPicture} /> : <Icon view={view} size={64} />}
                        <Texts request={request} view={view} />
                    </Scrolling>
                    <SwipeButtons swipe={swipe} style={styles.sheetActions}>
                        <Actions {...props} />
                    </SwipeButtons>
                    {/* com imagem, no canto dela */}
                    <CloseButton {...props} {...(picture ? {top: 54, side: 50, over: true} : {top: 26})} />
                </Animated.View>
            </View>
        </Layer>
    );
}

function FullscreenPrompt(props: PromptProps) {
    const {request, view, progress, leave, closing} = props;
    const insets = useInsets();
    const picture = usePicture(request);
    const rise = progress.interpolate({inputRange: [0, 1], outputRange: [48, 0], extrapolate: "clamp"});
    // Vidro é para peças menores que a tela: aqui ele vira blur.
    const wanted = request.settings.backgroundEffect ?? "none";
    const effect = useEffectHere(wanted === "glass" ? "blur" : wanted);
    return (
        <Layer onBack={() => leave("back")}>
            {effect !== "none" && <BackdropBlur amount={backdropBlur(request.settings, effect)} dark={view.dark} shown={!closing} />}
            <Effect {...props} effect={effect} />
            <Animated.View
                style={[
                    styles.fill,
                    effect === "none" && {backgroundColor: view.colors.background},
                    {opacity: progress, transform: [{translateY: rise}]},
                ]}>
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
                <CloseButton {...props} top={insets.top + 26} over={!!picture} />
            </Animated.View>
        </Layer>
    );
}

function DialogPrompt(props: PromptProps) {
    const {request, view, leave} = props;
    const insets = useInsets();
    const {width, height} = useWindowDimensions();
    const picture = usePicture(request);
    const effect = useEffectHere(request.settings.backgroundEffect ?? "none");
    return (
        <Layer onBack={() => leave("back")}>
            <Backdrop {...props} effect={effect} />
            <View style={dialogPlace(request.settings.position, insets)} pointerEvents="box-none">
                <Card
                    {...props}
                    effect={effect}
                    background={view.colors.background}
                    radius={request.settings.cornerRadius ?? RADIUS}
                    width={Math.min(width - 48, 360)}
                    maxHeight={height - insets.top - insets.bottom - 48}
                    style={styles.card}>
                    <Scrolling style={[styles.dialogBody, !picture && styles.dialogBodyIcon]}>
                        {picture ? <Picture {...picture} height={request.settings.imageHeight ?? 180} style={styles.dialogPicture} /> : <Icon view={view} size={64} />}
                        <View style={styles.dialogTexts}>
                            <Texts request={request} view={view} />
                        </View>
                    </Scrolling>
                    <View style={styles.dialogActions}>
                        <Actions {...props} />
                    </View>
                    <CloseButton {...props} top={26} over={!!picture} />
                </Card>
            </View>
        </Layer>
    );
}

function NotificationPrompt(props: PromptProps) {
    const {request, view, progress, leave, lockedFor, notNowGone} = props;
    const {settings} = request;
    const insets = useInsets();
    const top = settings.position === "top";
    const swipe = useSwipeAway(props, {direction: top ? -1 : 1, distance: 40, takesTouch: false});
    const slide = progress.interpolate({inputRange: [0, 1], outputRange: [top ? -NOTICE_TRAVEL : NOTICE_TRAVEL, 0]});
    const flipped = isFlipped(view);
    const flexDirection = flipped ? "row-reverse" : "row";
    // No Android o blur seria do app inteiro, que aqui continua em uso.
    const effect = useEffectHere(Platform.OS === "ios" ? (settings.backgroundEffect ?? "none") : "none");
    const radius = settings.cornerRadius ?? RADIUS;
    const text = {textAlign: flipped ? "right" : "left", writingDirection: view.rtl ? "rtl" : "ltr"} as const;
    return (
        <Overlay modal={false}>
            <View style={[styles.layer, top ? styles.noticeTop : styles.bottom]} pointerEvents="box-none">
                <Animated.View
                    {...swipe.panHandlers}
                    accessibilityLiveRegion="polite"
                    onAccessibilityEscape={() => leave("back")}
                    style={[
                        styles.notice,
                        top ? {marginTop: insets.top + 8} : {marginBottom: insets.bottom + 8},
                        {borderRadius: radius, transform: [{translateY: Animated.add(slide, swipe.offset)}]},
                        effect === "none" && [styles.noticeSolid, {backgroundColor: view.colors.background, borderColor: view.dark ? "#38383A" : "#E5E5EA"}],
                        effect === "blur" && styles.noticeBlur,
                    ]}>
                    <Effect view={view} closing={false} effect={effect} shape={{borderRadius: radius, borderCurve: "continuous"}} />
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
                    <SwipeButtons swipe={swipe} style={[styles.noticeActions, {flexDirection}]}>
                        {request.hasNotNow && (
                            <Fading gone={notNowGone} style={styles.share}>
                                <PromptButton
                                    kind="text"
                                    compact
                                    label={notNowLabel(props)}
                                    onPress={() => leave("not_now")}
                                    disabled={lockedFor > 0}
                                    textColor={view.colors.not_now}
                                    dark={view.dark}
                                />
                            </Fading>
                        )}
                        <PromptButton
                            kind="filled"
                            compact
                            label={view.button}
                            onPress={() => leave("accept")}
                            color={view.colors.button}
                            textColor={view.colors.button_text}
                            dark={view.dark}
                            style={styles.share}
                        />
                    </SwipeButtons>
                    <CloseButton {...props} top={22} />
                </Animated.View>
            </View>
        </Overlay>
    );
}

// ─── Só texto, com a cara do diálogo do sistema ─────────────────────────────────

/** As dos botões ficam com eles, em utils/prompt-button. */
type SystemColors = {background: ColorValue; text: ColorValue; message?: ColorValue; icon: ColorValue};

/** No escuro, o fundo do pedido do Android é um cinza fixo. */
const ANDROID_DARK_BACKGROUND = "#3C4043";

/**
 * As cores do pedido de permissão do Android, medidas no Android 16. Do Android 12 em diante elas saem do papel de parede da
 * pessoa, e as daqui também (os nomes são públicos, `android.R.color`); antes disso, as da cor padrão.
 */
const androidDialogColors = (dark: boolean): SystemColors => {
    const api = Number(Platform.Version);
    if (api < 31) {
        return dark
            ? {background: ANDROID_DARK_BACKGROUND, text: "#E3E2E9", icon: "#96AAE4"}
            : {background: "#EEEDF4", text: "#1A1B21", icon: "#495D92"};
    }
    const color = (name: string) => PlatformColor(`@android:color/system_${name}`);
    return dark
        ? {background: ANDROID_DARK_BACKGROUND, text: color("neutral1_100"), icon: color("accent1_300")}
        : {background: color(api < 34 ? "neutral1_50" : "surface_container_light"), text: color("neutral1_900"), icon: color("accent1_600")};
};

/** As cores do alerta do iPhone, medidas no iOS 27. O `background` é o de quem pede cor cheia: o do alerta é o vidro. */
const IOS_ALERT_COLORS: Record<"light" | "dark", SystemColors> = {
    light: {background: "#F2F2F7", text: "#000000", message: "rgba(0,0,0,0.5)", icon: "#0088FF"},
    dark: {background: "#1C1C1E", text: "#FFFFFF", message: "rgba(235,235,245,0.6)", icon: "#0091FF"},
};

/** As do alerta de antes do iOS 26. Os botões são só letras, na cor do ícone. */
const IOS_CLASSIC_COLORS: Record<"light" | "dark", SystemColors> = {
    light: {background: "#F2F2F2", text: "#000000", icon: "#007AFF"},
    dark: {background: "#1E1E1E", text: "#FFFFFF", icon: "#0A84FF"},
};

const systemColors = (dark: boolean): SystemColors =>
    Platform.OS === "android" ? androidDialogColors(dark) : (LIQUID_GLASS ? IOS_ALERT_COLORS : IOS_CLASSIC_COLORS)[dark ? "dark" : "light"];

/** Chinês, japonês e coreano. */
const IDEOGRAM = /[\u1100-\u11FF\u2E80-\uD7FF\uF900-\uFAFF\uFF00-\uFFEF]/;
/** Largura de cada letra num botão do alerta do iPhone (17 pontos): a média do grupo dela, medida na fonte do sistema. */
const letterWidth = (letter: string): number => {
    if (IDEOGRAM.test(letter)) return 17;
    if (/[iljIíìîï|.,:;'’!\s]/.test(letter)) return 4.4;
    if (/[frt()[\]-]/.test(letter)) return 6.3;
    if (/[mwMW@%жмфшщыюЖМФШЩЫЮ]/.test(letter)) return 15;
    return letter === letter.toLowerCase() ? 9.5 : 11.2;
};
/** Os dois botões cabem lado a lado? Como no alerta do iPhone: não cabendo, um embaixo do outro. */
const fitSideBySide = (labels: string[], room: number, fontScale: number): boolean =>
    labels.every((label) => [...label].reduce((sum, letter) => sum + letterWidth(letter), 0) * fontScale <= room);

function TextDialogPrompt(props: PromptProps) {
    const {request, view, leave, lockedFor, notNowGone} = props;
    const {settings} = request;
    const insets = useInsets();
    const {width, height, fontScale} = useWindowDimensions();
    const ios = Platform.OS === "ios";
    const classic = ios && !LIQUID_GLASS;
    const look = !ios ? androidDialog : classic ? iosClassicDialog : iosDialog;
    const system = systemColors(view.dark);
    // As cores do sistema; por cima, só as que alguém escolheu.
    const {chosen} = view;
    // O alerta do iPhone é de vidro (blur, antes do iOS 26). Cor de fundo escolhida sem efeito é cor cheia.
    const effect = useEffectHere(settings.backgroundEffect ?? (ios && !chosen.background ? "glass" : "none"));
    const writingDirection = view.rtl ? "rtl" : "ltr";
    const cardWidth = look.width(width);
    // Com a contagem do "Agora não" no começo: os botões não trocam de lugar quando ela acaba.
    const longest = [view.button, notNowLabel({view, lockedFor: Math.ceil(settings.notNow.delayMs / 1000)})];
    const row = ios && request.hasNotNow && fitSideBySide(longest, cardWidth / 2 - look.labelMargin, fontScale);

    const action = (label: string, exit: "accept" | "not_now") => {
        const locked = exit === "not_now" && lockedFor > 0;
        const textColor = exit === "accept" ? chosen.button_text : chosen.not_now;
        if (!classic) {
            return (
                <PromptButton
                    kind="system"
                    label={label}
                    onPress={() => leave(exit)}
                    disabled={locked}
                    color={chosen.button}
                    textColor={textColor}
                    dark={view.dark}
                    place={!request.hasNotNow ? "alone" : row ? "row" : exit === "accept" ? "first" : "last"}
                />
            );
        }
        // Antes do iOS 26 o botão do alerta é uma linha do cartão, que o SwiftUI não tem fora do alerta.
        return (
            <Pressable
                onPress={() => leave(exit)}
                disabled={locked}
                accessibilityRole="button"
                style={({pressed}) => [iosClassicDialog.button, {backgroundColor: pressed ? "rgba(120,120,128,0.2)" : chosen.button}, locked && styles.pressed]}>
                <Text style={[iosClassicDialog.buttonText, {color: textColor ?? system.icon}]}>{label}</Text>
            </Pressable>
        );
    };
    // Sem ícone, o título fica na altura do X.
    const side = ios && !classic ? (isFlipped(view) ? styles.closeLeft : styles.closeRight) : [styles.closeLeft, styles.closeRight];
    const besideClose = settings.closeButton && view.icon === "none" && side;
    // Antes do iOS 26, um fio separa os botões.
    const line = classic && {borderColor: view.dark ? "rgba(84,84,88,0.65)" : "rgba(60,60,67,0.29)"};
    const between = classic && request.hasNotNow && [line, row ? styles.lineLeft : styles.lineTop];
    const main = (
        <View key="main" style={[row && styles.share, row && between]}>
            {action(view.button, "accept")}
        </View>
    );
    const notNow = request.hasNotNow && (
        <View key="not_now" style={[row && styles.share, !row && between]}>
            <Fading gone={notNowGone}>{action(notNowLabel(props), "not_now")}</Fading>
        </View>
    );
    return (
        <Layer onBack={() => leave("back")}>
            <Backdrop {...props} effect={effect} />
            <View style={dialogPlace(settings.position, insets)} pointerEvents="box-none">
                <Card
                    {...props}
                    effect={effect}
                    background={chosen.background ?? system.background}
                    radius={look.radius}
                    width={cardWidth}
                    maxHeight={height - insets.top - insets.bottom - 48}>
                    <Scrolling style={look.body}>
                        {view.icon === "bell" ? (
                            <Image source={BELL} style={[look.icon, {tintColor: chosen.icon ?? system.icon}]} accessible={false} />
                        ) : (
                            <Icon view={view} size={40} />
                        )}
                        <Text accessibilityRole="header" style={[look.title, besideClose, {color: chosen.title ?? system.text, writingDirection}]}>
                            {view.titleParts.map((part, index) => (
                                <Text key={index} style={part.app && !ios && styles.strong}>
                                    {part.text}
                                </Text>
                            ))}
                        </Text>
                        {view.message ? (
                            <Text style={[look.message, {color: chosen.message ?? chosen.title ?? system.message ?? system.text, writingDirection}]}>
                                {view.message}
                            </Text>
                        ) : null}
                    </Scrolling>
                    <View style={[look.actions, line, row && styles.row]}>{row ? [notNow, main] : [main, notNow]}</View>
                    <CloseButton {...props} top={26} />
                </Card>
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
    settings.overlayOpacity === undefined &&
    settings.overlayBlur === 0 &&
    (settings.backgroundEffect === undefined || settings.backgroundEffect === "glass") &&
    (settings.position === "auto" || settings.position === "center") &&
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
        showSystemAlert(view.title, view.message || undefined, request.hasNotNow ? [button(view.notNow, "not_now"), main] : [main], {
            userInterfaceStyle: request.settings.theme === "auto" ? undefined : request.settings.theme,
        });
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
    const [closing, setClosing] = useState(false);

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
        setClosing(true);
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
            closing={closing}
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
    atTop: {
        flex: 1,
        alignItems: "center",
    },
    share: {
        flex: 1,
    },
    scroll: {
        flexGrow: 0,
        flexShrink: 1,
    },
    /** Sem cortar: o vidro e a sombra dos botões passam da beira. */
    swipeButtons: {
        flexGrow: 0,
        flexShrink: 0,
        overflow: "visible",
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
    row: {
        flexDirection: "row",
    },
    closeLeft: {
        paddingLeft: 20,
    },
    closeRight: {
        paddingRight: 20,
    },
    lineLeft: {
        borderLeftWidth: StyleSheet.hairlineWidth,
    },
    lineTop: {
        borderTopWidth: StyleSheet.hairlineWidth,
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
        paddingTop: 24,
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
    clip: {
        overflow: "hidden",
    },
    shrink: {
        flexShrink: 1,
    },
    card: {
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
    },
    noticeBlur: {
        borderCurve: "continuous",
        boxShadow: "0 6px 16px rgba(0,0,0,0.18)",
    },
    noticeSolid: {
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
});

/** Medidas do pedido de permissão do Android 16 (tela de 411 de largura). */
const androidDialog = {
    width: (screen: number) => Math.min(screen * 0.87, 400),
    radius: 28,
    labelMargin: 0,
    ...StyleSheet.create({
        body: {alignItems: "center", paddingHorizontal: 24, paddingTop: 24},
        icon: {width: 32, height: 32},
        title: {fontSize: 20, lineHeight: 24, textAlign: "center", marginTop: 15},
        message: {fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 12},
        actions: {paddingHorizontal: 24, paddingTop: 26, paddingBottom: 24, gap: 4},
    }),
};

/** Medidas do alerta do iOS 27, tiradas da foto (3 pixels por ponto). */
const iosDialog = {
    width: (screen: number) => Math.min(screen - 80, 320),
    radius: 34,
    /** O que não é letra em meio cartão: a beira, o meio vão e as folgas do botão. */
    labelMargin: 44,
    ...StyleSheet.create({
        body: {alignItems: "flex-start", paddingHorizontal: 30, paddingTop: 64 / 3},
        icon: {width: 32, height: 32, marginBottom: 12},
        title: {width: "100%", fontSize: 17, lineHeight: 22, fontWeight: "600"},
        message: {width: "100%", fontSize: 15, lineHeight: 20, marginTop: 16 / 3},
        actions: {gap: 8, padding: 16, paddingTop: 58 / 3},
    }),
};

/** O de antes do iOS 26. */
const iosClassicDialog = {
    width: (screen: number) => Math.min(screen - 48, 270),
    radius: 14,
    labelMargin: 16,
    ...StyleSheet.create({
        body: {alignItems: "center", paddingHorizontal: 16, paddingTop: 19, paddingBottom: 20},
        icon: {width: 32, height: 32, marginBottom: 10},
        title: {width: "100%", fontSize: 17, lineHeight: 22, fontWeight: "600", textAlign: "center"},
        message: {width: "100%", fontSize: 13, lineHeight: 18, textAlign: "center", marginTop: 3},
        actions: {borderTopWidth: StyleSheet.hairlineWidth},
        button: {minHeight: 44, paddingHorizontal: 8, paddingVertical: 11, alignItems: "center", justifyContent: "center"},
        buttonText: {fontSize: 17, lineHeight: 22, textAlign: "center"},
    }),
};
