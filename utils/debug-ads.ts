// O que aconteceu com os anúncios nesta sessão, para a tela de debug: uma linha por evento e a conta de cada bloco. Só anota.
// Não pede, não atrasa e não muda anúncio nenhum.
import {debugLog} from "./debug-log";

interface AdapterResponse {
    adSourceName?: string | null;
    adapterClassName?: string | null;
    latencyMillis?: number;
    adError?: {code?: number | string; message?: string} | null;
}

interface AdResponse {
    loadedAdapterResponse?: AdapterResponse | null;
    adapterResponses?: AdapterResponse[] | null;
}

/** O evento como o react-native-google-mobile-ads entrega: o tipo e, conforme ele, o erro ou os dados. */
export interface AdNote {
    /** loaded, error, opened, impression, clicked, paid, closed… */
    type: string;
    error?: unknown;
    data?: unknown;
}

export interface AdStats {
    format: string;
    unitId: string;
    loaded: number;
    failed: number;
    shown: number;
    clicked: number;
    revenue: number;
    currency?: string;
    lastSource?: string;
    lastError?: string;
}

const stats = new Map<string, AdStats>();

const statsOf = (format: string, unitId: string): AdStats => {
    const key = `${format} ${unitId}`;
    let found = stats.get(key);
    if (!found) stats.set(key, (found = {format, unitId, loaded: 0, failed: 0, shown: 0, clicked: 0, revenue: 0}));
    return found;
};

export const getAdStats = (): AdStats[] => [...stats.values()];

type Payload = {responseInfo?: AdResponse; responseInfoJson?: string; value?: number; currency?: string; code?: string; reason?: string; message?: string};

/** O SDK manda a resposta como objeto ou como texto. */
const responseOf = (payload?: Payload | null): AdResponse | null => {
    if (payload?.responseInfo) return payload.responseInfo;
    try {
        return payload?.responseInfoJson ? JSON.parse(payload.responseInfoJson) : null;
    } catch {
        return null;
    }
};

const sourceName = (row?: AdapterResponse | null): string | undefined => row?.adSourceName || row?.adapterClassName || undefined;

/** Cada rede que respondeu, na ordem: "Rede A: No fill. (3) em 210 ms · Rede B: ok em 640 ms". */
const waterfallText = (response: AdResponse | null): string =>
    (response?.adapterResponses ?? [])
        .map((row) => {
            const result = row.adError ? `${row.adError.message ?? "erro"} (${row.adError.code ?? "?"})` : "ok";
            return `${sourceName(row) ?? "rede"}: ${result}${typeof row.latencyMillis === "number" ? ` em ${row.latencyMillis} ms` : ""}`;
        })
        .join(" · ");

const NAMES: Record<string, string> = {
    loaded: "carregou",
    rewarded_loaded: "carregou",
    error: "falhou",
    opened: "abriu na tela",
    impression: "apareceu",
    clicked: "tocaram nele",
    closed: "fechou",
    rewarded_earned_reward: "deu a recompensa",
};

/** O bloco sem a conta: "…/2833062418". */
export const shortUnit = (unitId: string): string => (unitId.includes("/") ? `…${unitId.slice(unitId.lastIndexOf("/"))}` : unitId);

/**
 * Anota um evento de anúncio na tela de debug. A lib já anota os dela e os de tela cheia e nativos do app; é para o app que usa
 * o `BannerAd` do react-native-google-mobile-ads direto. Nunca lança.
 *
 * @example <BannerAd unitId={id} onAdLoaded={(data) => noteAd("banner", id, {type: "loaded", data})} … />
 */
export function noteAd(format: string, unitId: string | undefined, {type, error, data}: AdNote): void {
    try {
        const unit = unitId ?? "sem bloco";
        const entry = statsOf(format, unit);
        const payload = (error ?? data) as Payload | undefined;
        const response = responseOf(payload);
        let detail = waterfallText(response);
        if (type === "loaded" || type === "rewarded_loaded") {
            entry.loaded += 1;
            entry.lastSource = sourceName(response?.loadedAdapterResponse) ?? entry.lastSource;
        } else if (type === "error") {
            entry.failed += 1;
            entry.lastError = [payload?.reason ?? payload?.code, payload?.message].filter(Boolean).join(": ") || "sem motivo";
            detail = [entry.lastError, detail].filter(Boolean).join(" · ");
        } else if (type === "impression") entry.shown += 1;
        else if (type === "clicked") entry.clicked += 1;
        else if (type === "paid" && typeof payload?.value === "number") {
            entry.revenue += payload.value;
            entry.currency = payload.currency ?? entry.currency;
            detail = `${payload.value.toFixed(6)} ${payload.currency ?? ""}`.trim();
        }
        debugLog("ad", `${format} ${shortUnit(unit)} ${type === "paid" ? "rendeu" : (NAMES[type] ?? type)}${detail ? ` · ${detail}` : ""}`);
    } catch {}
}

/** A conta de um bloco nesta sessão, em uma linha. */
export const statsText = (entry: AdStats): string =>
    [
        `carregou ${entry.loaded}`,
        `falhou ${entry.failed}`,
        `apareceu ${entry.shown}`,
        entry.clicked > 0 && `toques ${entry.clicked}`,
        entry.revenue > 0 && `rendeu ${entry.revenue.toFixed(6)} ${entry.currency ?? ""}`.trim(),
        entry.lastSource && `última rede ${entry.lastSource}`,
        entry.lastError && `último erro ${entry.lastError}`,
    ]
        .filter(Boolean)
        .join(" · ");
