// O log do app na memória e a porta da tela de debug (utils/debug-screen.tsx). Quem escuta o app é o utils/debug-capture.ts;
// aqui ficam as últimas linhas, os dados que o app quer mostrar e os toques que abrem a tela. Nada sai do aparelho sozinho:
// só quando a pessoa toca em Exportar.
//
// Módulo-folha (só importa o debug-text e o md5, que não importam nada): qualquer arquivo da lib registra sem criar ciclo.
import {clip, redact, toText} from "./debug-text";
import {md5} from "./md5";

export type DebugKind = "app" | "log" | "warn" | "error" | "event" | "net" | "ad";

export interface DebugLine {
    id: number;
    at: number;
    kind: DebugKind;
    text: string;
}

const MAX_LINES = 3000;
/** Corta de tantas em tantas, e não a cada linha. */
const SPARE_LINES = 300;
const MAX_TEXT = 2000;
/** Procurar segredo num texto enorme pesa: ele é cortado aqui antes. */
const MAX_RAW = 2 * MAX_TEXT;
const BREAKS = [" ", "\n", '"', "'", ",", "&"];

const lineText = (raw: string): string => {
    if (raw.length <= MAX_RAW) return clip(redact(raw), MAX_TEXT);
    const cut = raw.slice(0, MAX_RAW);
    // A última palavra fica de fora: meio segredo não parece segredo.
    const end = Math.max(...BREAKS.map((mark) => cut.lastIndexOf(mark))) + 1;
    return `${redact(cut.slice(0, end)).slice(0, MAX_TEXT)}… (+${raw.length - MAX_TEXT} caracteres)`;
};

/** Uma rajada de linhas redesenha a tela uma vez só. */
const NOTIFY_MS = 300;

export const debugStartedAt = Date.now();

let lines: DebugLine[] = [];
let sequence = 0;
let writing = false;

const listeners = new Set<() => void>();
let version = 0;
let notifying: ReturnType<typeof setTimeout> | undefined;

/** Com a tela fechada ninguém escuta, e nenhum timer sai. */
const notify = (): void => {
    if (listeners.size === 0 || notifying !== undefined) return;
    notifying = setTimeout(() => {
        notifying = undefined;
        version += 1;
        listeners.forEach((listener) => listener());
    }, NOTIFY_MS);
};

/**
 * Registra uma linha no log da tela de debug. Nunca lança e não escreve no console. Chave, senha e token de acesso saem
 * ocultos.
 *
 * @example debugLog("app", "baixou o calendário", {linhas: 12});
 */
export function debugLog(kind: DebugKind, ...parts: unknown[]): void {
    // Um getter do objeto registrado pode escrever no console, que volta para cá.
    if (writing) return;
    writing = true;
    try {
        lines.push({id: ++sequence, at: Date.now(), kind, text: lineText(parts.map(toText).join(" "))});
        if (lines.length > MAX_LINES + SPARE_LINES) lines = lines.slice(-MAX_LINES);
        notify();
    } catch {
    } finally {
        writing = false;
    }
}

export const getDebugLines = (): readonly DebugLine[] => lines;
/** Muda a cada leva de linhas novas (useSyncExternalStore). */
export const getDebugVersion = (): number => version;
export const subscribeDebugLog = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// ─── Dados do app ───────────────────────────────────────────────────────────────

/** Lido quando a tela abre e quando ela exporta. */
export type DebugSectionReader = () => Record<string, unknown> | Promise<Record<string, unknown>>;

const sections = new Map<string, DebugSectionReader>();

/**
 * Põe uma seção do app na tela de debug e no arquivo exportado. O mesmo título troca a anterior. Devolve a função que tira.
 *
 * @example addDebugSection("Calendário", async () => ({versao: 3, linhas: (await lerCalendario()).length}));
 */
export function addDebugSection(title: string, read: DebugSectionReader): () => void {
    sections.set(title, read);
    return () => {
        if (sections.get(title) === read) sections.delete(title);
    };
}

export const getDebugSections = (): [string, DebugSectionReader][] => [...sections];

// ─── Abrir e fechar ─────────────────────────────────────────────────────────────

const TAPS = 5;
const TAP_GAP_MS = 800;
let taps = 0;
let tappedAt = 0;

/** Os DebugSlot montados. O último é o da tela mais de cima. */
const hosts: string[] = [];
const doorListeners = new Set<() => void>();
let openHost: string | undefined;

const setOpenHost = (host?: string): void => {
    openHost = host;
    doorListeners.forEach((listener) => listener());
};

const remoteConfig = () =>
    (globalThis as {remoteConfigUtils?: {debug_screen_enabled?: boolean; debug_screen_password_md5?: string}}).remoteConfigUtils;

const openAt = (host?: string): boolean => {
    if (host === undefined || remoteConfig()?.debug_screen_enabled === false) return false;
    setOpenHost(host);
    return true;
};

/**
 * Abre a tela de debug. `false`: não há onde desenhar (nem AskForReviewOverlay, nem ExpoUtilsLayout, nem DebugSlot) ou o Remote
 * Config desligou (`debug_screen_enabled: false`).
 */
export const openDebugScreen = (): boolean => openAt(hosts[hosts.length - 1]);

export const closeDebugScreen = (): void => setOpenHost();

/**
 * md5("expo-utils:" + senha). A senha é a mesma em todo app e nunca vai escrita aqui: o repositório é público. Ela só segura
 * curioso (é curta, e o hash está à vista): por isso chave e token saem ocultos também para quem entra.
 */
const PASSWORD_MD5 = "68849d53e4f4bda82b04622721838e17";

let unlocked = false;

/** A senha certa vale até o app fechar. */
export const isDebugUnlocked = (): boolean => unlocked;

export const unlockDebug = (typed: string): boolean => {
    const remote = remoteConfig()?.debug_screen_password_md5;
    const expected = typeof remote === "string" && /^[0-9a-f]{32}$/i.test(remote) ? remote.toLowerCase() : PASSWORD_MD5;
    if (md5(`expo-utils:${typed.trim()}`) === expected) unlocked = true;
    return unlocked;
};

/** Uso interno (VersionLabel): os 5 toques abrem no lugar dado. */
export const debugTapAt = (host?: string): void => {
    const now = Date.now();
    taps = now >= tappedAt && now - tappedAt < TAP_GAP_MS ? taps + 1 : 1;
    tappedAt = now;
    if (taps < TAPS) return;
    taps = 0;
    openAt(host);
};

/**
 * O toque na versão do app: 5 seguidos abrem a tela de debug, que pede a senha, e quem toca uma vez não vê nada. É para o
 * texto em Compose (`clickable`) ou SwiftUI (`onTapGesture`). Com o texto do React Native, use o `VersionLabel`.
 *
 * @example <Text modifiers={[clickable(debugTap, {indication: false})]}>Versão 1.2.0 (34)</Text>
 */
export const debugTap = (): void => debugTapAt(hosts[hosts.length - 1]);

/** Uso interno (utils/debug-screen.tsx): registra um lugar de desenho. */
export const addDebugHost = (id: string): (() => void) => {
    hosts.push(id);
    return () => {
        const index = hosts.indexOf(id);
        if (index >= 0) hosts.splice(index, 1);
    };
};
export const isDebugOpenAt = (id: string): boolean => openHost === id;
export const subscribeDebugDoor = (listener: () => void): (() => void) => {
    doorListeners.add(listener);
    return () => {
        doorListeners.delete(listener);
    };
};
