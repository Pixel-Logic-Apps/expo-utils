import AsyncStorage from "@react-native-async-storage/async-storage";
import {HotUpdater} from "@hot-updater/react-native";
import {expoUtilsLog, expoUtilsWarn} from "./Utils";

// OTA do Hot Updater nas DUAS gerações, com a mesma chamada (`initHotUpdater`):
//
//   v0 (0.35/0.36)  métodos estáticos: `HotUpdater.init({baseURL})` não devolve nada e o
//                   `HotUpdater.checkForUpdate` existe. Servidor v0: URL terminada em `/api/check-update`.
//   v1 (1.1.3+)     o `HotUpdater` só tem `init`, que DEVOLVE a instância; checkForUpdate, getBundleId e
//                   reload ficam nela. Servidor v1 novo (outro Worker): `baseURL` é a raiz dele e a chave de
//                   cliente vai no `x-api-key`. Um não fala com o servidor do outro (guia "Move from v0 to v1").
//
// `any` de propósito: o tsc do app confere este arquivo contra o @hot-updater/react-native que o APP tem,
// e os tipos das duas gerações não são compatíveis entre si.
const HU: any = HotUpdater;

export type HotUpdaterGeneration = 0 | 1;

export interface InitHotUpdaterOptions {
    /** Chave de cliente do servidor v1 (`x-api-key`), a `HOT_UPDATER_API_KEY` do `hot-updater init`. O v0 ignora. */
    apiKey?: string;
    /**
     * Esperado antes de reiniciar num OTA forçado. O Utils passa a busca do Remote Config que saiu junto com a checagem:
     * reiniciar com ela em voo podia abrir o JS novo com a config velha (no iOS o setter do Remote Config do JS novo
     * cancela o fetch em voo). Sem timer novo: a busca tem o teto dela.
     */
    beforeReload?: () => Promise<unknown>;
}

const V0_CHECK_PATH = "/api/check-update";

let instance: any = null; // v1: a instância em uso (criada aqui ou passada pelo app)
let v0Ready = false; // v0: HotUpdater.init já rodou nesta sessão
let runningBundleId: string | null = null;

/** Geração do @hot-updater/react-native instalado: 0 quando o `checkForUpdate` é estático, senão 1. */
export function hotUpdaterGeneration(): HotUpdaterGeneration {
    return typeof HU?.checkForUpdate === "function" ? 0 : 1;
}

/**
 * O que chama o Hot Updater: no v0 o próprio `HotUpdater` (métodos estáticos); no v1 a instância do
 * `initHotUpdater` (`null` antes dele, e sempre em `__DEV__`, onde o init não roda).
 */
export function getHotUpdater(): any {
    return hotUpdaterGeneration() === 0 ? HU : instance;
}

/**
 * Id do pacote que está RODANDO nesta sessão, lido no `initHotUpdater` antes de qualquer download. No v1 o
 * `getBundleId()` passa a devolver o pacote baixado assim que o download termina, antes de reiniciar.
 * `null` sem o init (inclusive em `__DEV__`).
 */
export function getRunningBundleId(): string | null {
    return runningBundleId;
}

function readBundleId(source: any): string | null {
    try {
        const id = source?.getBundleId?.();
        return typeof id === "string" && id ? id : null;
    } catch {
        return null;
    }
}

/** Motivo para não ligar o v1 com esta URL/chave, ou null se estiver tudo certo. */
function v1ConfigProblem(baseURL: string, apiKey?: string): string | null {
    if (baseURL.includes(V0_CHECK_PATH)) {
        return `URL de servidor v0 (${V0_CHECK_PATH}) com o Hot Updater v1 instalado: o v1 usa a raiz do Worker v1, que é outro servidor`;
    }
    const key = typeof apiKey === "string" ? apiKey.trim() : "";
    if (!key || /^YOUR[_-]/i.test(key)) {
        return "Hot Updater v1 sem a chave de cliente (AppStrings.hotUpdaterApiKey / {apiKey})";
    }
    return null;
}

const MESSAGES_KEY = "@expo_utils_ota_messages";
const MAX_MESSAGES = 10;

const readMessages = async (): Promise<Record<string, string>> => JSON.parse((await AsyncStorage.getItem(MESSAGES_KEY)) || "{}");

/**
 * O texto do deploy (`-m`) só vem quando o servidor oferece o pacote. Guardado, a tela de debug mostra o do pacote que está
 * rodando, também depois de o servidor passar a oferecer outro.
 */
async function keepMessage(id?: string, message?: string | null): Promise<void> {
    if (!id || !message) return;
    const last = Object.entries({...(await readMessages()), [id]: message}).slice(-MAX_MESSAGES);
    await AsyncStorage.setItem(MESSAGES_KEY, JSON.stringify(Object.fromEntries(last)));
}

/** Uso interno (utils/debug-report.ts): a mensagem do deploy de um pacote que o servidor já ofereceu a este aparelho. */
export const readOtaMessage = async (id: string): Promise<string | null> => (await readMessages())[id] ?? null;

async function checkAndApply(updater: any, beforeReload?: () => Promise<unknown>): Promise<void> {
    const update = await updater.checkForUpdate({updateStrategy: "appVersion"});
    if (!update) return;
    expoUtilsLog("[expo-utils] OTA:", update.status ?? "UPDATE", update.id ?? "", update.transitionKind ?? "", update.message ?? "");
    keepMessage(update.id, update.message).catch(() => {});
    // USE_BUILTIN (v1): o updateBundle() apaga na hora os pacotes baixados e o app volta ao embutido no
    // próximo início; no boot isso é aceitável.
    const download = Promise.resolve(update.updateBundle());
    // Sem shouldForceUpdate o pacote só vale na próxima abertura, então baixa com o app já aberto. O layout espera esta
    // função antes da 1ª tela, e o download não tem limite de tempo: com internet ruim a pessoa ficava no splash até o fim.
    if (!update.shouldForceUpdate) {
        download.catch((e) => expoUtilsWarn("initHotUpdater:", e));
        return;
    }
    if ((await download) !== false) {
        await beforeReload?.().catch(() => {});
        await updater.reload();
    }
}

/**
 * Confere e baixa o OTA do Hot Updater (estratégia `appVersion`). Com `shouldForceUpdate`, espera o download e reinicia;
 * sem ele, responde assim que a checagem termina, o download segue com o app aberto e vale na próxima abertura.
 *
 * `target`: a URL do servidor (v0: `…/api/check-update`; v1: a raiz do Worker v1, com `{apiKey}`) ou, no
 * v1, a instância que o app já criou com `HotUpdater.init` (a lib usa essa e não cria outra). Nunca lança:
 * erro vira `expoUtilsWarn`. No v1, URL de servidor v0 ou chave ausente também viram aviso e o OTA não roda.
 * No-op em `__DEV__`: o bundle vem do Metro, e um OTA baixado em dev carregaria no lugar do embutido no
 * próximo cold launch (o isolation_key não muda num rebuild da mesma versão).
 */
export async function initHotUpdater(target?: string | object | null, options: InitHotUpdaterOptions = {}): Promise<void> {
    if (typeof __DEV__ !== "undefined" && __DEV__) return;
    if (!target) return;
    try {
        if (hotUpdaterGeneration() === 0) {
            if (typeof target !== "string") {
                expoUtilsWarn("initHotUpdater: o Hot Updater instalado é o v0, que não tem instância — passe a URL do servidor.");
                return;
            }
            if (!v0Ready) {
                HU.init({baseURL: target});
                v0Ready = true;
                runningBundleId = readBundleId(HU);
            }
            await checkAndApply(HU, options.beforeReload);
            return;
        }

        let updater = typeof target === "string" ? instance : target;
        if (!updater && typeof target === "string") {
            const problem = v1ConfigProblem(target, options.apiKey);
            if (problem) {
                expoUtilsWarn(`initHotUpdater: ${problem}. OTA desligado.`);
                return;
            }
            updater = HU.init({
                baseURL: target,
                requestHeaders: {"x-api-key": options.apiKey!.trim()},
                onError: (error: unknown) => expoUtilsWarn("initHotUpdater:", error),
            });
        }
        if (updater !== instance) {
            instance = updater;
            runningBundleId = readBundleId(updater);
        }
        await checkAndApply(updater, options.beforeReload);
    } catch (e) {
        expoUtilsWarn("initHotUpdater:", e);
    }
}
