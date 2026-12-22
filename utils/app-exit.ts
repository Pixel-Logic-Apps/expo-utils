// Saiu do app sozinha ou foi o app que a levou para fora? Link, loja, e-mail e ajustes do celular abrem outro app, e a volta
// deles não é "entrar no app" de novo (o convite das notificações, utils/push-prompt.ts, aparece a cada entrada).
//
// Módulo-folha (só o react-native). O Linking só é trocado quando alguém pede (watchLinking): app que não usa o convite a cada
// entrada fica com ele intocado.
import {AppState, Linking} from "react-native";
import {isOwnTaskRunning} from "./fullscreen-guard";

/** O outro app abre logo depois do toque. */
const SOON_AFTER_MS = 5000;

let watching = false;
let linkingWatched = false;
let askedAt = 0;
let active = true;
let throughApp = false;

type Open = (...args: unknown[]) => Promise<void>;

/** O app vai abrir outro app agora. O Linking já avisa sozinho; é para o que sai por outro caminho. */
export const noteAppExit = (): void => {
    askedAt = Date.now();
};

/** Repara quando o próprio app abre um link, os ajustes ou outro app. */
export const watchLinking = (): void => {
    if (linkingWatched) return;
    linkingWatched = true;
    const linking = Linking as unknown as Record<string, Open | undefined>;
    // O Linking é um objeto só: o expo-linking, a lib e o app chamam o mesmo.
    for (const name of ["openURL", "openSettings", "sendIntent"]) {
        const open = linking[name];
        if (typeof open !== "function") continue;
        linking[name] = (...args) => {
            noteAppExit();
            return open.apply(Linking, args);
        };
    }
};

/** Chamar antes de registrar quem usa o `leftThroughApp`: os ouvintes do AppState rodam na ordem de chegada. */
export const watchAppExit = (): void => {
    if (watching) return;
    watching = true;
    // Decidido quando o app deixa de estar ativo: com o "Abrir com" na tela ou o navegador lento, ele só some bem depois do
    // toque.
    AppState.addEventListener("change", (state) => {
        if (active && state !== "active") {
            throughApp = isOwnTaskRunning() || Date.now() - askedAt < SOON_AFTER_MS;
            askedAt = 0;
        }
        active = state === "active";
    });
};

/** Chamada na saída: foi o próprio app que levou a pessoa para fora. */
export const leftThroughApp = (): boolean => throughApp;
