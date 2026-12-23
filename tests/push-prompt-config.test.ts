// Regras do convite das notificações (utils/push-prompt-config.ts): quem vence em cada campo, os padrões por formato, o que é
// valor inválido e quando ele pode aparecer sozinho.
import {describe, expect, test} from "bun:test";
import {canShowByItself, EMPTY_HISTORY, hasNotNow, normalizeRoute, resolvePushPrompt} from "../utils/push-prompt-config";
import {Clock, freshModules} from "./helpers/fresh-modules";

const DAY = 24 * 3_600_000;
const NOW = 1_800_000_000_000;

describe("opções", () => {
    test("sem nada: o diálogo do sistema na abertura, como sempre", () => {
        const settings = resolvePushPrompt([undefined, null, {}]);
        expect(settings.type).toBe("native");
        expect(settings.showOn).toBe("open");
    });

    test("formato do convite: aparece a cada entrada, e o Agora não some em 5 s", () => {
        for (const type of ["notification", "bottomsheet", "fullscreen", "dialog"] as const) {
            const settings = resolvePushPrompt([{type}]);
            expect(settings.showOn).toBe("entry");
            expect(settings.notNow).toEqual({enabled: true, hideAfterMs: 5000, delayMs: 0, limit: 0});
            expect(settings.dismissible).toBe(true);
        }
        expect(resolvePushPrompt([{type: "notification"}]).autoHideMs).toBe(10_000);
        expect(resolvePushPrompt([{type: "bottomsheet"}]).autoHideMs).toBe(0);
        // Igual ao do sistema: nele o "Não permitir" não some.
        expect(resolvePushPrompt([{type: "dialog-text"}]).notNow.hideAfterMs).toBe(0);
        expect(resolvePushPrompt([{type: "dialog-text", not_now_hide_seconds: 3}]).notNow.hideAfterMs).toBe(3000);
    });

    test("quem vence, campo a campo: a chamada, o Remote Config, o app", () => {
        const call = {type: "dialog" as const};
        const remote = {type: "fullscreen" as const, not_now_hide_seconds: 8, colors: {button: "#111111"}};
        const app = {type: "bottomsheet" as const, not_now_hide_seconds: 2, corner_radius: 12, colors: {button: "#222222", title: "#333333"}};
        const settings = resolvePushPrompt([call, remote, app]);
        expect(settings.type).toBe("dialog");
        expect(settings.notNow.hideAfterMs).toBe(8000);
        expect(settings.cornerRadius).toBe(12);
        expect(settings.colors).toEqual({button: "#111111", title: "#333333"});
    });

    test("dialog-text: o que foi escolhido para outro formato não entra na cara dele", () => {
        const app = {type: "bottomsheet" as const, message: "Do app", icon: "app" as const, language: "pt", colors: {button: "#FFD400"}, colors_dark: {button: "#FFD400"}, texts: {es: {title: "De la app"}}};
        const look = ({texts, colors, colorsDark, icon}: ReturnType<typeof resolvePushPrompt>) => ({
            texts: texts.map(({all, byLanguage}) => [all.message, byLanguage.es?.title]),
            colors,
            colorsDark,
            icon,
        });
        const system = resolvePushPrompt([undefined, {type: "dialog-text"}, app]);
        expect(look(system)).toEqual({texts: [[undefined, undefined]], colors: {}, colorsDark: {}, icon: undefined});
        // A língua continua a do app.
        expect(system.language).toBe("pt");
        // O que veio junto dele, ou de uma camada mais forte, entra.
        const remote = {type: "dialog-text" as const, message: "Do painel", colors: {title: "#111111"}};
        expect(look(resolvePushPrompt([{icon: "none"}, remote, app]))).toEqual({
            texts: [[undefined, undefined], ["Do painel", undefined]],
            colors: {title: "#111111"},
            colorsDark: {},
            icon: "none",
        });
        expect(resolvePushPrompt([{colors: {button: "#222222"}}, {...app, type: "dialog-text"}]).colors).toEqual({button: "#222222"});
        // Nos outros formatos, tudo do app vale.
        expect(look(resolvePushPrompt([{type: "fullscreen"}, app]))).toEqual({
            texts: [[undefined, undefined], ["Do app", "De la app"]],
            colors: {button: "#FFD400"},
            colorsDark: {button: "#FFD400"},
            icon: "app",
        });
    });

    test("0 e false são escolha; valor inválido passa para o próximo", () => {
        const app = {type: "bottomsheet" as const, not_now_hide_seconds: 4, dismissible: true, image_url: "https://x.com/a.png"};
        const off = resolvePushPrompt([{not_now_hide_seconds: 0, dismissible: false}, app]);
        expect(off.notNow.hideAfterMs).toBe(0);
        expect(off.dismissible).toBe(false);
        const wrong = {type: "folha", not_now_hide_seconds: -1, dismissible: "nao", image_url: "http://x.com/b.png", colors: {button: "azul"}, screens: "index", overlay_opacity: 3};
        const settings = resolvePushPrompt([wrong as any, app]);
        expect(settings.type).toBe("bottomsheet");
        expect(settings.notNow.hideAfterMs).toBe(4000);
        expect(settings.dismissible).toBe(true);
        expect(settings.imageUrl).toBe("https://x.com/a.png");
        expect(settings.colors).toEqual({});
        expect(settings.screens).toEqual([]);
        expect(settings.overlayOpacity).toBe(0.5);
        for (const layer of ["bottomsheet", 5, [], true]) expect(resolvePushPrompt([layer as any]).type).toBe("native");
    });

    test("número em texto vale (o painel grava assim às vezes)", () => {
        expect(resolvePushPrompt([{type: "dialog", not_now_hide_seconds: "7" as any}]).notNow.hideAfterMs).toBe(7000);
        expect(resolvePushPrompt([{type: "dialog", not_now_hide_seconds: "" as any}]).notNow.hideAfterMs).toBe(5000);
    });

    test("língua e tamanho das letras: só o que faz sentido", () => {
        const {language, titleSize, messageSize} = resolvePushPrompt([{language: " pt ", title_size: 18, message_size: "14" as any}]);
        expect([language, titleSize, messageSize]).toEqual(["pt", 18, 14]);
        const none = resolvePushPrompt([{language: "", title_size: 0, message_size: -2}]);
        expect([none.language, none.titleSize, none.messageSize]).toEqual([undefined, undefined, undefined]);
    });

    test("native: nunca a cada entrada (o sistema só pergunta 2 vezes)", () => {
        expect(resolvePushPrompt([{type: "native", show_on: "entry"}]).showOn).toBe("open");
        expect(resolvePushPrompt([{show_on: "manual"}]).showOn).toBe("manual");
    });

    test("app que desligou o pedido da abertura: só quando ele chama, a não ser que o show_on diga", () => {
        expect(resolvePushPrompt([{type: "bottomsheet"}], {opensByItself: false}).showOn).toBe("manual");
        expect(resolvePushPrompt([{type: "bottomsheet", show_on: "entry"}], {opensByItself: false}).showOn).toBe("entry");
    });

    test("imagem: só nos formatos que têm imagem", () => {
        const image_url = "https://x.com/a.png";
        expect(resolvePushPrompt([{type: "bottomsheet", image_url}]).imageUrl).toBe(image_url);
        expect(resolvePushPrompt([{type: "notification", image_url}]).imageUrl).toBeUndefined();
        expect(resolvePushPrompt([{type: "dialog-text", image_url}]).imageUrl).toBeUndefined();
    });

    test("posição: aviso no alto ou embaixo; diálogo no meio; só texto onde o celular põe o dele", () => {
        const place = (type: "notification" | "dialog" | "dialog-text", position?: unknown) =>
            resolvePushPrompt([{type, position} as never]).position;
        expect(place("notification")).toBe("top");
        expect(place("notification", "bottom")).toBe("bottom");
        expect(place("notification", "center")).toBe("top");
        expect(place("dialog")).toBe("center");
        expect(place("dialog-text")).toBe("auto");
        for (const position of ["auto", "top", "center", "bottom"]) {
            expect(place("dialog", position)).toBe(position as never);
            expect(place("dialog-text", position)).toBe(position as never);
        }
        expect(place("dialog", "left")).toBe("center");
    });

    test("efeito do fundo e desfoque atrás: só o que existe, e o escuro do só texto é o do celular", () => {
        const look = (config: unknown) => {
            const {backgroundEffect, overlayBlur, overlayOpacity} = resolvePushPrompt([config as never]);
            return [backgroundEffect, overlayBlur, overlayOpacity];
        };
        expect(look({type: "bottomsheet"})).toEqual([undefined, 0, 0.5]);
        expect(look({type: "dialog-text"})).toEqual([undefined, 0, undefined]);
        expect(look({type: "dialog", background_effect: "none"})).toEqual(["none", 0, 0.5]);
        // Vidro e blur ficam cinza com o app escuro demais atrás.
        for (const effect of ["blur", "glass"]) expect(look({type: "dialog", background_effect: effect})).toEqual([effect, 0, undefined]);
        expect(look({type: "dialog", background_effect: "glass", overlay_opacity: 0.4})).toEqual(["glass", 0, 0.4]);
        expect(look({type: "dialog", background_effect: "vidro", overlay_blur: -5})).toEqual([undefined, 0, 0.5]);
        expect(look({type: "dialog-text", overlay_blur: "40", overlay_opacity: 0.3})).toEqual([undefined, 40, 0.3]);
        expect(look({type: "dialog", overlay_blur: 300})).toEqual([undefined, 100, 0.5]);
    });

    test("fundo e mensagem com vidro ou blur: só os de quem escolheu o efeito, ou de quem manda mais", () => {
        const app = {type: "bottomsheet" as const, colors: {background: "#FFFFFF", message: "#8E8E93", button: "#FFD400"}, colors_dark: {background: "#101010"}};
        const plain = resolvePushPrompt([{}, app]);
        expect([plain.colors.background, plain.colorsDark.background]).toEqual(["#FFFFFF", "#101010"]);
        const glass = resolvePushPrompt([{background_effect: "glass"}, app]);
        expect([glass.colors, glass.colorsDark]).toEqual([{button: "#FFD400"}, {}]);
        const tinted = resolvePushPrompt([{background_effect: "blur", colors: {background: "#0B57D0", message: "#FFFFFF"}}, app]);
        expect([tinted.colors, tinted.colorsDark]).toEqual([{button: "#FFD400", background: "#0B57D0", message: "#FFFFFF"}, {}]);
        // O app escolheu os dois, ou o efeito foi desligado de fora: a cor dele vale.
        expect(resolvePushPrompt([{}, {...app, background_effect: "glass"}]).colors.background).toBe("#FFFFFF");
        expect(resolvePushPrompt([{background_effect: "none"}, {...app, background_effect: "glass"}]).colors.background).toBe("#FFFFFF");
    });

    test("dialog-text: posição, fundo e escuro escolhidos para outro formato também não entram", () => {
        const app = {type: "bottomsheet" as const, position: "bottom" as const, background_effect: "blur" as const, overlay_opacity: 0.8, overlay_blur: 30};
        const look = ({position, backgroundEffect, overlayOpacity, overlayBlur}: ReturnType<typeof resolvePushPrompt>) => [position, backgroundEffect, overlayOpacity, overlayBlur];
        expect(look(resolvePushPrompt([{type: "dialog-text"}, app]))).toEqual(["auto", undefined, undefined, 0]);
        expect(look(resolvePushPrompt([{overlay_blur: 10}, {type: "dialog-text", position: "top"}, app]))).toEqual(["top", undefined, undefined, 10]);
        expect(look(resolvePushPrompt([{type: "dialog"}, app]))).toEqual(["bottom", "blur", 0.8, 30]);
    });

    test("telas: a rota como o RouteTracker guarda", () => {
        expect(normalizeRoute("/datas")).toBe("datas");
        expect(normalizeRoute("/")).toBe("index");
        expect(normalizeRoute("/noticias/1")).toBe("noticias-1");
        expect(resolvePushPrompt([{screens: ["/", "datas", 3 as any]}]).screens).toEqual(["index", "datas"]);
    });
});

describe("aparecer sozinho", () => {
    const allows = (config: any, history = {}, origin: "open" | "entry" = "entry", awayMs = 60_000) =>
        canShowByItself(resolvePushPrompt([{type: "bottomsheet", ...config}]), {...EMPTY_HISTORY, opens: 1, ...history}, origin, NOW, awayMs);

    test("o padrão: toda entrada, sem limite", () => {
        expect(allows({}, {}, "open")).toBe(true);
        expect(allows({}, {shows: 500, notNow: 500, lastShownAt: NOW - 1000})).toBe(true);
    });

    test("native e manual: nunca sozinho", () => {
        expect(allows({type: "native"}, {}, "open")).toBe(false);
        expect(allows({show_on: "manual"}, {}, "open")).toBe(false);
    });

    test("show_on open: na abertura sim, na volta não", () => {
        expect(allows({show_on: "open"}, {}, "open")).toBe(true);
        expect(allows({show_on: "open"})).toBe(false);
    });

    test("min_opens, max_shows, min_interval_hours e min_away_seconds", () => {
        expect(allows({min_opens: 3}, {opens: 2})).toBe(false);
        expect(allows({min_opens: 3}, {opens: 3})).toBe(true);
        expect(allows({max_shows: 2}, {shows: 1})).toBe(true);
        expect(allows({max_shows: 2}, {shows: 2})).toBe(false);
        expect(allows({min_interval_hours: 24}, {lastShownAt: NOW - DAY + 1})).toBe(false);
        expect(allows({min_interval_hours: 24}, {lastShownAt: NOW - DAY})).toBe(true);
        expect(allows({min_interval_hours: 24})).toBe(true); // nunca apareceu
        expect(allows({min_interval_hours: 24}, {lastShownAt: NOW + DAY})).toBe(true); // relógio que voltou para trás
        expect(allows({min_away_seconds: 120})).toBe(false);
        expect(allows({min_away_seconds: 30})).toBe(true);
        expect(allows({min_away_seconds: 120}, {}, "open", 0)).toBe(true); // na abertura não conta
    });

    test("Agora não: tirado no Remote Config ou no limite de toques", () => {
        const has = (config: any, notNow = 0) => hasNotNow(resolvePushPrompt([config]), {...EMPTY_HISTORY, notNow});
        expect(has({})).toBe(true);
        expect(has({not_now_enabled: false})).toBe(false);
        expect(has({not_now_limit: 2}, 1)).toBe(true);
        expect(has({not_now_limit: 2}, 2)).toBe(false);
        expect(has({}, 999)).toBe(true);
    });
});

describe("quem pede na abertura", () => {
    const asker = (remote: any, {hosted = true, opensByItself = true, app = {}} = {}) => {
        const config = freshModules({}, new Clock(), {remoteConfigUtils: {push_prompt: remote}})("push-prompt-config");
        config.setPushPromptHosted(hosted);
        config.setPushPromptOpensByItself(opensByItself);
        config.storePushPromptDefaults(app);
        return config.openingPushAsker();
    };

    test("native: o sistema; convite: ele; manual: ninguém; sem onde desenhar: o sistema", () => {
        expect(asker(undefined)).toBe("system");
        expect(asker({type: "bottomsheet"})).toBe("prompt");
        expect(asker(undefined, {app: {type: "dialog"}})).toBe("prompt");
        expect(asker({type: "native"}, {app: {type: "dialog"}})).toBe("system"); // o Remote Config volta para o de antes
        expect(asker({show_on: "manual"})).toBe("nobody");
        expect(asker({type: "bottomsheet"}, {hosted: false})).toBe("system");
        expect(asker({type: "bottomsheet"}, {opensByItself: false})).toBe("nobody");
    });
});
