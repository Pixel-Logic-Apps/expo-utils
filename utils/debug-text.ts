// Texto da tela de debug (utils/debug-screen.tsx) e do arquivo que ela exporta: o que é segredo, como um valor vira texto e
// como tudo vira um arquivo só. Módulo-folha: não importa nada.
import type {DebugLine} from "./debug-log";

export interface DebugRow {
    label: string;
    /** Um valor em várias linhas (JSON) sai num bloco embaixo do nome. */
    value: string;
}

export interface DebugSectionRows {
    title: string;
    rows: DebugRow[];
}

const HIDDEN = "[oculto]";

/** `secret`, e não "secreto": um amigo secreto não é senha. */
const SECRET_NAME = "token|secret(?!o|as?\\b)|senha|passw|credential|jwt|authorization|api[_-]?key";
const secretField = new RegExp(`${SECRET_NAME}|[_-]key$`, "i");
const camelKey = /[a-z]Key$/;

/** O campo com nome de segredo. Número (`max_tokens: 4000`) e sim ou não ficam à vista; número com nome de senha, não. */
const isSecret = (name: string, value: unknown): boolean => {
    if (value === null || value === undefined || value === "" || typeof value === "boolean") return false;
    if (typeof value === "number") return /senha|passw/i.test(name);
    return secretField.test(name) || camelKey.test(name);
};

type Mask = [RegExp, string];

/** Os segredos que a cara do valor entrega. */
const BY_SHAPE: Mask[] = [
    [/AIza[\w-]{30,}/g, HIDDEN],
    [/\bBearer\s+[\w.~+/=-]{10,}/gi, `Bearer ${HIDDEN}`],
    [/\b(?:appl|goog|amzn|strp|sk|pk|rcb)_[A-Za-z0-9]{20,}/g, HIDDEN],
    [/\beyJ[\w-]{10,}\.[\w-]{10,}(?:\.[\w-]*)?/g, HIDDEN],
    [/-----BEGIN [\s\S]+?(?:-----END [^-]+-----|$)/g, HIDDEN],
];

/**
 * Os que o nome antes do valor entrega. Estes pesam, e toda linha do log passa por aqui: só rodam no texto que tem um dos
 * NAME_HINTS. As repetições têm limite: sem ele, um campo de 2 MB (imagem em base64) custa segundos.
 */
const NAME_HINTS = ["key", "token", "secret", "senha", "passw", "credential", "jwt", "auth", "signature"];
const BY_NAME: Mask[] = [
    // Na URL: ?key=…, &access_token=…
    [new RegExp(`([?&][^=&\\s"']{0,80}(?:key|auth|signature|${SECRET_NAME})[^=&\\s"']{0,80}=)[^&\\s"'#]+`, "gi"), `$1${HIDDEN}`],
    // Num JSON escrito dentro de outro texto: \\"apiKey\\":\\"…\\"
    [new RegExp(`("[^"\\\\]{0,80}(?:(?:${SECRET_NAME})[^"\\\\]{0,80}|[_-]key)\\\\*"\\s*:\\s*\\\\*")[^"\\\\]+`, "gi"), `$1${HIDDEN}`],
    [/("[^"\\]{0,80}[a-z]Key\\*"\s*:\s*\\*")[^"\\]+/g, `$1${HIDDEN}`],
    // Solto no log: senha=…, api_key: …
    [/((?:senha|password|passwd|secret|api[_-]?key|(?:access|auth|refresh)[_-]?token)\s?[=:]\s?)(?!null\b|undefined\b|true\b|false\b|\[)[^\s"',;&)]+/gi, `$1${HIDDEN}`],
];

const hide = (text: string, masks: Mask[]): string => masks.reduce((clean, [pattern, mask]) => clean.replace(pattern, mask), text);

/** Chave, senha e token de acesso nunca aparecem, nem na tela nem no arquivo: quem abre o debug pode não ser do time. */
export const redact = (text: string): string => {
    const lower = text.toLowerCase();
    const clean = hide(text, BY_SHAPE);
    return NAME_HINTS.some((hint) => lower.includes(hint)) ? hide(clean, BY_NAME) : clean;
};

export const clip = (text: string, max: number): string =>
    text.length > max ? `${text.slice(0, max)}… (+${text.length - max} caracteres)` : text;

const MAX_STRING = 2000;
const MAX_ITEMS = 50;
const MAX_FIELDS = 200;
/** Um log com um objeto enorme (resposta inteira, componente do React) não pode pesar no app: depois disto, "…". */
const MAX_OBJECTS = 300;
const MAX_LETTERS = 6000;
const STACK_LINES = 8;

const errorText = (error: Error): string => {
    const code = (error as {code?: unknown}).code;
    const stack = error.stack?.includes(error.message) ? error.stack : `${error.name}: ${error.message}\n${error.stack ?? ""}`;
    return `${stack.trim().split("\n").slice(0, STACK_LINES).join("\n")}${code === undefined ? "" : ` [${String(code)}]`}`;
};

const cutDown = (item: object): unknown => {
    if (Array.isArray(item)) return item.length > MAX_ITEMS ? [...item.slice(0, MAX_ITEMS), `… +${item.length - MAX_ITEMS}`] : item;
    const fields = Object.keys(item);
    if (fields.length <= MAX_FIELDS) return item;
    const first = fields.slice(0, MAX_FIELDS).map((name) => [name, (item as Record<string, unknown>)[name]]);
    return {...Object.fromEntries(first), "…": `+${fields.length - MAX_FIELDS}`};
};

/** `short`: para uma linha do log. Senão, inteiro e com uma linha por campo. */
const json = (value: unknown, short: boolean): string => {
    const seen = new Set<object>();
    let objects = 0;
    let letters = 0;
    const text = JSON.stringify(
        value,
        (key, item) => {
            if (short && (objects > MAX_OBJECTS || letters > MAX_LETTERS)) return "…";
            letters += key.length;
            if (key && isSecret(key, item)) return HIDDEN;
            if (typeof item === "bigint") return String(item);
            if (typeof item === "string") {
                if (!short) return item;
                letters += Math.min(item.length, MAX_STRING);
                return clip(item, MAX_STRING);
            }
            if (typeof item !== "object" || item === null) return item;
            if (item instanceof Error) return errorText(item);
            if (ArrayBuffer.isView(item)) return `[${item.byteLength} bytes]`;
            if (seen.has(item)) return "[repetido]";
            seen.add(item);
            objects += 1;
            return short ? cutDown(item) : item;
        },
        short ? undefined : 2,
    );
    return text ?? String(value);
};

/** Um pedaço de uma linha do log: curto, e nunca lança. */
export const toText = (value: unknown): string => {
    try {
        if (typeof value === "string") return value;
        if (value instanceof Error) return errorText(value);
        if (typeof value === "function") return `[função ${value.name || "sem nome"}]`;
        return typeof value === "object" && value !== null ? json(value, true) : String(value);
    } catch {
        return Object.prototype.toString.call(value);
    }
};

const two = (value: number): string => String(value).padStart(2, "0");

/** 14:32:10.123, no fuso do aparelho. */
export const clockText = (at: number): string => {
    const date = new Date(at);
    return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}.${String(date.getMilliseconds()).padStart(3, "0")}`;
};

/** 23/12/2026 14:32:10, no fuso do aparelho. */
export const dateText = (at: number): string => {
    const date = new Date(at);
    return `${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()} ${clockText(at).slice(0, 8)}`;
};

export const durationText = (ms: number): string => {
    const seconds = Math.round(ms / 1000);
    if (seconds < 60) return `${seconds} s`;
    const minutes = Math.floor(seconds / 60);
    return minutes < 60 ? `${minutes} min ${seconds % 60} s` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

/** O valor inteiro, para ler: objeto em JSON com uma linha por campo. */
const valueText = (value: unknown): string => {
    if (value === null) return "—";
    if (typeof value === "string") return value || "(vazio)";
    if (typeof value === "boolean") return value ? "sim" : "não";
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? "—" : dateText(value.getTime());
    if (typeof value !== "object" || value instanceof Error) return toText(value);
    try {
        return Object.keys(value).length === 0 ? "(vazio)" : json(value, false);
    } catch {
        return toText(value);
    }
};

/** Os dados de uma seção em linhas. O que é `undefined` não entra. */
export const toRows = (data: Record<string, unknown>): DebugRow[] =>
    Object.entries(data)
        .filter(([, value]) => value !== undefined)
        .map(([label, value]) => ({label, value: redact(valueText(value))}));

/**
 * O que vem de fora da lib (AsyncStorage, dados do app): o texto que é JSON vira objeto, e o campo com nome de segredo não
 * mostra o valor.
 */
export const readable = (data: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(
        Object.entries(data).map(([name, value]) => {
            if (isSecret(name, value)) return [name, HIDDEN];
            if (typeof value !== "string") return [name, value];
            try {
                const parsed: unknown = JSON.parse(value);
                if (typeof parsed === "object" && parsed !== null) return [name, parsed];
            } catch {}
            return [name, value];
        }),
    );

const KIND_NAMES: Record<DebugLine["kind"], string> = {
    app: "APP",
    log: "LOG",
    warn: "AVISO",
    error: "ERRO",
    event: "EVENTO",
    net: "REDE",
    ad: "ANÚNCIO",
};

export const kindName = (kind: DebugLine["kind"]): string => KIND_NAMES[kind];

const RULE = "=".repeat(72);

/** Tudo num texto só: os dados primeiro e, no fim, o log do mais antigo para o mais novo. */
export const reportText = (title: string, at: number, sections: DebugSectionRows[], lines: readonly DebugLine[]): string => {
    const parts = [`DEBUG · ${title}`, `Gerado em ${dateText(at)}`];
    for (const section of sections) {
        parts.push("", RULE, section.title.toUpperCase(), RULE);
        for (const {label, value} of section.rows) parts.push(value.includes("\n") ? `${label}:\n${value}` : `${label}: ${value}`);
    }
    parts.push("", RULE, `LOG (${lines.length} linhas)`, RULE);
    for (const line of lines) parts.push(`${clockText(line.at)} ${kindName(line.kind).padEnd(7)} ${line.text}`);
    return `${parts.join("\n")}\n`;
};

/** guia-pe-de-meia-1.1.0-10-20261223-1432.txt */
export const reportFileName = (app: string, version: string, build: string, at: number): string => {
    const date = new Date(at);
    const day = `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}`;
    const slug = (text: string) =>
        text
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^A-Za-z0-9.]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .toLowerCase();
    return `${["debug", slug(app), slug(version), slug(build), day].filter(Boolean).join("-")}.txt`;
};
