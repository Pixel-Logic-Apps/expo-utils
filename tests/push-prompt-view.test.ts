// O convite das notificações pronto para desenhar (utils/push-prompt-view.ts): textos por língua e por situação, cores do tema
// e o que o iPhone tem de diferente.
import {describe, expect, mock, test} from "bun:test";

mock.module("react-native", () => ({NativeModules: {}}));

const {translations} = await import("../utils/i18n");
const {resolvePushPrompt} = await import("../utils/push-prompt-config");
const {buildPushPromptView, contrast} = await import("../utils/push-prompt-view");

const view = (config: any = {}, input: any = {}) =>
    buildPushPromptView({
        settings: resolvePushPrompt([{type: "bottomsheet", ...config}, ...(input.layers ?? [])]),
        permission: "can_ask",
        os: "android",
        language: "pt-BR",
        appName: "Meu App",
        systemDark: false,
        ...input,
    });

describe("textos", () => {
    test("da lib, na língua do aparelho, com o nome do app", () => {
        const {title, message, button, notNow} = view();
        expect([title, message, button, notNow]).toEqual(["Ative as notificações", "Receba as novidades do Meu App assim que saírem.", "Ativar notificações", "Agora não"]);
        expect(view({}, {language: "es-419"}).title).toBe("Activa las notificaciones");
        expect(view({}, {language: "tr-TR"}).title).toBe("Turn on notifications"); // sem tradução: inglês
    });

    test("iPhone: o botão antes do pedido do sistema é neutro; nos ajustes, diz o que faz", () => {
        for (const language of Object.keys(translations)) {
            const prompt = translations[language].pushPrompt;
            for (const type of ["notification", "bottomsheet", "fullscreen", "dialog", "dialog-text"]) {
                expect(view({type}, {os: "ios", language}).button).toBe(prompt.iosButton);
            }
            expect(view({}, {os: "ios", language, permission: "blocked"}).button).toBe(prompt.settingsButton);
        }
        expect(view({}, {os: "ios"}).button).toBe("Continuar");
        expect(view({button_text: "Quero receber"}, {os: "ios"}).button).toBe("Quero receber");
    });

    test("o sistema não pergunta mais: convida a ligar nos ajustes", () => {
        const blocked = view({}, {permission: "blocked"});
        expect(blocked.title).toBe("Ative as notificações");
        expect(blocked.message).toBe("Para receber os avisos, ligue as notificações do Meu App nos ajustes do celular.");
        expect(blocked.button).toBe("Abrir ajustes");
        // O texto do pedido não serve aqui (o botão não ativa nada); o título serve.
        const mine = view({title: "Não perca nada", message: "Toque em Ativar", button_text: "Ativar"}, {permission: "blocked"});
        expect([mine.title, mine.message, mine.button]).toEqual(["Não perca nada", blocked.message, "Abrir ajustes"]);
        const all = view({settings_title: "T", settings_message: "M", settings_button_text: "B"}, {permission: "blocked"});
        expect([all.title, all.message, all.button]).toEqual(["T", "M", "B"]);
    });

    test("quem vence: a língua com região, a língua, o geral; e a camada de cima antes da de baixo", () => {
        const texts = {pt: {title: "pt"}, "pt-BR": {title: "pt-BR"}, en: {title: "en"}};
        expect(view({texts, title: "geral"}).title).toBe("pt-BR");
        expect(view({texts: {pt: {title: "pt"}}, title: "geral"}).title).toBe("pt");
        expect(view({texts: {en: {title: "en"}}, title: "geral"}).title).toBe("geral");
        expect(view({texts: {pt_br: {title: "sublinhado"}}}).title).toBe("sublinhado");
        // O Remote Config só trocou o título: a mensagem continua a do app.
        const merged = view({title: "do Remote Config"}, {layers: [{texts: {pt: {title: "do app", message: "mensagem do app"}}}]});
        expect([merged.title, merged.message]).toEqual(["do Remote Config", "mensagem do app"]);
    });

    test("{app} vale em qualquer texto, e o título diz onde ele está", () => {
        const custom = view({title: "{app}: avisos", message: "do {app} e do {app}", button_text: "Ligar {app}"});
        expect([custom.title, custom.message, custom.button]).toEqual(["Meu App: avisos", "do Meu App e do Meu App", "Ligar Meu App"]);
        expect(custom.titleParts).toEqual([{text: "Meu App", app: true}, {text: ": avisos", app: false}]);
    });

    test("só texto: fala como o diálogo do sistema em cada um", () => {
        const android = view({type: "dialog-text"});
        expect([android.title, android.message, android.button, android.notNow]).toEqual(["Permitir que o app Meu App envie notificações?", "", "Permitir", "Não permitir"]);
        expect(android.titleParts.filter((part) => part.app)).toEqual([{text: "Meu App", app: true}]);
        const ios = view({type: "dialog-text"}, {os: "ios"});
        expect(ios.title).toBe("O app Meu App deseja enviar notificações");
        expect(ios.message).toContain("alertas, sons e avisos nos ícones");
        expect([ios.button, ios.notNow, ios.icon]).toEqual(["Continuar", "Agora não", "none"]);
        expect(view({type: "dialog-text"}, {permission: "blocked"}).button).toBe("Abrir ajustes");
    });

    test("as 12 línguas têm tudo, e o nome do app entra onde precisa", () => {
        expect(Object.keys(translations).length).toBe(12);
        for (const [language, {pushPrompt}] of Object.entries(translations)) {
            const {android, ios, ...own} = pushPrompt;
            for (const text of [...Object.values(own), ...Object.values(android), ...Object.values(ios)]) expect(text.trim()).not.toBe("");
            for (const text of [pushPrompt.message, pushPrompt.settingsMessage, android.title, ios.title]) expect(`${language}: ${text}`).toContain("{app}");
            expect(view({}, {language}).rtl).toBe(language === "ar");
        }
    });

    test("direção do texto: pelo que está escrito, e não pela língua do celular", () => {
        expect(view({}, {language: "he"}).rtl).toBe(false); // sem tradução: inglês
        expect(view({texts: {he: {title: "הפעלת התראות"}}}, {language: "he"}).rtl).toBe(true);
        expect(view({title: "“{app}” يريد إرسال إشعارات"}, {language: "ar"}).rtl).toBe(true);
        expect(view({title: "🔔 10 novidades"}, {language: "ar"}).rtl).toBe(false);
        expect(view({title: "🔔 10 إشعارات"}, {language: "pt"}).rtl).toBe(true);
        expect(view({title: "通知をオンにしましょう"}, {language: "ar"}).rtl).toBe(false);
    });
});

describe("cores", () => {
    test("claro e escuro; o theme manda no tema do celular", () => {
        expect(view().colors.background).toBe("#FFFFFF");
        expect(view({}, {systemDark: true}).colors).toMatchObject({background: "#1C1C1E", title: "#FFFFFF"});
        expect(view({theme: "light"}, {systemDark: true}).dark).toBe(false);
        expect(view({theme: "dark"}).dark).toBe(true);
    });

    test("a cor do app no botão, no sino e no Agora não, com letra que dá para ler", () => {
        const {colors} = view({}, {seedColor: "#0B57D0"});
        expect(colors).toMatchObject({button: "#0B57D0", button_text: "#FFFFFF", icon_background: "#0B57D0", icon: "#FFFFFF", not_now: "#0B57D0"});
        const yellow = view({}, {seedColor: "#FFD400"}).colors;
        expect(yellow).toMatchObject({button: "#FFD400", button_text: "#000000", icon: "#000000"});
        expect(yellow.not_now).toBe("#000000"); // amarelo no branco não se lê
        expect(view({}, {seedColor: "azul"}).colors.button).toBe("#1582EC");
    });

    test("no escuro: a cor de marca das colors continua; fundo e textos, só das colors_dark", () => {
        const colors = {button: "#FFD400", button_text: "#111111", background: "#FFF8E1", title: "#222222", icon_background: "#004A8F"};
        expect(view({colors}).colors).toMatchObject(colors);
        const dark = view({colors}, {systemDark: true}).colors;
        expect(dark).toMatchObject({button: "#FFD400", button_text: "#111111", icon_background: "#004A8F", background: "#1C1C1E", title: "#FFFFFF"});
        const own = view({colors, colors_dark: {background: "#101820", button: "#80B4FF"}}, {systemDark: true}).colors;
        expect(own).toMatchObject({background: "#101820", button: "#80B4FF", icon_background: "#004A8F"});
        // Botão trocado no escuro sem a cor da letra: vale a que se lê, e não a do claro.
        expect(contrast(own.button_text, own.button)).toBeGreaterThan(3);
    });

    test("fundo escolhido sem as cores do texto: letra que dá para ler", () => {
        const blue = view({colors: {background: "#0B2A5B"}}).colors;
        expect([blue.title, blue.message]).toEqual(["#FFFFFF", "#FFFFFF"]);
        expect(contrast(blue.not_now, blue.background)).toBeGreaterThan(3);
        expect(view({colors: {background: "#ffe"}}).colors.title).toBe("#000000");
    });

    test("o ícone de cada formato", () => {
        expect(view().icon).toBe("bell");
        expect(view({type: "notification"}).icon).toBe("app");
        expect(view({type: "dialog-text"}).icon).toBe("bell");
        expect(view({icon: "none"}).icon).toBe("none");
        expect(view({type: "dialog-text", icon: "app"}, {os: "ios"}).icon).toBe("app");
    });
});
