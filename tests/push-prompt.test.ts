// O convite das notificações de ponta a ponta (utils/push-prompt.ts com push-status, app-exit, fullscreen-guard, permission-gate
// e o registro no Analytics de verdade): quando ele aparece sozinho, o que cada saída faz, o que o botão mostra (o diálogo do
// sistema ou os ajustes) e o que vai para o Analytics. O sistema, o Firebase e o desenho são de mentira; cada teste abre o app
// do zero, com relógio próprio.
import {describe, expect, test} from "bun:test";
import {Clock, flush, freshModules} from "./helpers/fresh-modules";

type Status = "granted" | "denied" | "never_ask_again";

interface Options {
    os?: "android" | "ios";
    version?: number | string;
    remote?: Record<string, any>;
    app?: Record<string, any>;
    /** Android 13 em diante: a permissão está ligada. */
    on?: boolean;
    /** hasPermission do Firebase: -1, 0, 1, ou "hang" (não volta). */
    firebase?: number | "hang";
    /** O que o sistema responde a cada pedido, e em quanto tempo. */
    answers?: Status[];
    answerMs?: number;
    /** O sistema mostra o diálogo (o app sai da frente no Android). */
    dialog?: boolean;
    storage?: Record<string, string>;
    /** react-native-applifecycle instalado (Android). */
    lifecycle?: boolean;
    /** A vez da notificação na abertura já chegou. */
    turn?: boolean;
    /** O diálogo do sistema da abertura (`native`) foi respondido: ele apareceu? Padrão: nem saiu. */
    openingPush?: Promise<boolean>;
    host?: boolean;
    settingsOpen?: boolean;
    /** Quanto a leitura da permissão demora. */
    readMs?: number;
    /** O `dialog-text` do iPhone: quem desenha é o alerta do sistema. */
    systemAlert?: boolean;
}

function openApp({
    os = "android",
    version = os === "android" ? 36 : "27.2",
    remote = {type: "bottomsheet"},
    app: appDefaults,
    on = false,
    firebase = on ? 1 : os === "ios" ? -1 : 0,
    answers = ["denied"],
    answerMs = 3000,
    dialog = true,
    storage = {},
    lifecycle = true,
    turn = true,
    openingPush = Promise.resolve(false),
    host = true,
    settingsOpen = true,
    readMs = 0,
    systemAlert = false,
}: Options = {}) {
    const clock = new Clock();
    const disk = new Map(Object.entries(storage));
    // `appOpen`: na tela ou carregando; `appOpenUp`: já aberto por cima do app. `opening`: o formulário do UMP ou o ATT.
    const state = {on, firebase, appOpen: false, appOpenUp: false, native: false, retention: false, opening: false};
    const events: {name: string; params: any}[] = [];
    const properties: Record<string, unknown> = {};
    const settings: string[] = [];
    const prefetched: string[] = [];
    const system = {asked: 0, direct: 0, onReturn: () => {}};

    const appListeners = new Set<(next: string) => void>();
    const AppState = {
        currentState: "active",
        addEventListener: (_: string, listener: (next: string) => void) => {
            appListeners.add(listener);
            return {remove: () => appListeners.delete(listener)};
        },
    };
    const setState = (next: string) => {
        if (AppState.currentState === next) return;
        AppState.currentState = next;
        for (const listener of [...appListeners]) listener(next);
    };
    const processListeners: ((event: unknown) => void)[] = [];
    const process = (type: string) => processListeners.forEach((listener) => listener({type}));

    const goSettings = async (where: string) => {
        settings.push(where);
        if (!settingsOpen) return;
        clock.setTimeout(() => leave(), 100);
        clock.setTimeout(() => {
            system.onReturn();
            back();
        }, 4000);
    };
    const Linking: Record<string, any> = {
        openURL: async (url: string) => (url.startsWith("app-settings") ? goSettings(url) : undefined),
        openSettings: async () => goSettings("app"),
        sendIntent: async (action: string, extras: {value: string}[]) => goSettings(`${action} ${extras[0].value}`),
    };

    let refused = 0;
    const ask = async (): Promise<Status> => {
        const status = answers[Math.min(system.asked, answers.length - 1)];
        // Depois de 2 recusas o Android responde na hora, sem mostrar nada.
        const silent = !dialog || (os === "android" && refused >= 2);
        system.asked += 1;
        // "never_ask_again" sem recusa antes: a pessoa fechou a pergunta sem escolher, e isso não conta.
        if (status === "denied" || (status === "never_ask_again" && refused > 0)) refused += 1;
        if (!silent) setState(os === "android" ? "background" : "inactive");
        await new Promise<void>((resolve) => clock.setTimeout(resolve, silent ? Math.min(answerMs, 5) : answerMs));
        if (status === "granted") {
            state.on = true;
            state.firebase = 1;
        } else if (os === "ios") state.firebase = 0;
        if (!silent) setState("active");
        return status;
    };

    const globals: {remoteConfigUtils?: any} = {remoteConfigUtils: {push_prompt: remote}};
    const load = freshModules(
        {
            "@react-native-async-storage/async-storage": {
                __esModule: true,
                default: {getItem: async (key: string) => disk.get(key) ?? null, setItem: async (key: string, value: string) => void disk.set(key, value)},
            },
            "@react-native-firebase/app": {getApp: () => ({})},
            "@react-native-firebase/messaging": {
                getMessaging: () => ({}),
                hasPermission: () => (state.firebase === "hang" ? new Promise(() => {}) : Promise.resolve(state.firebase)),
            },
            "expo-application": {applicationId: "br.app", applicationName: "Meu App"},
            "react-native": {
                AppState,
                Linking,
                Image: {prefetch: async (url: string) => void prefetched.push(url)},
                Platform: {OS: os, Version: version},
                PermissionsAndroid: {
                    PERMISSIONS: {POST_NOTIFICATIONS: "n"},
                    check: async () => {
                        if (readMs) await new Promise<void>((resolve) => clock.setTimeout(resolve, readMs));
                        return state.on;
                    },
                    request: ask,
                },
                NativeModules: lifecycle && os === "android" ? {ReactNativeAppLifecycle: {}} : {},
                NativeEventEmitter: class {
                    addListener(_: string, listener: (event: unknown) => void) {
                        processListeners.push(listener);
                        listener({type: "ON_START"}); // o ProcessLifecycleOwner reenvia o estado a quem assina
                    }
                },
            },
            "./analytics": {
                logUtilsEvent: (name: string, params: any) => void events.push({name, params: JSON.parse(JSON.stringify(params))}),
                setUtilsUserProperty: (name: string, value: unknown) => void (properties[name] = value),
            },
            "./appopen-ads": {isAppOpenOnScreen: () => state.appOpen, isAppOpenUp: () => state.appOpenUp},
            "./native-alert": {isNativeAlertOpen: () => state.native},
            "./retention-events": {RetentionEvents: {isVisible: () => state.retention}},
            "./Utils": {
                __esModule: true,
                default: {
                    requestPushPermission: async () => {
                        system.direct += 1;
                        return ask();
                    },
                },
                askPushFromPrompt: async () => {
                    const from = clock.now;
                    const endTask = load("fullscreen-guard").beginOwnTask();
                    const {getPushPermission, notePushAnswer} = load("push-status");
                    const before = getPushPermission();
                    const status = await ask();
                    endTask();
                    const ms = clock.now - from;
                    // iOS 27: o alerta não tira o app de `active`.
                    const {asked} = await notePushAnswer({status, ms, left: dialog && os === "android", before});
                    return {granted: status === "granted", asked, ms};
                },
                expoUtilsLog: () => {},
                expoUtilsWarn: () => {},
                isOpeningDialogAhead: () => state.opening,
                whenOpeningPushAnswered: () => openingPush,
            },
        },
        clock,
        globals,
    );
    const prompt = load("push-prompt");
    const config = load("push-prompt-config");
    const guard = load("fullscreen-guard");
    if (appDefaults) prompt.setPushPromptDefaults(appDefaults);

    // O desenho: mostra o que o slot recebe e sai em 200 ms, como na tela.
    const shown: {at: number; origin: string; state: string}[] = [];
    let current: any = null;
    const draw = () => {
        const request = prompt.pushPromptFor("slot");
        if (request && request !== current && !request.shownAt) shown.push({at: clock.now, origin: request.origin, state: request.permission});
        current = request;
        if (request) prompt.pushPromptShown(request, systemAlert);
    };
    const mount = () => {
        const stop = prompt.subscribePushPrompt(draw);
        const removeHost = prompt.addPushPromptHost("slot");
        draw();
        return () => {
            stop();
            removeHost();
            current = null;
        };
    };
    const press = async (exit: string, source?: string) => {
        const request = current;
        const left = prompt.leavePushPrompt(request, exit, source);
        if (left) clock.setTimeout(() => prompt.pushPromptGone(request), 200);
        await clock.advance(250);
        return left;
    };

    const leave = () => {
        if (os === "ios") setState("inactive");
        setState("background");
        process("ON_STOP");
    };
    const back = () => {
        process("ON_START");
        setState("active");
    };
    /** Sai do app, fica `ms` fora e volta. */
    const trip = async (ms = 10_000) => {
        leave();
        await clock.advance(ms);
        back();
        await flush();
    };
    if (turn) config.reachPushPromptTurn();
    const start = clock.now;
    const unmount = host ? mount() : () => {};
    return {
        prompt, config, guard, clock, state, globals, system, settings, prefetched, events, properties, disk, shown, press, leave, back, trip, setState, mount, unmount, start, Linking,
        lib: load,
        /** O ouvinte de um app, registrado antes do da lib. */
        onState: (listener: (state: string) => void) => {
            const others = [...appListeners];
            appListeners.clear();
            for (const each of [listener, ...others]) appListeners.add(each);
        },
        request: () => current,
        history: () => JSON.parse(disk.get("@expo_utils_push_prompt") ?? "null"),
        logged: (name: string) => events.filter((event) => event.name === `push_prompt_${name}`).map((event) => event.params),
    };
}

/** Até o convite da abertura aparecer sem nada no caminho (o splash sumindo). */
const OPENING_MS = 700;
const NOTIFICATIONS = "android.settings.APP_NOTIFICATION_SETTINGS br.app";

describe("na abertura", () => {
    test("native (o padrão): nada da lib aparece, e quem espera não fica preso", async () => {
        for (const remote of [null as any, {}, {type: "native"}, {show_on: "entry"}]) {
            const app = openApp({remote});
            await app.clock.advance(5000);
            expect(app.shown).toEqual([]);
            expect(app.prompt.isPushPromptPending()).toBe(false);
            await app.prompt.whenPushPromptSettled();
            await app.trip();
            await app.clock.advance(5000);
            expect(app.shown).toEqual([]);
            expect(app.system.asked).toBe(0);
        }
    });

    test("native: o que vem depois espera a resposta ao diálogo do sistema, no máximo 3 min com o app ativo", async () => {
        let answered: (asked: boolean) => void = () => {};
        const app = openApp({remote: {type: "native"}, openingPush: new Promise((resolve) => (answered = resolve))});
        await app.clock.advance(100_000);
        expect(app.prompt.isPushPromptPending()).toBe(true);
        answered(true);
        await app.clock.advance(1);
        expect(app.prompt.isPushPromptPending()).toBe(false);
        expect(app.shown).toEqual([]);

        const stuck = openApp({remote: {type: "native"}, openingPush: new Promise(() => {})});
        await stuck.clock.advance(181_000);
        expect(stuck.prompt.isPushPromptPending()).toBe(false);
    });

    test("o Remote Config só chegou depois da primeira tela: o convite dele ainda abre", async () => {
        const late = async (asked: boolean) => {
            let answered: (asked: boolean) => void = () => {};
            const app = openApp({remote: {}, openingPush: new Promise((resolve) => (answered = resolve))});
            await app.clock.advance(5000);
            expect(app.shown).toEqual([]);
            app.globals.remoteConfigUtils = {push_prompt: {type: "bottomsheet"}};
            answered(asked);
            await app.clock.advance(OPENING_MS);
            return app;
        };
        expect((await late(false)).shown.length).toBe(1);
        // O sistema chegou a perguntar: nada logo depois da resposta, só na próxima entrada.
        const app = await late(true);
        expect(app.shown).toEqual([]);
        expect(app.prompt.isPushPromptPending()).toBe(false);
        await app.trip();
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(1);
    });

    test("ligadas: não abre, e o que vem depois não espera nem os diálogos da abertura", async () => {
        const app = openApp({on: true, turn: false});
        await app.clock.advance(0);
        expect(app.prompt.isPushPromptPending()).toBe(false);
        await app.clock.advance(10_000);
        expect(app.shown).toEqual([]);
    });

    test("desligadas: abre depois do splash, e o que vem depois espera fechar", async () => {
        const app = openApp();
        let settled = 0;
        app.prompt.onPushPromptSettled(() => settled++);
        await app.clock.advance(500);
        expect(app.shown).toEqual([]);
        await app.clock.advance(200);
        expect(app.shown.length).toBe(1);
        expect(app.shown[0]).toMatchObject({origin: "open", state: "can_ask"});
        expect(app.prompt.isPushPromptVisible()).toBe(true);
        expect(settled).toBe(0);
        await app.press("not_now");
        expect(settled).toBe(1);
        expect(app.prompt.isPushPromptPending()).toBe(false);
        expect(app.system.asked).toBe(0); // "Agora não" não gasta a pergunta do sistema
    });

    test("espera a vez na ordem da abertura, o formulário aberto e o que o app pediu", async () => {
        let ready = () => {};
        const app = openApp({turn: false, app: {waitFor: () => new Promise<void>((resolve) => (ready = resolve))}});
        await app.clock.advance(10_000);
        expect(app.shown).toEqual([]);
        app.state.opening = true;
        app.config.reachPushPromptTurn();
        await app.clock.advance(10_000);
        expect(app.shown).toEqual([]);
        app.state.opening = false;
        await app.clock.advance(5000);
        expect(app.shown).toEqual([]);
        ready();
        await app.clock.advance(1);
        expect(app.shown.length).toBe(1);
    });

    test("a abertura que para no meio não prende o convite: 30 s com o app ativo", async () => {
        const app = openApp({turn: false});
        await app.clock.advance(29_000);
        expect(app.shown).toEqual([]);
        await app.clock.advance(3000);
        expect(app.shown.length).toBe(1);
    });

    test("diálogo da abertura que não sai da tela: nenhum convite por cima dele, nem quem espera fica preso", async () => {
        for (const os of ["android", "ios"] as const) {
            const app = openApp({os});
            app.state.opening = true;
            await app.clock.advance(170_000);
            expect(app.prompt.isPushPromptPending()).toBe(true);
            await app.clock.advance(15_000);
            expect(app.shown).toEqual([]);
            expect(app.prompt.isPushPromptPending()).toBe(false);
            // Ainda lá na volta ao app: ninguém espera outros 3 min.
            await app.trip();
            await app.clock.advance(1000);
            expect(app.shown).toEqual([]);
            expect(app.prompt.isPushPromptPending()).toBe(false);
            app.state.opening = false;
            await app.trip();
            await app.clock.advance(1000);
            expect(app.shown.length).toBe(1);
            // Respondido, o próximo diálogo volta a ter o tempo dele (o ATT que o iOS deixou para a volta).
            await app.press("not_now");
            app.state.opening = true;
            await app.trip();
            await app.clock.advance(10_000);
            expect(app.shown.length).toBe(1);
            app.state.opening = false;
            await app.clock.advance(1000);
            expect(app.shown.length).toBe(2);
        }
    });

    test("waitFor que rejeita: segue; que não termina: segue em 30 s", async () => {
        const app = openApp({app: {waitFor: () => Promise.reject(new Error("x"))}});
        await app.clock.advance(OPENING_MS);
        expect(app.shown.length).toBe(1);

        const stuck = openApp({app: {waitFor: () => new Promise(() => {})}});
        await stuck.clock.advance(29_000);
        expect(stuck.shown).toEqual([]);
        await stuck.clock.advance(3000);
        expect(stuck.shown.length).toBe(1);
    });

    test("não deu para ler a permissão: não abre e não prende nada", async () => {
        const app = openApp({version: 30, firebase: "hang"});
        await app.clock.advance(4000);
        expect(app.shown).toEqual([]);
        expect(app.prompt.isPushPromptPending()).toBe(false);
    });

    test("show_delay_seconds conta depois da vez dele", async () => {
        const app = openApp({remote: {type: "dialog", show_delay_seconds: 3}});
        await app.clock.advance(OPENING_MS + 2000);
        expect(app.shown).toEqual([]);
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(1);
    });

    test("show_delay_seconds: o promo ou o anúncio que abriu nesse meio-tempo vem antes", async () => {
        for (const os of ["android", "ios"] as const) {
            const app = openApp({os, remote: {type: "dialog", show_delay_seconds: 10}});
            await app.clock.advance(5000);
            app.guard.setOverlayOpen("promo", true);
            await app.clock.advance(20_000);
            expect(app.shown).toEqual([]);
            const close = app.guard.holdAppOpen();
            app.guard.setOverlayOpen("promo", false);
            close();
            await app.clock.advance(500);
            expect(app.shown.length).toBe(1);
        }
        const app = openApp({os: "ios", remote: {type: "dialog", show_delay_seconds: 10}});
        await app.clock.advance(5000);
        const close = app.guard.holdAppOpen();
        await app.clock.advance(20_000);
        expect(app.shown).toEqual([]);
        close();
        await app.clock.advance(500);
        expect(app.shown.length).toBe(1);
    });

    test("ligou enquanto esperava: não abre", async () => {
        const app = openApp({remote: {type: "dialog", show_delay_seconds: 3}});
        await app.clock.advance(1000);
        app.state.on = true;
        await app.clock.advance(5000);
        expect(app.shown).toEqual([]);
        expect(app.prompt.isPushPromptPending()).toBe(false);
    });

    test("a imagem do Remote Config é buscada antes; sem o convite, não", async () => {
        const image_url = "https://x.com/a.png";
        const app = openApp({remote: {type: "dialog", image_url}});
        await app.clock.advance(100);
        expect(app.prefetched).toEqual([image_url]);
        expect(openApp({remote: {type: "dialog", image_url}, on: true}).prefetched).toEqual([]);
    });
});

describe("anúncios: nenhum espera pelo convite", () => {
    test("a tela cheia que veio logo: abre quando ela fecha, por mais que demore", async () => {
        const app = openApp();
        const end = app.guard.beginFullscreenAd();
        await app.clock.advance(3000);
        expect(app.shown).toEqual([]);
        const close = app.guard.holdAppOpen();
        app.setState("background");
        app.clock.paused = true;
        await app.clock.advance(60_000);
        app.clock.paused = false;
        close();
        end();
        app.setState("active");
        await app.clock.advance(300);
        expect(app.shown.length).toBe(1);
    });

    test("anúncio que não carrega: abre no limite de 4 s", async () => {
        const app = openApp();
        app.guard.beginFullscreenAd();
        await app.clock.advance(OPENING_MS + 3500);
        expect(app.shown).toEqual([]);
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(1);
    });

    test("a tela cheia fechou sem avisar: abre 5 s depois da volta (Android)", async () => {
        const app = openApp();
        app.guard.beginFullscreenAd();
        app.guard.holdAppOpen();
        app.setState("background");
        await app.clock.advance(20_000);
        expect(app.shown).toEqual([]);
        app.setState("active");
        await app.clock.advance(4500);
        expect(app.shown).toEqual([]);
        await app.clock.advance(1500);
        expect(app.shown.length).toBe(1);
    });

    test("iPhone: com o anúncio na tela o app segue ativo, e o convite espera", async () => {
        const app = openApp({os: "ios"});
        const close = app.guard.holdAppOpen();
        await app.clock.advance(90_000);
        expect(app.shown).toEqual([]);
        close();
        await app.clock.advance(300);
        expect(app.shown.length).toBe(1);
    });

    test("iPhone: anúncio que passa de 3 min na tela: o convite desta entrada não abre, e o da próxima, sim", async () => {
        const app = openApp({os: "ios"});
        const close = app.guard.holdAppOpen();
        await app.clock.advance(170_000);
        expect(app.prompt.isPushPromptPending()).toBe(true);
        await app.clock.advance(20_000);
        expect(app.shown).toEqual([]);
        expect(app.prompt.isPushPromptPending()).toBe(false);
        close();
        await app.clock.advance(5000);
        expect(app.shown).toEqual([]);
        await app.trip();
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(1);

        // O app open da volta, também.
        const back = openApp({os: "ios"});
        await back.clock.advance(OPENING_MS);
        await back.press("not_now");
        back.state.appOpenUp = true;
        await back.trip();
        await back.clock.advance(400_000);
        expect(back.shown.length).toBe(1);
        expect(back.prompt.isPushPromptPending()).toBe(false);
    });

    test("algo abriu enquanto a permissão era lida (anúncio, ATT, formulário, promo, alerta): o convite não abre por cima", async () => {
        for (const [os, what] of [["ios", "ad"], ["ios", "opening"], ["android", "opening"], ["ios", "promo"], ["android", "native"], ["android", "retention"]] as const) {
            const app = openApp({os, version: os === "ios" ? "27.2" : 36});
            const {getPushPermission} = app.lib("push-status");
            expect(await getPushPermission()).toBe("can_ask");
            let close = () => {};
            // A leitura da permissão é a última coisa antes de abrir: a segunda desta entrada.
            let reads = 0;
            const read = app.system;
            Object.defineProperty(app.state, os === "ios" ? "firebase" : "on", {
                get: () => {
                    reads += 1;
                    if (reads === 1) {
                        if (what === "ad") close = app.guard.holdAppOpen();
                        else if (what === "promo") app.guard.setOverlayOpen("promo", true);
                        else app.state[what] = true;
                    }
                    return os === "ios" ? -1 : false;
                },
                set: () => {},
            });
            await app.clock.advance(20_000);
            expect(read.asked).toBe(0);
            expect(reads).toBeGreaterThan(0);
            expect(app.shown).toEqual([]);
            close();
            app.guard.setOverlayOpen("promo", false);
            Object.assign(app.state, {opening: false, native: false, retention: false});
            await app.clock.advance(1000);
            expect(app.shown.length).toBe(1);
        }
    });

    test("promo, avaliação, retenção ou alerta na tela: espera fechar", async () => {
        const app = openApp();
        app.guard.setOverlayOpen("promo", true);
        await app.clock.advance(20_000);
        expect(app.shown).toEqual([]);
        app.guard.setOverlayOpen("promo", false);
        app.state.native = true;
        await app.clock.advance(1000);
        expect(app.shown).toEqual([]);
        app.state.native = false;
        app.state.retention = true;
        await app.clock.advance(1000);
        expect(app.shown).toEqual([]);
        app.state.retention = false;
        await app.clock.advance(300);
        expect(app.shown.length).toBe(1);
    });
});

describe("a cada entrada", () => {
    for (const lifecycle of [true, false]) {
        test(`volta ao app: abre de novo, depois do anúncio de abertura (${lifecycle ? "com" : "sem"} o applifecycle)`, async () => {
            const app = openApp({lifecycle});
            await app.clock.advance(OPENING_MS);
            await app.press("not_now");
            for (let i = 1; i <= 3; i++) {
                app.leave();
                await app.clock.advance(5000);
                app.state.appOpen = true;
                app.back();
                await flush();
                expect(app.prompt.isPushPromptPending()).toBe(true);
                await app.clock.advance(2000);
                expect(app.shown.length).toBe(i);
                app.state.appOpen = false;
                await app.clock.advance(600);
                expect(app.shown.length).toBe(i + 1);
                expect(app.shown[i].origin).toBe("entry");
                await app.press("back");
            }
        });
    }

    test("app open que não carrega: abre no limite (Android); no iPhone espera ele sair", async () => {
        const android = openApp();
        await android.clock.advance(OPENING_MS);
        await android.press("not_now");
        android.state.appOpen = true;
        await android.trip();
        await android.clock.advance(3500);
        expect(android.shown.length).toBe(1);
        await android.clock.advance(1500);
        expect(android.shown.length).toBe(2);

        const ios = openApp({os: "ios"});
        await ios.clock.advance(OPENING_MS);
        await ios.press("not_now");
        ios.state.appOpen = true;
        await ios.trip();
        await ios.clock.advance(60_000);
        expect(ios.shown.length).toBe(1);
        ios.state.appOpen = false;
        await ios.clock.advance(600);
        expect(ios.shown.length).toBe(2);
    });

    for (const lifecycle of [true, false]) test(`volta de link, loja ou ajustes aberto pelo app: não abre; a saída seguinte, sim (${lifecycle ? "com" : "sem"} o applifecycle)`, async () => {
        const app = openApp({lifecycle});
        await app.clock.advance(OPENING_MS);
        await app.press("not_now");
        const ways = [
            () => app.Linking.openURL("https://x.com"),
            () => app.Linking.sendIntent("ajustes", [{value: "x"}]),
            () => app.Linking.openSettings(),
            () => app.lib("app-exit").noteAppExit(),
        ];
        for (const way of ways) {
            // Fica com os ajustes de mentira desligados: aqui quem sai e volta é o teste.
            void way();
            await app.clock.advance(50);
            await app.trip(6000);
            await app.clock.advance(5000);
            expect(app.shown.length).toBe(1);
        }
        await app.trip();
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(2);
    });

    test("navegador lento, que só cobre o app bem depois do toque: a volta do link não abre", async () => {
        const app = openApp();
        await app.clock.advance(OPENING_MS);
        await app.press("not_now");
        void app.Linking.openURL("https://x.com");
        await app.clock.advance(300);
        app.setState("background");
        await app.clock.advance(12_000);
        app.leave();
        await app.clock.advance(5000);
        app.back();
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(1);
    });

    test("desistiu no 'Abrir com' e depois saiu do app: a volta abre", async () => {
        const app = openApp();
        await app.clock.advance(OPENING_MS);
        await app.press("not_now");
        void app.Linking.openURL("https://x.com");
        app.setState("background");
        await app.clock.advance(1000);
        app.setState("active");
        await app.clock.advance(1000);
        await app.trip();
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(2);
    });

    test("folha de compra e outros pedidos do sistema: a volta deles não é uma entrada", async () => {
        const app = openApp();
        await app.clock.advance(OPENING_MS);
        await app.press("not_now");
        const end = app.guard.beginOwnTask();
        app.leave();
        await app.clock.advance(20_000);
        end();
        app.back();
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(1);
    });

    test("saiu e voltou com o convite aberto: não abre outro, e fechado não volta sozinho", async () => {
        const app = openApp();
        await app.clock.advance(OPENING_MS);
        await app.trip();
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(1);
        await app.press("not_now");
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(1);
    });

    test("saiu antes de ele abrir (iPhone, com os timers ainda andando): só abre com o app na tela, uma vez, depois do app open", async () => {
        const app = openApp({os: "ios"});
        await app.clock.advance(200);
        app.leave();
        await app.clock.advance(20_000);
        expect(app.shown).toEqual([]);
        app.state.appOpen = true;
        app.back();
        await app.clock.advance(5000);
        expect(app.shown).toEqual([]);
        app.state.appOpen = false;
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(1);
        await app.press("not_now");
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(1);
    });

    test("ligadas e depois desligadas nos ajustes: a volta abre", async () => {
        const app = openApp({on: true});
        await app.clock.advance(1000);
        app.leave();
        app.state.on = false;
        await app.clock.advance(5000);
        app.back();
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(1);
    });

    test("show_on open: só na abertura; manual: só quando o app chama", async () => {
        const once = openApp({remote: {type: "dialog", show_on: "open"}});
        await once.clock.advance(OPENING_MS);
        await once.press("not_now");
        await once.trip();
        await once.clock.advance(5000);
        expect(once.shown.length).toBe(1);

        const manual = openApp({remote: {type: "dialog", show_on: "manual"}});
        await manual.clock.advance(5000);
        expect(manual.shown).toEqual([]);
        void manual.prompt.askForPushPermission();
        await manual.clock.advance(1);
        expect(manual.shown.length).toBe(1);
    });

    test("limites do Remote Config: vezes, intervalo e tempo fora", async () => {
        const app = openApp({remote: {type: "dialog", max_shows: 2, min_away_seconds: 60}});
        await app.clock.advance(OPENING_MS);
        await app.press("not_now");
        await app.trip(30_000);
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(1);
        await app.trip(60_000);
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(2);
        await app.press("not_now");
        await app.trip(60_000);
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(2);
    });

    test("o app já mostrou nesta entrada: não sobe outro sozinho", async () => {
        const app = openApp({remote: {type: "dialog", show_delay_seconds: 5}});
        await app.clock.advance(1000);
        void app.prompt.askForPushPermission({placement: "onboarding"});
        await app.clock.advance(1);
        expect(app.shown.length).toBe(1);
        await app.press("not_now");
        await app.clock.advance(20_000);
        expect(app.shown.length).toBe(1);
    });

    test("screens: espera a pessoa chegar na tela, sem prender ninguém", async () => {
        const app = openApp({remote: {type: "dialog", screens: ["/datas"]}});
        const {setCurrentRoute} = app.lib("AdPlacementTracker");
        setCurrentRoute("index");
        await app.clock.advance(5000);
        expect(app.shown).toEqual([]);
        expect(app.prompt.isPushPromptPending()).toBe(false);
        setCurrentRoute("noticias");
        await app.clock.advance(2000);
        expect(app.shown).toEqual([]);
        setCurrentRoute("datas");
        await app.clock.advance(2000);
        expect(app.shown.length).toBe(1);
        expect(app.logged("show")[0].screen).toBe("datas");
        await app.press("not_now");
        setCurrentRoute("index");
        setCurrentRoute("datas");
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(1);
    });

    test("screens: sair e voltar não cancela a espera, se a volta não vale como entrada", async () => {
        for (const options of [{show_on: "open"}, {min_away_seconds: 60}]) {
            const app = openApp({remote: {type: "dialog", screens: ["/datas"], ...options}});
            const {setCurrentRoute} = app.lib("AdPlacementTracker");
            setCurrentRoute("index");
            await app.clock.advance(5000);
            await app.trip(10_000);
            await app.clock.advance(5000);
            expect(app.shown).toEqual([]);
            setCurrentRoute("datas");
            await app.clock.advance(2000);
            expect(app.shown.length).toBe(1);
        }
    });

    test("screens: a entrada nova assume, e chegar na tela abre um só", async () => {
        const app = openApp({remote: {type: "dialog", screens: ["/datas"]}});
        const {setCurrentRoute} = app.lib("AdPlacementTracker");
        setCurrentRoute("index");
        await app.clock.advance(5000);
        await app.trip();
        setCurrentRoute("datas"); // na vez da entrada nova
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(1);
        expect(app.shown[0].origin).toBe("entry");
        await app.press("not_now");
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(1);
    });

    test("o app chamou logo antes de ele abrir sozinho: um convite só, e a chamada termina", async () => {
        // A permissão leva 40 ms para ser lida: em alguns destes instantes, as duas leituras se cruzam.
        for (let at = 560; at <= 720; at += 8) {
            const app = openApp({readMs: 40});
            await app.clock.advance(at);
            const call = app.prompt.askForPushPermission({placement: "onboarding"});
            await app.clock.advance(3000);
            expect(app.shown.length).toBe(1);
            await app.press("not_now");
            expect(await call).toBe("not_now");
            await app.clock.advance(5000);
            expect(app.shown.length).toBe(1);
        }
    });

    test("whenPushPromptSettled chamado no aviso de uma volta que não abre nada: termina", async () => {
        // O botão do cartão ainda lê a permissão (o Firebase não responde) quando a pessoa sai do app e volta.
        const app = openApp({remote: {type: "native"}, version: 30, firebase: "hang", lifecycle: false});
        await app.clock.advance(5000);
        let settled = false;
        app.onState((state) => {
            if (state === "active") void app.prompt.whenPushPromptSettled().then(() => (settled = true));
        });
        void app.prompt.enablePushNotifications({placement: "home_card"});
        await app.clock.advance(1000);
        app.leave();
        app.clock.paused = true;
        await app.clock.advance(20_000);
        app.clock.paused = false;
        app.back();
        await app.clock.advance(1);
        expect(settled).toBe(true);
    });
});

describe("a tela refeita", () => {
    test("letra do celular mudada com ele aberto: continua, sem contar de novo", async () => {
        const app = openApp();
        await app.clock.advance(OPENING_MS);
        const {shownAt} = app.request();
        app.unmount();
        await app.clock.advance(1000);
        app.mount();
        expect(app.request()?.shownAt).toBe(shownAt);
        expect(app.logged("show").length).toBe(1);
        expect(app.history().shows).toBe(1);
        await app.press("not_now");
        expect(app.prompt.isPushPromptPending()).toBe(false);
    });

    test("letra trocada nos ajustes: a tela é refeita logo depois da volta, e ele abre", async () => {
        const app = openApp();
        await app.clock.advance(OPENING_MS);
        await app.press("not_now");
        app.leave();
        await app.clock.advance(5000);
        app.unmount();
        app.back();
        await app.clock.advance(200);
        app.mount();
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(2);
    });

    test("Voltar do Android que encerra a tela com o JavaScript vivo: reabrir é uma entrada só", async () => {
        const app = openApp();
        await app.clock.advance(OPENING_MS);
        await app.press("not_now");
        app.leave();
        app.unmount();
        await app.clock.advance(5000);
        app.mount();
        await flush();
        expect(app.prompt.isPushPromptPending()).toBe(true); // o que vem depois dele já espera
        app.back();
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(2);
        await app.press("not_now");
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(2);
    });

    test("a tela nova demora a montar na volta: ele espera por ela, até 4 s, e não prende ninguém", async () => {
        for (const [slowMs, shows] of [
            [600, 2],
            [3000, 2],
            [6000, 1],
        ]) {
            const app = openApp();
            await app.clock.advance(OPENING_MS);
            await app.press("not_now");
            app.leave();
            app.unmount();
            await app.clock.advance(5000);
            app.back();
            await app.clock.advance(slowMs);
            app.mount();
            await app.clock.advance(6000);
            expect(app.shown.length).toBe(shows);
            if (shows === 2) await app.press("not_now");
            expect(app.prompt.isPushPromptPending()).toBe(false);
            app.leave();
            await app.clock.advance(5000);
            app.back();
            await app.clock.advance(1000);
            expect(app.shown.length).toBe(shows + 1);
        }
    });

    test("Voltar do Android antes da vez dele na abertura: quem pergunta continua sendo o convite, e não o sistema", async () => {
        const app = openApp({turn: false});
        expect(app.config.openingPushAsker()).toBe("prompt");
        app.leave();
        app.unmount();
        expect(app.config.openingPushAsker()).toBe("prompt");
        app.config.reachPushPromptTurn();
        await app.clock.advance(5000);
        app.mount();
        app.back();
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(1);
        expect(app.system.asked).toBe(0);
    });

    test("dois slots montados: só o 1º desenha, e o 2º assume quando ele sai", async () => {
        const app = openApp();
        app.prompt.addPushPromptHost("outro");
        await app.clock.advance(OPENING_MS);
        expect(app.prompt.pushPromptFor("slot")).not.toBeNull();
        expect(app.prompt.pushPromptFor("outro")).toBeNull();
        app.unmount();
        expect(app.prompt.pushPromptFor("outro")).not.toBeNull();
    });

    test("sem slot: quem espera sai em 30 s", async () => {
        const app = openApp({host: false});
        let done = false;
        void app.prompt.whenPushPromptSettled().then(() => (done = true));
        await app.clock.advance(29_000);
        expect(done).toBe(false);
        await app.clock.advance(1000);
        expect(done).toBe(true);
    });
});

describe("o botão", () => {
    test("Android 13+: 1ª recusa ainda pergunta; na 2ª, só nos ajustes", async () => {
        const app = openApp({answers: ["denied", "never_ask_again"]});
        await app.clock.advance(OPENING_MS);
        await app.press("accept");
        await app.clock.advance(3000);
        expect(app.logged("result").at(-1)).toMatchObject({result: "denied", via: "dialog", state: "can_ask"});
        expect(app.settings).toEqual([]);
        await app.trip();
        await app.clock.advance(1000);
        expect(app.shown.at(-1)?.state).toBe("can_ask");
        await app.press("accept");
        await app.clock.advance(3000);
        expect(app.settings).toEqual([]); // recusou agora: não abre os ajustes na cara
        await app.trip();
        await app.clock.advance(1000);
        expect(app.shown.at(-1)?.state).toBe("blocked");
        app.system.onReturn = () => (app.state.on = true);
        await app.press("accept");
        await app.clock.advance(5000);
        expect(app.system.asked).toBe(3); // só o pedido diz se o sistema ainda pergunta
        expect(app.settings).toEqual([NOTIFICATIONS]);
        expect(app.logged("result").at(-1)).toMatchObject({result: "granted", via: "settings", state: "blocked"});
        expect(app.properties.push_status).toBe("granted");
    });

    test("recusa rápida: não abre os ajustes na cara, no convite e no cartão do app", async () => {
        for (const answerMs of [600, 1200, 1499]) {
            const ios = openApp({os: "ios", answerMs});
            await ios.clock.advance(OPENING_MS);
            await ios.press("accept");
            await ios.clock.advance(3000);
            expect(ios.settings).toEqual([]);
            expect(ios.logged("result")).toEqual([expect.objectContaining({result: "denied", via: "dialog"})]);

            const card = openApp({os: "ios", remote: {}, answerMs});
            await card.clock.advance(1000);
            void card.prompt.enablePushNotifications();
            await card.clock.advance(3000);
            expect(card.settings).toEqual([]);

            const android = openApp({answers: ["denied", "never_ask_again"], answerMs});
            await android.clock.advance(OPENING_MS);
            await android.press("accept");
            await android.clock.advance(3000);
            void android.prompt.enablePushNotifications();
            await android.clock.advance(3000);
            expect(android.settings).toEqual([]);
            expect(android.logged("result").map(({result, via}) => [result, via])).toEqual([["denied", "dialog"], ["denied", "dialog"]]);
        }
    });

    test("push_status: ligada, desligada nos ajustes e ligada de novo", async () => {
        const app = openApp({on: true});
        await app.clock.advance(1000);
        expect(app.properties.push_status).toBe("granted");
        const next = openApp({storage: Object.fromEntries(app.disk)});
        await next.clock.advance(1000);
        expect(next.properties.push_status).toBe("can_ask");
        const fresh = openApp();
        await fresh.clock.advance(1000);
        expect(fresh.properties.push_status).toBe("can_ask");
        // No `native`, ligada, ninguém pede nada: a abertura do app confere.
        const native = openApp({remote: {}, on: true, storage: {"@expo_utils_push_permission": "blocked"}});
        await native.clock.advance(1000);
        expect(native.properties.push_status).toBe("granted");
    });

    test("a volta dos ajustes que o convite abriu não abre outro", async () => {
        const app = openApp({storage: {"@expo_utils_push_permission": "blocked"}, answers: ["never_ask_again"], answerMs: 5, dialog: false});
        await app.clock.advance(OPENING_MS);
        await app.press("accept");
        await app.clock.advance(10_000);
        expect(app.settings).toEqual([NOTIFICATIONS]);
        expect(app.logged("result").at(-1)).toMatchObject({result: "blocked", via: "settings"});
        expect(app.shown.length).toBe(1);
        await app.trip();
        await app.clock.advance(1000);
        expect(app.shown.length).toBe(2);
    });

    test("permitiu: não abre mais", async () => {
        const app = openApp({answers: ["granted"]});
        await app.clock.advance(OPENING_MS);
        await app.press("accept");
        await app.clock.advance(3000);
        expect(app.logged("result")).toEqual([expect.objectContaining({result: "granted", via: "dialog"})]);
        await app.trip();
        await app.clock.advance(5000);
        expect(app.shown.length).toBe(1);
    });

    test("a tela de debug lê a permissão sem guardar nem contar nada", async () => {
        const app = openApp({on: true});
        await app.clock.advance(OPENING_MS);
        app.disk.delete("@expo_utils_push_permission");
        delete app.properties.push_status;
        const {getPushPermission, peekPushPermission} = app.lib("push-status");
        expect(await peekPushPermission()).toBe("granted");
        expect([app.disk.has("@expo_utils_push_permission"), app.properties.push_status]).toEqual([false, undefined]);
        expect(await getPushPermission()).toBe("granted");
        expect([app.disk.get("@expo_utils_push_permission"), app.properties.push_status]).toEqual(["granted", "granted"]);
    });

    test("fechou a 1ª pergunta sem escolher: o botão continua pedindo", async () => {
        const app = openApp({answers: ["never_ask_again", "denied", "never_ask_again"]});
        const status = () => app.lib("push-status").getPushPermission();
        await app.clock.advance(OPENING_MS);
        await app.press("accept");
        await app.clock.advance(3000);
        expect(await status()).toBe("can_ask");
        for (const next of ["can_ask", "blocked"]) {
            void app.prompt.enablePushNotifications();
            await app.clock.advance(3000);
            expect(await status()).toBe(next);
        }
        expect(app.settings).toEqual([]);
    });

    test("recusada de vez na versão antiga do app, num celular lento: o 2º toque leva aos ajustes", async () => {
        const app = openApp({answers: ["never_ask_again"], answerMs: 1800});
        await app.clock.advance(OPENING_MS);
        await app.press("accept");
        await app.clock.advance(3000);
        expect(app.settings).toEqual([]);
        void app.prompt.enablePushNotifications();
        await app.clock.advance(3000);
        expect(app.settings).toEqual([NOTIFICATIONS]);
    });

    test("o sistema nem mostrou a pergunta: o toque leva aos ajustes", async () => {
        const app = openApp({answers: ["never_ask_again"], answerMs: 5, dialog: false});
        await app.clock.advance(OPENING_MS);
        await app.press("accept");
        await app.clock.advance(1000);
        expect(app.settings).toEqual([NOTIFICATIONS]);
    });

    test("Android 12 ou menos: direto aos ajustes; no Android 7, à tela do app", async () => {
        for (const [version, screen] of [[30, NOTIFICATIONS], [24, "app"]] as const) {
            const app = openApp({version});
            await app.clock.advance(OPENING_MS);
            expect(app.shown[0].state).toBe("blocked");
            await app.press("accept");
            await app.clock.advance(1000);
            expect(app.system.asked).toBe(0);
            expect(app.settings).toEqual([screen]);
        }
    });

    test("os ajustes não abriram: segue, sem prender", async () => {
        const app = openApp({version: 30, settingsOpen: false});
        await app.clock.advance(OPENING_MS);
        await app.press("accept");
        await app.clock.advance(6000);
        expect(app.prompt.isPushPromptPending()).toBe(false);
    });

    test("when_blocked skip: quem só liga nos ajustes não vê o convite", async () => {
        const app = openApp({version: 30, remote: {type: "dialog", when_blocked: "skip"}});
        await app.clock.advance(5000);
        expect(app.shown).toEqual([]);
        expect(app.prompt.isPushPromptPending()).toBe(false);
    });

    test("iPhone: pergunta uma vez; recusada, abre os ajustes de notificação", async () => {
        const app = openApp({os: "ios"});
        await app.clock.advance(OPENING_MS);
        expect(app.shown[0].state).toBe("can_ask");
        await app.press("accept");
        await app.clock.advance(5000);
        expect(app.system.asked).toBe(1);
        expect(app.settings).toEqual([]);
        expect(app.logged("result")[0]).toMatchObject({result: "denied", via: "dialog"});
        await app.trip();
        await app.clock.advance(1000);
        expect(app.shown.at(-1)?.state).toBe("blocked");
        await app.press("accept");
        await app.clock.advance(1000);
        expect(app.system.asked).toBe(1);
        expect(app.settings).toEqual(["app-settings:notifications"]);
    });

    test("iPhone, a resposta do sistema não volta: vale a permissão lida", async () => {
        const app = openApp({os: "ios", answers: ["granted"], answerMs: 10 * 60_000});
        await app.clock.advance(OPENING_MS);
        await app.press("accept");
        await app.clock.advance(3000);
        expect(app.prompt.isPushPromptPending()).toBe(true);
        app.state.firebase = 1;
        await app.clock.advance(1500);
        expect(app.prompt.isPushPromptPending()).toBe(false);
        expect(app.logged("result")[0]).toMatchObject({result: "granted", via: "dialog"});
    });
});

describe("askForPushPermission", () => {
    test("native: o diálogo do sistema, como sempre", async () => {
        const app = openApp({remote: {}, answers: ["granted"]});
        await app.clock.advance(1000);
        const result = app.prompt.askForPushPermission({placement: "x"});
        await app.clock.advance(3000);
        expect(await result).toBe("granted");
        expect(app.system.direct).toBe(1);
        expect(app.shown).toEqual([]);
        expect(await app.prompt.askForPushPermission()).toBe("already_granted");
    });

    test("convite: devolve como terminou, em cada saída", async () => {
        const ends: [string, string][] = [["not_now", "not_now"], ["close", "dismissed"], ["backdrop", "dismissed"], ["swipe", "dismissed"], ["timer", "dismissed"], ["accept", "denied"]];
        for (const [exit, result] of ends) {
            const app = openApp({remote: {type: "fullscreen", show_on: "manual"}});
            const ending = app.prompt.askForPushPermission({placement: "onboarding"});
            await app.clock.advance(1);
            expect(app.request().placement).toBe("onboarding");
            await app.press(exit);
            await app.clock.advance(4000);
            expect(await ending).toBe(result);
        }
    });

    test("a chamada vence o Remote Config, e os limites do aparecer sozinho não valem", async () => {
        const app = openApp({remote: {type: "native", max_shows: 1, screens: ["outra"], min_interval_hours: 48}});
        for (let i = 1; i <= 3; i++) {
            void app.prompt.askForPushPermission({type: "dialog"});
            await app.clock.advance(1);
            expect(app.shown.length).toBe(i);
            expect(app.request().settings.type).toBe("dialog");
            await app.press("not_now");
        }
    });

    test("com um convite na tela, devolve a resposta dele", async () => {
        const app = openApp();
        await app.clock.advance(OPENING_MS);
        const both = [app.prompt.askForPushPermission(), app.prompt.askForPushPermission()];
        await app.clock.advance(1);
        expect(app.shown.length).toBe(1);
        await app.press("not_now");
        expect(await Promise.all(both)).toEqual(["not_now", "not_now"]);
    });

    test("não sai por cima do formulário da abertura", async () => {
        const app = openApp({remote: {type: "dialog", show_on: "manual"}});
        app.state.opening = true;
        void app.prompt.askForPushPermission();
        await app.clock.advance(5000);
        expect(app.shown).toEqual([]);
        app.state.opening = false;
        await app.clock.advance(500);
        expect(app.shown.length).toBe(1);
    });

    test("chamado antes de os diálogos da abertura saírem: espera a vez dele; depois da abertura, abre na hora", async () => {
        for (const host of [true, false]) {
            // Sem o slot montado ainda: a primeira tela monta antes dele.
            const app = openApp({remote: {type: "dialog", show_on: "manual"}, turn: false, host});
            void app.prompt.askForPushPermission();
            if (!host) app.mount();
            await app.clock.advance(10_000);
            expect(app.shown).toEqual([]);
            app.config.reachPushPromptTurn();
            await flush();
            expect(app.shown.length).toBe(1);
            await app.press("not_now");
            void app.prompt.askForPushPermission();
            await flush();
            expect(app.shown.length).toBe(2);
        }
        // A abertura que não termina (sem o handleReady): 30 s para a sessão toda, e não a cada toque.
        const stuck = openApp({remote: {type: "dialog", show_on: "manual"}, turn: false});
        await stuck.clock.advance(25_000);
        void stuck.prompt.askForPushPermission();
        await stuck.clock.advance(4000);
        expect(stuck.shown).toEqual([]);
        await stuck.clock.advance(1500);
        expect(stuck.shown.length).toBe(1);
        await stuck.press("not_now");
        void stuck.prompt.askForPushPermission();
        await flush();
        expect(stuck.shown.length).toBe(2);
    });

    test("com um anúncio na tela, espera fechar; com ele só carregando, não espera", async () => {
        const app = openApp({os: "ios", remote: {type: "dialog", show_on: "manual"}});
        app.guard.beginFullscreenAd();
        const close = app.guard.holdAppOpen();
        const first = app.prompt.askForPushPermission();
        await app.clock.advance(60_000);
        expect(app.shown).toEqual([]);
        close();
        await app.clock.advance(300);
        expect(app.shown.length).toBe(1); // o anúncio seguinte ainda pode estar carregando
        await app.press("not_now");
        expect(await first).toBe("not_now");
        // Aberto e sem o aviso de que fechou: nenhum convite por cima dele. Quem pergunta é o sistema.
        app.guard.holdAppOpen();
        const stuck = app.prompt.askForPushPermission({placement: "cartao"});
        await app.clock.advance(170_000);
        expect(app.system.direct).toBe(0);
        await app.clock.advance(20_000);
        expect(await stuck).toBe("blocked");
        expect(app.system.direct).toBe(1);
        expect(app.shown.length).toBe(1);
    });

    test("já ligadas: responde na hora, também no meio da abertura ou com um anúncio que não avisou que fechou", async () => {
        for (const os of ["android", "ios"] as const) {
            const app = openApp({os, on: true, turn: false, remote: {type: "dialog", show_on: "manual"}});
            app.guard.holdAppOpen();
            let result = "";
            void app.prompt.askForPushPermission().then((value: string) => (result = value));
            await flush();
            expect(result).toBe("already_granted");
        }
    });

    test("ligou, saiu do app ou abriu outra janela enquanto a permissão era lida: vale o que está na tela", async () => {
        const called = async () => {
            const app = openApp({readMs: 300, remote: {type: "dialog", show_on: "manual"}});
            await app.clock.advance(1000);
            const result = app.prompt.askForPushPermission();
            await app.clock.advance(400); // na 2ª leitura
            expect(app.shown).toEqual([]);
            return {app, result};
        };
        const {app: promo} = await called();
        promo.guard.setOverlayOpen("promo", true);
        await promo.clock.advance(5000);
        expect(promo.shown).toEqual([]);
        promo.guard.setOverlayOpen("promo", false);
        await promo.clock.advance(1000);
        expect(promo.shown.length).toBe(1);

        const {app: away} = await called();
        away.leave();
        await away.clock.advance(5000);
        expect(away.shown).toEqual([]);
        away.back();
        await away.clock.advance(1000);
        expect(away.shown.length).toBe(1);

        const {app: on, result} = await called();
        on.state.on = true;
        await on.clock.advance(1000);
        expect(await result).toBe("already_granted");
        expect(on.shown).toEqual([]);
    });

    test("sem slot, ou o desenho deu erro: quem pergunta é o sistema", async () => {
        const app = openApp({host: false, answers: ["granted"]});
        const result = app.prompt.askForPushPermission();
        await app.clock.advance(3000);
        expect(await result).toBe("granted");
        expect(app.system.direct).toBe(1);

        const broken = openApp({answers: ["denied"]});
        await broken.clock.advance(OPENING_MS);
        broken.prompt.pushPromptFailed(broken.request(), new Error("desenho"));
        await broken.clock.advance(3000);
        expect(broken.system.asked).toBe(1);
        expect(broken.logged("result")[0]).toMatchObject({type: "native", result: "denied"});
        await broken.trip();
        await broken.clock.advance(5000);
        expect(broken.shown.length).toBe(1);
        expect(broken.prompt.isPushPromptPending()).toBe(false);
    });
});

describe("enablePushNotifications e hidePushPrompt", () => {
    test("o cartão do app: direto ao sistema; dois toques, um pedido", async () => {
        const app = openApp({remote: {}, answers: ["granted"]});
        await app.clock.advance(1000);
        const taps = [app.prompt.enablePushNotifications({placement: "home_card"}), app.prompt.enablePushNotifications({placement: "home_card"})];
        await app.clock.advance(3000);
        expect(await Promise.all(taps)).toEqual([true, true]);
        expect(app.system.asked).toBe(1);
        expect(app.logged("action")).toEqual([expect.objectContaining({type: "app", origin: "app", placement: "home_card", action: "accept"})]);
        expect(app.logged("result")).toEqual([expect.objectContaining({type: "app", placement: "home_card", result: "granted", via: "dialog"})]);
        expect(await app.prompt.enablePushNotifications()).toBe(true);
        expect(app.logged("action").length).toBe(1);
    });

    test("o cartão levou aos ajustes: a volta não abre o convite", async () => {
        const app = openApp({version: 30});
        await app.clock.advance(OPENING_MS);
        await app.press("not_now");
        void app.prompt.enablePushNotifications({placement: "home_card"});
        await app.clock.advance(10_000);
        expect(app.settings).toEqual([NOTIFICATIONS]);
        expect(app.shown.length).toBe(1);
    });

    test("hidePushPrompt fecha, e quem esperava segue", async () => {
        const app = openApp({remote: {type: "notification", show_on: "manual"}});
        const ending = app.prompt.askForPushPermission();
        await app.clock.advance(1000);
        app.prompt.hidePushPrompt();
        expect(await ending).toBe("dismissed");
        expect(app.logged("action")[0]).toMatchObject({action: "dismiss", source: "app"});
        app.prompt.hidePushPrompt();
        expect(app.logged("action").length).toBe(1);
    });

    test("o alerta do iPhone não fecha por código: vale até a pessoa tocar", async () => {
        const app = openApp({os: "ios", remote: {type: "dialog-text", show_on: "manual"}, systemAlert: true});
        const ending = app.prompt.askForPushPermission();
        await app.clock.advance(1000);
        app.prompt.hidePushPrompt();
        expect(app.prompt.isPushPromptVisible()).toBe(true);
        expect(app.logged("action")).toEqual([]);
        await app.press("not_now");
        expect(await ending).toBe("not_now");
        expect(app.logged("action")).toEqual([expect.objectContaining({action: "not_now", source: "button"})]);
    });
});

describe("Analytics", () => {
    test("quem viu, onde, o que tocou, quando e em quanto tempo", async () => {
        const app = openApp({remote: {type: "bottomsheet", not_now_hide_seconds: 5}});
        app.lib("AdPlacementTracker").setCurrentRoute("index");
        await app.clock.advance(OPENING_MS);
        expect(app.logged("show")).toEqual([
            {type: "bottomsheet", origin: "open", state: "can_ask", show_count: 1, not_now: true, not_now_hide_ms: 5000, not_now_delay_ms: 0, screen: "index", since_open_s: 1, since_entry_s: 1, open_count: 1},
        ]);
        await app.clock.advance(3000);
        await app.press("not_now");
        const [action] = app.logged("action");
        expect(action).toMatchObject({type: "bottomsheet", origin: "open", action: "not_now", source: "button", not_now_visible: true, show_count: 1, screen: "index", since_open_s: 4});
        expect(action.time_ms).toBeGreaterThanOrEqual(3000);
        expect(action.time_ms).toBeLessThan(3200);

        await app.trip(60_000);
        await app.clock.advance(8000);
        await app.press("accept", "body");
        await app.clock.advance(3000);
        const second = app.logged("action").at(-1);
        // O "Agora não" já tinha sumido (5 s) quando ela tocou no botão.
        expect(second).toMatchObject({origin: "entry", action: "accept", source: "body", not_now_visible: false, show_count: 2});
        expect(second.since_open_s).toBeGreaterThan(60);
        expect(second.since_entry_s).toBeLessThan(10);
        expect(app.logged("result")).toEqual([expect.objectContaining({type: "bottomsheet", origin: "entry", result: "denied", via: "dialog", show_count: 2})]);
        expect(app.logged("result")[0].time_ms).toBeGreaterThanOrEqual(3000);
    });

    test("o tempo com um anúncio por cima, ou fora do app, não conta", async () => {
        for (const os of ["android", "ios"] as const) {
            const app = openApp({os, remote: {type: "bottomsheet", not_now_hide_seconds: 5}});
            await app.clock.advance(OPENING_MS);
            await app.clock.advance(1400);
            const close = app.guard.holdAppOpen();
            if (os === "android") app.setState("background");
            app.clock.paused = os === "android";
            await app.clock.advance(15_000);
            app.clock.paused = false;
            close();
            app.setState("active");
            await app.clock.advance(1000);
            await app.trip(60_000);
            await app.clock.advance(1000);
            expect(app.prompt.pushPromptSeenMs(app.request())).toBeLessThan(4600);
            await app.press("not_now");
            const [action] = app.logged("action");
            expect(action.not_now_visible).toBe(true);
            expect(action.time_ms).toBeGreaterThan(3300);
            expect(action.time_ms).toBeLessThan(4600);
        }
    });

    test("iPhone: o app open da volta por cima do convite também não conta", async () => {
        const app = openApp({os: "ios"});
        await app.clock.advance(OPENING_MS + 1000);
        const before = app.prompt.pushPromptSeenMs(app.request());
        app.state.appOpenUp = true;
        await app.trip();
        await app.clock.advance(20_000);
        expect(app.prompt.pushPromptSeenMs(app.request()) - before).toBeLessThan(500);
        app.state.appOpenUp = false;
        await app.clock.advance(5000);
        expect(app.prompt.pushPromptSeenMs(app.request()) - before).toBeGreaterThan(4500);
    });

    test("iPhone: com um anúncio na tela o convite sai da frente, e volta quando ele fecha", async () => {
        const app = openApp({os: "ios"});
        await app.clock.advance(OPENING_MS + 1000);
        const seen: boolean[] = [];
        app.prompt.subscribePushPrompt(() => seen.push(app.prompt.isPushPromptCovered()));
        expect(app.prompt.isPushPromptCovered()).toBe(false);
        const close = app.guard.holdAppOpen();
        await app.clock.advance(300);
        expect(seen).toEqual([true]);
        await app.clock.advance(20_000);
        close();
        await app.clock.advance(300);
        expect(seen).toEqual([true, false]);
        app.state.appOpenUp = true; // o app open da volta também
        await app.clock.advance(300);
        app.state.appOpenUp = false;
        await app.clock.advance(300);
        expect(seen).toEqual([true, false, true, false]);
        expect(app.prompt.isPushPromptVisible()).toBe(true);
    });

    test("iPhone: o aviso de que o anúncio fechou se perdeu, e o convite volta à tela em 3 min", async () => {
        const app = openApp({os: "ios"});
        await app.clock.advance(OPENING_MS + 1000);
        app.guard.holdAppOpen();
        await app.clock.advance(170_000);
        expect(app.prompt.isPushPromptCovered()).toBe(true);
        await app.clock.advance(12_000);
        expect(app.prompt.isPushPromptCovered()).toBe(false);
    });

    test("fechado pelo app com um anúncio na tela: o próximo não nasce escondido", async () => {
        const app = openApp({os: "ios"});
        await app.clock.advance(OPENING_MS + 1000);
        const close = app.guard.holdAppOpen();
        await app.clock.advance(300);
        app.prompt.hidePushPrompt();
        close();
        expect(app.prompt.isPushPromptCovered()).toBe(false);
    });

    test("o anúncio fechou sem avisar: o tempo do convite volta a andar, e o Agora não some", async () => {
        const app = openApp({remote: {type: "bottomsheet"}});
        app.guard.beginFullscreenAd();
        app.guard.holdAppOpen();
        app.setState("background");
        await app.clock.advance(20_000);
        app.setState("active");
        await app.clock.advance(6000);
        expect(app.shown.length).toBe(1);
        await app.clock.advance(20_000);
        const seen = app.prompt.pushPromptSeenMs(app.request());
        expect(seen).toBeGreaterThan(14_000);
        expect(seen).toBeLessThan(21_000);
    });

    test("cada saída com o nome dela", async () => {
        const names: [string, string, string][] = [["close", "dismiss", "close"], ["backdrop", "dismiss", "backdrop"], ["back", "dismiss", "back"], ["swipe", "dismiss", "swipe"], ["timer", "auto_hide", "timer"], ["not_now", "not_now", "button"], ["accept", "accept", "button"]];
        for (const [exit, action, source] of names) {
            const app = openApp();
            await app.clock.advance(OPENING_MS);
            await app.press(exit);
            expect(app.logged("action")).toEqual([expect.objectContaining({action, source})]);
        }
    });

    test("toque duplo durante a saída conta uma vez", async () => {
        const app = openApp();
        await app.clock.advance(OPENING_MS);
        const request = app.request();
        expect(app.prompt.leavePushPrompt(request, "not_now")).toBe(true);
        expect(app.prompt.leavePushPrompt(request, "accept")).toBe(false);
        app.prompt.pushPromptGone(request);
        app.prompt.pushPromptGone(request);
        expect(app.logged("action").length).toBe(1);
        expect(app.system.asked).toBe(0);
    });

    test("os nomes e os valores cabem nos limites do GA4", async () => {
        const app = openApp({remote: {type: "dialog-text"}});
        app.lib("AdPlacementTracker").setCurrentRoute("index");
        void app.prompt.askForPushPermission({placement: "onboarding"});
        await app.clock.advance(OPENING_MS);
        await app.press("accept");
        await app.clock.advance(5000);
        expect(app.events.map((event) => event.name)).toEqual(["push_prompt_show", "push_prompt_action", "push_prompt_result"]);
        for (const {name, params} of app.events) {
            expect(name.length).toBeLessThanOrEqual(40);
            expect(Object.keys(params).length).toBeLessThanOrEqual(25);
            for (const [key, value] of Object.entries(params)) {
                expect(key.length).toBeLessThanOrEqual(40);
                expect(["string", "number", "boolean"]).toContain(typeof value);
                expect(String(value).length).toBeLessThanOrEqual(100);
            }
        }
    });

    test("pré-visualização: não conta, não registra e não pede nada", async () => {
        const app = openApp({remote: {}});
        await app.clock.advance(1000);
        app.prompt.showPushPromptPreview({permission: "blocked", locale: "es"});
        expect(app.request()).toMatchObject({origin: "preview", permission: "blocked", locale: "es"});
        expect(app.request().settings.type).toBe("bottomsheet");
        await app.press("accept");
        await app.clock.advance(5000);
        expect(app.events).toEqual([]);
        expect(app.system.asked).toBe(0);
        expect(app.settings).toEqual([]);
        expect(app.history().shows).toBe(0);
    });
});

describe("Agora não", () => {
    test("not_now_limit: depois de N toques, o convite vem sem ele; e isso fica no aparelho", async () => {
        const app = openApp({remote: {type: "bottomsheet", not_now_limit: 2}});
        await app.clock.advance(OPENING_MS);
        expect(app.request().hasNotNow).toBe(true);
        await app.press("not_now");
        await app.trip();
        await app.clock.advance(1000);
        expect(app.request().hasNotNow).toBe(true);
        await app.press("not_now");
        await app.trip();
        await app.clock.advance(1000);
        expect(app.request().hasNotNow).toBe(false);
        expect(app.logged("show").at(-1).not_now).toBe(false);

        // Reabriu do zero, com o relógio do celular atrasado: aparece do mesmo jeito.
        const again = openApp({remote: {type: "bottomsheet", not_now_limit: 2}, storage: Object.fromEntries(app.disk)});
        expect(again.clock.now).toBeLessThan(app.clock.now);
        await again.clock.advance(OPENING_MS);
        expect(again.request().hasNotNow).toBe(false);
        expect(again.history()).toMatchObject({opens: 2, shows: 4, notNow: 2});
    });

    test("not_now_enabled false: sem ele", async () => {
        const app = openApp({remote: {type: "bottomsheet", not_now_enabled: false}});
        await app.clock.advance(OPENING_MS);
        expect(app.request().hasNotNow).toBe(false);
    });

    test("o que está guardado veio estragado: começa do zero", async () => {
        for (const stored of ["{", "5", '"x"', '{"shows":"muitos","opens":-3}', "[]"]) {
            const app = openApp({storage: {"@expo_utils_push_prompt": stored}});
            await app.clock.advance(OPENING_MS);
            expect(app.shown.length).toBe(1);
            expect(app.history()).toMatchObject({opens: 1, shows: 1, notNow: 0});
        }
    });
});
