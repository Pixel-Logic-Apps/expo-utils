// A tela de debug: os dados do app (utils/debug-report.ts), o log ao vivo (utils/debug-log.ts) e o Exportar, que junta tudo num
// arquivo. Abre com 5 toques na versão do app (`debugTap` ou `VersionLabel`) e a senha. O AskForReviewOverlay já monta o
// DebugSlot: app nenhum ganha linha nova além do toque.
import React, {useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore} from "react";
import {
    ActivityIndicator,
    FlatList,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    useColorScheme,
    View,
} from "react-native";
import MobileAds from "react-native-google-mobile-ads";
import {SafeAreaInsetsContext} from "react-native-safe-area-context";
import {debugTitle, exportDebug, readDebugSections} from "./debug-report";
import {
    addDebugHost,
    closeDebugScreen,
    debugLog,
    getDebugLines,
    getDebugVersion,
    isDebugOpenAt,
    isDebugUnlocked,
    subscribeDebugDoor,
    subscribeDebugLog,
    unlockDebug,
    type DebugKind,
    type DebugLine,
} from "./debug-log";
import {clip, clockText, kindName, type DebugSectionRows} from "./debug-text";
import {setOverlayOpen} from "./fullscreen-guard";

type TabId = "data" | "log" | "errors" | "ads" | "events" | "net";

const TABS: {id: TabId; label: string; kinds?: DebugKind[]}[] = [
    {id: "data", label: "Dados"},
    {id: "log", label: "Log"},
    {id: "errors", label: "Erros", kinds: ["error", "warn"]},
    {id: "ads", label: "Anúncios", kinds: ["ad"]},
    {id: "events", label: "Eventos", kinds: ["event"]},
    {id: "net", label: "Rede", kinds: ["net"]},
];

/** Seção maior que isto (Remote Config, o que está guardado) começa fechada: as outras cabem numa rolagem. */
const LONG_SECTION = 40;
/** Na tela. O arquivo exportado leva inteiro. */
const MAX_LINE = 600;

type Item =
    | {key: string; type: "section"; title: string; count: number; open: boolean}
    | {key: string; type: "row"; label: string; value: string}
    | {key: string; type: "block"; text: string}
    | {key: string; type: "line"; line: DebugLine};

const has = (text: string, search: string): boolean => text.toLowerCase().includes(search);

/** Uma linha por campo; o valor de várias linhas (JSON) vira o nome e, embaixo, uma linha da lista para cada linha dele. */
const sectionItems = ({title, rows}: DebugSectionRows, search: string, flipped: boolean): Item[] => {
    const items: Item[] = [];
    rows.forEach(({label, value}, index) => {
        const key = `${title}/${index}`;
        const lines = value.split("\n");
        if (lines.length === 1) {
            if (has(`${label} ${value}`, search)) items.push({key, type: "row", label, value: clip(value, MAX_LINE)});
            return;
        }
        const found = has(label, search) ? lines : lines.filter((line) => has(line, search));
        if (found.length === 0) return;
        items.push({key, type: "row", label, value: ""});
        found.forEach((line, row) => items.push({key: `${key}/${row}`, type: "block", text: clip(line, MAX_LINE)}));
    });
    if (search && items.length === 0) return [];
    const open = search !== "" || (items.length <= LONG_SECTION) !== flipped;
    return [{key: title, type: "section", title, count: items.length, open}, ...(open ? items : [])];
};

const usePalette = () => {
    const dark = useColorScheme() === "dark";
    return dark
        ? {background: "#000000", band: "#1C1C1E", text: "#FFFFFF", faint: "#98989F", line: "#38383A", accent: "#0A84FF", kinds: DARK_KINDS}
        : {background: "#FFFFFF", band: "#F2F2F7", text: "#000000", faint: "#6C6C70", line: "#D1D1D6", accent: "#0066CC", kinds: LIGHT_KINDS};
};

const LIGHT_KINDS: Record<DebugKind, string> = {app: "#6C6C70", log: "#3C3C43", warn: "#9A5B00", error: "#C4170C", event: "#7A2FB0", net: "#0066CC", ad: "#1D7A33"};
const DARK_KINDS: Record<DebugKind, string> = {app: "#98989F", log: "#D1D1D6", warn: "#FFB340", error: "#FF6961", event: "#DA8FFF", net: "#64B5FF", ad: "#5DD879"};

type Palette = ReturnType<typeof usePalette>;

const Row = React.memo(function Row({item, colors, onToggle}: {item: Item; colors: Palette; onToggle: (title: string) => void}) {
    switch (item.type) {
        case "section":
            return (
                <Pressable
                    onPress={() => onToggle(item.title)}
                    accessibilityRole="button"
                    accessibilityState={{expanded: item.open}}
                    style={[styles.section, {backgroundColor: colors.band, borderColor: colors.line}]}>
                    <Text style={[styles.sectionTitle, {color: colors.text}]}>{item.title}</Text>
                    <Text style={[styles.small, {color: colors.faint}]}>{item.open ? "fechar" : `abrir ${item.count} linhas`}</Text>
                </Pressable>
            );
        case "row":
            return (
                <View style={[styles.row, {borderColor: colors.line}]}>
                    <Text style={[styles.small, styles.label, {color: colors.faint}]}>{item.label}</Text>
                    <Text selectable style={[styles.small, styles.value, {color: colors.text}]}>
                        {item.value}
                    </Text>
                </View>
            );
        case "block":
            return (
                <Text selectable style={[styles.code, {color: colors.text}]}>
                    {item.text}
                </Text>
            );
        case "line":
            return (
                <View style={[styles.line, {borderColor: colors.line}]}>
                    <Text style={[styles.tiny, {color: colors.faint}]}>
                        {clockText(item.line.at)} <Text style={{color: colors.kinds[item.line.kind]}}>{kindName(item.line.kind)}</Text>
                    </Text>
                    <Text selectable style={[styles.small, {color: item.line.kind === "error" ? colors.kinds.error : colors.text}]}>
                        {clip(item.line.text, MAX_LINE)}
                    </Text>
                </View>
            );
    }
});

// Sem SafeAreaProvider na árvore, `useSafeAreaInsets` lança; o contexto cru só volta null.
const useInsets = () => useContext(SafeAreaInsetsContext) ?? {top: 0, bottom: 0, left: 0, right: 0};

/** Título, botões, campos e abas crescem até aqui com a letra do celular, para caberem na largura. Os dados crescem inteiros. */
const FIXED_PART = {maxFontSizeMultiplier: 1.5};

/** O alto igual nas duas telas: o nome do app, a versão e o Fechar. `action` fica antes do Fechar. */
function Frame({colors, action, children}: {colors: Palette; action?: React.ReactNode; children: React.ReactNode}) {
    const insets = useInsets();
    const top = insets.top || (Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) : 0);
    return (
        <View style={[styles.screen, {backgroundColor: colors.background, paddingTop: top, paddingLeft: insets.left, paddingRight: insets.right}]}>
            <View style={styles.header}>
                <View style={styles.titles}>
                    <Text {...FIXED_PART} numberOfLines={1} style={[styles.title, {color: colors.text}]}>
                        Debug
                    </Text>
                    <Text {...FIXED_PART} numberOfLines={1} style={[styles.small, {color: colors.faint}]}>
                        {debugTitle()}
                    </Text>
                </View>
                {action}
                <Pressable onPress={closeDebugScreen} accessibilityRole="button" hitSlop={8} style={styles.close}>
                    <Text {...FIXED_PART} style={[styles.text, {color: colors.accent}]}>
                        Fechar
                    </Text>
                </Pressable>
            </View>
            {children}
        </View>
    );
}

/** O Android recusa o teclado nos primeiros instantes da janela, e não avisa quando passa a aceitar. No iPhone, a janela já subiu. */
const KEYBOARD_DELAY_MS = Platform.OS === "android" ? 300 : 0;

/** `shown`: a janela apareceu. */
function PasswordScreen({shown, onUnlock}: {shown: boolean; onUnlock: () => void}) {
    const colors = usePalette();
    const input = useRef<React.ComponentRef<typeof TextInput>>(null);
    const [typed, setTyped] = useState("");
    const [wrong, setWrong] = useState(false);

    useEffect(() => {
        if (!shown) return;
        const timer = setTimeout(() => input.current?.focus(), KEYBOARD_DELAY_MS);
        return () => clearTimeout(timer);
    }, [shown]);

    const enter = () => {
        if (unlockDebug(typed)) return onUnlock();
        setWrong(true);
        setTyped("");
    };

    return (
        <Frame colors={colors}>
            <View style={styles.password}>
                <TextInput
                    {...FIXED_PART}
                    ref={input}
                    value={typed}
                    onChangeText={setTyped}
                    onSubmitEditing={enter}
                    submitBehavior="submit"
                    secureTextEntry
                    placeholder="Senha"
                    placeholderTextColor={colors.faint}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="off"
                    importantForAutofill="no"
                    returnKeyType="go"
                    style={[styles.text, styles.field, styles.passwordField, {backgroundColor: colors.band, color: colors.text}]}
                />
                <Pressable onPress={enter} accessibilityRole="button" style={[styles.button, {backgroundColor: colors.accent}]}>
                    <Text {...FIXED_PART} style={styles.buttonText}>
                        Entrar
                    </Text>
                </Pressable>
            </View>
            {wrong ? <Text style={[styles.small, styles.notice, {color: colors.kinds.error}]}>Senha errada.</Text> : null}
        </Frame>
    );
}

function DebugScreen() {
    const colors = usePalette();
    const insets = useInsets();
    const version = useSyncExternalStore(subscribeDebugLog, getDebugVersion);
    const [sections, setSections] = useState<DebugSectionRows[] | null>(null);
    const [tab, setTab] = useState<TabId>("data");
    const [typed, setTyped] = useState("");
    const [flipped, setFlipped] = useState<readonly string[]>([]);
    const [exporting, setExporting] = useState(false);
    const [notice, setNotice] = useState("");
    const search = typed.trim().toLowerCase();

    useEffect(() => {
        let mounted = true;
        readDebugSections()
            .then((next) => mounted && setSections(next))
            .catch((error) => mounted && setNotice(`Não deu para ler os dados: ${error?.message ?? error}`));
        return () => {
            mounted = false;
        };
    }, []);

    // À parte do log: com muita coisa guardada, refazer isto a cada linha nova pesa.
    const data = useMemo(
        () => (tab === "data" ? (sections ?? []).flatMap((section) => sectionItems(section, search, flipped.includes(section.title))) : []),
        [tab, sections, search, flipped],
    );
    const lines = useMemo((): Item[] => {
        if (tab === "data") return [];
        const kinds = TABS.find(({id}) => id === tab)?.kinds;
        return getDebugLines()
            .filter((line) => (!kinds || kinds.includes(line.kind)) && has(line.text, search))
            .map((line): Item => ({key: String(line.id), type: "line", line}))
            .reverse();
        // `version`: a lista de linhas é a mesma, com linhas novas dentro.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tab, search, version]);

    const toggle = useMemo(
        () => (title: string) => setFlipped((now) => (now.includes(title) ? now.filter((other) => other !== title) : [...now, title])),
        [],
    );

    const share = async () => {
        if (exporting) return;
        setExporting(true);
        setNotice("");
        try {
            await exportDebug();
        } catch (error) {
            debugLog("error", "Exportar o debug:", error);
            setNotice(`Não deu para exportar: ${(error as Error)?.message ?? error}`);
        }
        setExporting(false);
    };

    const inspectAds = () => {
        setNotice("");
        MobileAds()
            .openAdInspector()
            .catch((error: Error) => setNotice(`Inspetor de anúncios: ${error?.message ?? error}`));
    };

    return (
        <Frame
            colors={colors}
            action={
                <Pressable onPress={share} accessibilityRole="button" style={[styles.button, {backgroundColor: colors.accent}]}>
                    {exporting ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                        <Text {...FIXED_PART} style={styles.buttonText}>
                            Exportar tudo
                        </Text>
                    )}
                </Pressable>
            }>
            <TextInput
                {...FIXED_PART}
                value={typed}
                onChangeText={setTyped}
                placeholder="Buscar"
                placeholderTextColor={colors.faint}
                autoCapitalize="none"
                autoCorrect={false}
                clearButtonMode="always"
                returnKeyType="search"
                style={[styles.text, styles.field, styles.search, {backgroundColor: colors.band, color: colors.text}]}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.tabs} contentContainerStyle={styles.tabsRow}>
                {TABS.map(({id, label}) => {
                    const chosen = id === tab;
                    return (
                        <Pressable
                            key={id}
                            onPress={() => setTab(id)}
                            accessibilityRole="tab"
                            accessibilityState={{selected: chosen}}
                            style={[styles.tab, {backgroundColor: chosen ? colors.text : colors.band}]}>
                            <Text {...FIXED_PART} style={[styles.text, {color: chosen ? colors.background : colors.text}]}>
                                {label}
                            </Text>
                        </Pressable>
                    );
                })}
            </ScrollView>
            {notice ? <Text style={[styles.small, styles.notice, {color: colors.kinds.error}]}>{notice}</Text> : null}
            {tab === "ads" ? (
                <Pressable onPress={inspectAds} accessibilityRole="button" style={styles.inspector}>
                    <Text style={[styles.text, {color: colors.accent}]}>Abrir o inspetor de anúncios do Google</Text>
                </Pressable>
            ) : null}
            <FlatList
                // Uma lista por aba: a rolagem de uma não passa para a outra.
                key={tab}
                data={tab === "data" ? data : lines}
                keyExtractor={(item) => item.key}
                renderItem={({item}) => <Row item={item} colors={colors} onToggle={toggle} />}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                // Android: com o corte ligado, o texto da lista não deixa selecionar.
                removeClippedSubviews={false}
                initialNumToRender={40}
                contentContainerStyle={{paddingBottom: insets.bottom + 24}}
                ListEmptyComponent={
                    tab === "data" && !sections && !notice ? (
                        <ActivityIndicator style={styles.empty} color={colors.faint} />
                    ) : (
                        <Text style={[styles.text, styles.empty, {color: colors.faint}]}>{search ? "Nada com esse texto." : "Nada ainda nesta sessão."}</Text>
                    )
                }
            />
        </Frame>
    );
}

/** A senha primeiro; quem já acertou nesta abertura do app entra direto. */
function DebugDoor({shown}: {shown: boolean}) {
    const [unlocked, setUnlocked] = useState(isDebugUnlocked);
    return unlocked ? <DebugScreen /> : <PasswordScreen shown={shown} onUnlock={() => setUnlocked(true)} />;
}

/** Um erro na tela de debug não derruba o app. */
class DebugBoundary extends React.Component<{children: React.ReactNode}, {failed: boolean}> {
    state = {failed: false};

    static getDerivedStateFromError() {
        return {failed: true};
    }

    componentDidCatch(error: unknown) {
        debugLog("error", "Tela de debug:", error);
        closeDebugScreen();
    }

    render() {
        return this.state.failed ? null : this.props.children;
    }
}

/** O iPhone recusa em silêncio a janela pedida de trás de outra. Sem isto, ela ficaria "aberta" sem aparecer até o app fechar. */
const GIVE_UP_MS = 4000;

/** Uso interno (VersionLabel): a tela de debug aberta por um lugar. Se ele sair da tela, ela fecha junto. */
export function DebugWindow({id}: {id: string}) {
    const open = useSyncExternalStore(subscribeDebugDoor, () => isDebugOpenAt(id));
    const [shown, setShown] = useState(false);
    useEffect(() => {
        if (!open || shown || Platform.OS !== "ios") return;
        const timer = setTimeout(() => {
            debugLog("warn", "A tela de debug não abriu: há outra janela por cima. Ponha um <DebugSlot /> nela.");
            closeDebugScreen();
        }, GIVE_UP_MS);
        return () => clearTimeout(timer);
    }, [open, shown]);
    useEffect(() => {
        if (!open) return;
        // Com ela aberta, o convite das notificações espera.
        setOverlayOpen("debug", true);
        return () => {
            setShown(false);
            setOverlayOpen("debug", false);
            if (isDebugOpenAt(id)) closeDebugScreen();
        };
    }, [id, open]);
    return open ? (
        <DebugBoundary>
            <Modal
                visible
                animationType="slide"
                onShow={() => setShown(true)}
                onRequestClose={closeDebugScreen}
                statusBarTranslucent
                navigationBarTranslucent>
                <DebugDoor shown={shown} />
            </Modal>
        </DebugBoundary>
    ) : null;
}

/**
 * Onde a tela de debug desenha. O AskForReviewOverlay já traz um na raiz. Ponha outro só na tela que abre como janela
 * (`presentation: "modal"`) e mostra a versão em SwiftUI: no iPhone, a raiz não abre nada por cima dela.
 */
export function DebugSlot() {
    const id = useId();
    useEffect(() => addDebugHost(id), [id]);
    return <DebugWindow id={id} />;
}

export default DebugSlot;

const MONO = Platform.select({ios: "Menlo", default: "monospace"});

const styles = StyleSheet.create({
    screen: {flex: 1},
    header: {flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10},
    titles: {flex: 1},
    title: {fontSize: 17, fontWeight: "600"},
    text: {fontSize: 12},
    small: {fontSize: 11, lineHeight: 15},
    tiny: {fontSize: 10, lineHeight: 14, fontFamily: MONO},
    button: {minWidth: 104, height: 36, borderRadius: 18, paddingHorizontal: 14, alignItems: "center", justifyContent: "center"},
    buttonText: {fontSize: 12, fontWeight: "600", color: "#FFFFFF"},
    password: {flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 12},
    passwordField: {flex: 1},
    close: {height: 34, justifyContent: "center"},
    field: {height: 36, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 0},
    search: {marginHorizontal: 16},
    tabs: {flexGrow: 0, flexShrink: 0, marginVertical: 10},
    tabsRow: {paddingHorizontal: 16, gap: 8},
    tab: {height: 30, borderRadius: 15, paddingHorizontal: 12, justifyContent: "center"},
    notice: {paddingHorizontal: 16, paddingBottom: 8},
    inspector: {paddingHorizontal: 16, paddingBottom: 10},
    section: {flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 34, paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth},
    sectionTitle: {fontSize: 12, fontWeight: "600"},
    row: {flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth},
    label: {width: "34%"},
    value: {flex: 1},
    code: {fontSize: 10, lineHeight: 14, fontFamily: MONO, paddingHorizontal: 16},
    line: {paddingHorizontal: 16, paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth},
    empty: {marginTop: 32, textAlign: "center"},
});
