// A permissão de notificação neste aparelho: ligada, dá para pedir ou só pelos ajustes. No Android 13 em diante o sistema não
// diz, sem pedir, se ainda mostra a pergunta, então a lib guarda o que aconteceu no último pedido. Módulo-folha: o Utils.ts
// (que faz o pedido) anota aqui a resposta, e o convite (utils/push-prompt.ts) lê.
import AsyncStorage from "@react-native-async-storage/async-storage";
import {getApp} from "@react-native-firebase/app";
import {getMessaging, hasPermission} from "@react-native-firebase/messaging";
import {PermissionsAndroid, Platform} from "react-native";
import {setUtilsUserProperty} from "./analytics";
import {TIMED_OUT, withTimeout} from "./permission-gate";

/**
 * `granted`: ligada. `can_ask`: desligada, e o sistema ainda pergunta. `blocked`: desligada, e só a pessoa liga, nos ajustes
 * (Android: 2 recusas, ou antes do 13; iPhone: 1 recusa).
 */
export type PushPermission = "granted" | "can_ask" | "blocked";

/**
 * O que fica guardado. Além da situação, no Android 13 em diante: `refused` é uma recusa (ele ainda pergunta mais uma vez);
 * `unanswered`, a pergunta fechada sem escolher ou um aparelho lento que já não pergunta.
 */
type Stored = PushPermission | "refused" | "unanswered";

const KEY = "@expo_utils_push_permission";

/** Android, só quando a lib não sabe das recusas de antes: resposta mais rápida que isto, a pergunta nem apareceu. */
const NO_DIALOG_MS = 1500;

/** A leitura do Firebase às vezes não volta: no iPhone por conta do sistema, no Android antigo atrás do token sem internet. */
const READ_LIMIT_MS = 3000;

/** Android 13 em diante: a notificação é uma permissão, e o sistema pergunta. Antes, só os ajustes desligam e ligam. */
export const androidAsksForPush = (): boolean => Platform.OS === "android" && Number(Platform.Version) >= 33;

const readStored = async (): Promise<Stored | null> => {
    try {
        return (await AsyncStorage.getItem(KEY)) as Stored | null;
    } catch {
        return null;
    }
};

const store = async (value: Stored): Promise<void> => {
    const known = value === "refused" || value === "unanswered" ? "can_ask" : value;
    setUtilsUserProperty("push_status", known);
    try {
        await AsyncStorage.setItem(KEY, value);
    } catch {}
};

/** AuthorizationStatus do RNFB: -1 ainda não perguntou (só no iPhone), 0 desligada, 1 ou mais ligada. */
const fromFirebase = (status: number): PushPermission => (status > 0 ? "granted" : status < 0 ? "can_ask" : "blocked");

/** `note`: guarda o que mudou desde a última leitura. */
async function readPermission(note: (value: Stored) => Promise<void>): Promise<PushPermission | null> {
    const last = await readStored();
    try {
        if (androidAsksForPush()) {
            // A permissão é a chave do app nos ajustes. O Firebase responderia o mesmo, mas na fila do token, que espera a internet.
            if (!(await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS))) {
                // Desligada nos ajustes depois de ligada: o sistema volta a perguntar.
                if (last === null || last === "granted") await note("can_ask");
                return last === "blocked" ? "blocked" : "can_ask";
            }
            if (last !== "granted") await note("granted");
            return "granted";
        }
        const status = await withTimeout(Promise.resolve(hasPermission(getMessaging(getApp()))), READ_LIMIT_MS);
        if (status !== TIMED_OUT) {
            const permission = fromFirebase(Number(status));
            if (last !== permission) await note(permission);
            return permission;
        }
    } catch {}
    if (last === "granted" || last === "can_ask" || last === "blocked") return last;
    // No iPhone, pedir sem saber não atrapalha: já respondido, o alerta não aparece.
    return Platform.OS === "ios" ? "can_ask" : null;
}

/** Lê a permissão sem pedir nada. `null`: não deu para ler (só antes do Android 13). Nunca lança nem fica pendurada. */
export async function getPushPermission(): Promise<PushPermission | null> {
    return readPermission(store);
}

/** Uso interno (utils/debug-report.ts): a mesma leitura, sem guardar nem contar ao Analytics o que mudou. */
export const peekPushPermission = (): Promise<PushPermission | null> => readPermission(async () => {});

/**
 * O que um pedido ao sistema devolveu, em quanto tempo, e se o app saiu de `active` durante ele. `before`: a permissão lida
 * junto com o pedido, antes da resposta.
 */
export type PushAnswer = {status: string; ms: number; left: boolean; before: Promise<PushPermission | null>};

export const isPushGranted = (status: string): boolean => status === "granted" || status === "provisional" || status === "ephemeral";

/** Uso interno (Utils.ts): anota a resposta de um pedido ao sistema e diz se a pergunta apareceu. */
export async function notePushAnswer({status, ms, left, before}: PushAnswer): Promise<{asked: boolean}> {
    const was = await before;
    if (isPushGranted(status)) {
        if (was !== "granted") await store("granted");
        // Antes do Android 13 não há pergunta; no iPhone, só para quem nunca respondeu.
        return {asked: Platform.OS === "android" ? androidAsksForPush() && was !== "granted" : was === "can_ask"};
    }
    if (Platform.OS !== "android") {
        if (status === "denied") await store("blocked");
        return {asked: status === "denied" && was === "can_ask"};
    }
    if (!androidAsksForPush()) return {asked: false};
    const quick = ms < NO_DIALOG_MS;
    if (status === "denied") {
        // Na hora e sem o app sair da frente: o sistema cancelou o pedido (outro na frente). Não é recusa.
        const asked = !quick || left;
        if (asked) await store("refused");
        return {asked};
    }
    if (status !== "never_ask_again") return {asked: false};
    // "never_ask_again" vem na 2ª recusa, com a pergunta na tela, e daí em diante sem pergunta. Também vem quando a pessoa
    // fecha a 1ª pergunta sem escolher, e aí ele ainda pergunta: na dúvida, o próximo toque sem resposta leva aos ajustes.
    const last = await readStored();
    const asked = last === "refused" || (!quick && last !== "blocked" && last !== "unanswered");
    await store(asked && last !== "refused" ? "unanswered" : "blocked");
    return {asked};
}
