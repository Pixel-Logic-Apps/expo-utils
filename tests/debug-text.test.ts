// O texto da tela de debug e do arquivo exportado (utils/debug-text.ts): o que é segredo não aparece, um valor de qualquer tipo
// vira texto sem lançar nem travar, e o arquivo junta os dados e o log.
import {describe, expect, test} from "bun:test";
import {clip, durationText, readable, redact, reportFileName, reportText, toRows, toText} from "../utils/debug-text";

describe("segredos", () => {
    test.each([
        ["chave do Google", `chave AIza${"a".repeat(35)} fim`, "chave [oculto] fim"],
        ["Bearer", "Authorization: Bearer abc.def-123456", "Authorization: Bearer [oculto]"],
        ["RevenueCat", `appl_${"A1".repeat(12)}`, "[oculto]"],
        ["JWT", "veio eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.assinatura ok", "veio [oculto] ok"],
        ["chave privada", "-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----", "[oculto]"],
        ["parâmetro de URL", "GET https://a.com/x?id=7&api_key=segredo&lang=pt", "GET https://a.com/x?id=7&api_key=[oculto]&lang=pt"],
        ["campo de JSON", '{"apiKey":"segredo123","nome":"Ana"}', '{"apiKey":"[oculto]","nome":"Ana"}'],
        ["campo de JSON formatado", '"x-api-key": "segredo123"', '"x-api-key": "[oculto]"'],
        ["campo que termina em key", '{"referrer_key":"abc","userKey":"abc"}', '{"referrer_key":"[oculto]","userKey":"[oculto]"}'],
        ["solto no log", "entrou com senha=abc e api_key: x1, ok", "entrou com senha=[oculto] e api_key: [oculto], ok"],
        ["JSON dentro de texto", String.raw`{\"senha\":\"segredo123\"}`, String.raw`{\"senha\":\"[oculto]\"}`],
    ])("%s", (_name, text, clean) => expect(redact(text)).toBe(clean));

    test("o que serve para achar o defeito continua", () => {
        const text = '{"bloco":"ca-app-pub-0000000000000000/1234567890","pacote":"com.exemplo.app","token_count":3,"key":"pt","amigo_secreto":"Ana"}';
        expect(redact(text)).toBe(text);
        expect(redact("amigo secreto: Ana, access_token: undefined")).toBe("amigo secreto: Ana, access_token: undefined");
    });

    test("do aparelho e do app: nome de segredo esconde o valor, e o JSON guardado como texto abre", () => {
        expect(readable({"@auth_token": "abc123", "@visitas": "12", "@prefs": '{"tema":"escuro"}', vazio: null, "@jwt": ""})).toEqual({
            "@auth_token": "[oculto]",
            "@visitas": "12",
            "@prefs": {tema: "escuro"},
            vazio: null,
            "@jwt": "",
        });
        expect(readable({"@owner_key": "abc", amigos_secretos: "3"})).toEqual({"@owner_key": "[oculto]", amigos_secretos: "3"});
    });

    test("nome de segredo dentro do objeto, no arquivo e no log: texto curto, número de senha e lista", () => {
        const data = {senha: "1234", pin_senha: 1234, tokens: ["a", "b"], appSecret: {a: 1}, max_tokens: 4000, pede_senha: true, secreto: "Ana"};
        const clean = {senha: "[oculto]", pin_senha: "[oculto]", tokens: "[oculto]", appSecret: "[oculto]", max_tokens: 4000, pede_senha: true, secreto: "Ana"};
        expect(JSON.parse(toText(data))).toEqual(clean);
        expect(JSON.parse(toRows({conta: data})[0].value)).toEqual(clean);
    });

    test("uma imagem de 2 MB guardada não trava a tela", () => {
        const image = "QUJDRA".repeat(350_000);
        const startedAt = performance.now();
        expect(toRows(readable({foto: JSON.stringify({uri: image})}))[0].value).toContain(image);
        expect(performance.now() - startedAt).toBeLessThan(500);
    });
});

describe("um valor em texto", () => {
    test("texto, número, nada e função", () => {
        expect([toText("oi"), toText(3), toText(undefined), toText(null), toText(function abre() {})]).toEqual(["oi", "3", "undefined", "null", "[função abre]"]);
    });

    test("erro: mensagem, começo da pilha e código", () => {
        const error = Object.assign(new Error("sem rede"), {code: "messaging/unknown"});
        error.stack = `Error: sem rede\n${Array.from({length: 30}, (_, i) => `    at f${i}`).join("\n")}`;
        const text = toText(error);
        expect(text.startsWith("Error: sem rede")).toBe(true);
        expect(text.split("\n")).toHaveLength(8);
        expect(text.endsWith("[messaging/unknown]")).toBe(true);
    });

    test("erro cuja pilha não traz a mensagem", () => {
        const error = new TypeError("undefined is not a function");
        error.stack = "    at f (address at index.android.bundle:1:2)";
        expect(toText(error)).toContain("TypeError: undefined is not a function");
    });

    test("objeto que aponta para ele mesmo, bigint e erro dentro", () => {
        const loop: any = {n: 10n, erro: new Error("dentro")};
        loop.eu = loop;
        const text = toText(loop);
        expect(text).toContain('"n":"10"');
        expect(text).toContain("dentro");
        expect(text).toContain('"eu":"[repetido]"');
    });

    test("objeto que lança ao ser lido", () => {
        const bad = Object.defineProperty({}, "x", {enumerable: true, get: () => { throw new Error("não"); }});
        expect(toText(bad)).toBe("[object Object]");
    });

    test("lista e objeto enormes saem cortados, e rápido", () => {
        expect(toText(Array.from({length: 500}, (_, i) => i))).toContain("… +450");
        expect(toText(Object.fromEntries(Array.from({length: 5000}, (_, i) => [`c${i}`, i])))).toEndWith('"c199":199,"…":"+4800"}');
        const huge = Object.fromEntries(Array.from({length: 200}, (_, i) => [`a${i}`, Array.from({length: 50}, () => ({b: {c: {d: "x".repeat(50)}}}))]));
        const startedAt = performance.now();
        toText(huge);
        expect(performance.now() - startedAt).toBeLessThan(200);
    });

    test("bytes viram só o tamanho", () => expect(toText({chave: new Uint8Array(64)})).toBe('{"chave":"[64 bytes]"}'));

    test("corte diz quanto ficou de fora", () => expect(clip("abcdef", 4)).toBe("abcd… (+2 caracteres)"));
});

describe("linhas e arquivo", () => {
    test("cada tipo de valor; o que é undefined não entra; segredo oculto", () => {
        const rows = toRows({ligado: true, desligado: false, nada: null, vazio: "", some: undefined, lista: {a: 1}, sem: {}, url: "https://a.com?token=abc", dia: new Date(NaN)});
        expect(rows).toEqual([
            {label: "ligado", value: "sim"},
            {label: "desligado", value: "não"},
            {label: "nada", value: "—"},
            {label: "vazio", value: "(vazio)"},
            {label: "lista", value: '{\n  "a": 1\n}'},
            {label: "sem", value: "(vazio)"},
            {label: "url", value: "https://a.com?token=[oculto]"},
            {label: "dia", value: "—"},
        ]);
    });

    test("texto longo e lista longa entram inteiros nas linhas", () => {
        const [text, list] = toRows({texto: "x".repeat(50_000), lista: Array.from({length: 300}, (_, i) => i)});
        expect(text.value).toHaveLength(50_000);
        expect(list.value).toContain("299");
    });

    test("os dados primeiro, depois o log do mais antigo para o mais novo", () => {
        const text = reportText("App 1.0 (2)", Date.UTC(2026, 0, 2), [{title: "App", rows: [{label: "Versão", value: "1.0"}, {label: "Config", value: "{\n}"}]}], [
            {id: 1, at: 0, kind: "log", text: "primeira"},
            {id: 2, at: 1, kind: "error", text: "segunda"},
        ]);
        expect(text).toContain("Versão: 1.0\nConfig:\n{\n}\n");
        expect(text).toContain("LOG (2 linhas)");
        expect(text.indexOf("Versão")).toBeLessThan(text.indexOf("primeira"));
        expect(text.indexOf("primeira")).toBeLessThan(text.indexOf("ERRO"));
    });

    test("nome do arquivo sem acento nem espaço", () => {
        expect(reportFileName("Guia Pé de Meia", "1.1.0", "10", new Date(2026, 11, 23, 9, 5).getTime())).toBe("debug-guia-pe-de-meia-1.1.0-10-20261223-0905.txt");
        expect(reportFileName("日本", "", "", new Date(2026, 0, 1, 0, 0).getTime())).toBe("debug-20260101-0000.txt");
    });

    test("tempo aberto", () => expect([durationText(4_400), durationText(125_000), durationText(7_260_000)]).toEqual(["4 s", "2 min 5 s", "2 h 1 min"]));
});
