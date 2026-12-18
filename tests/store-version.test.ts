// Leitura da versão na página do Google Play (utils/store-version.ts), contra páginas REAIS gravadas em 18/12/2026
// (tests/fixtures/play-store: só o bloco de dados do app, sem alteração; a página de app não publicado, inteira).
import {expect, test} from "bun:test";
import {readFileSync} from "fs";
import {join} from "path";
import {jspbField, parsePlayStoreVersion} from "../utils/store-version";

const page = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "play-store", name), "utf8");
// A regex que a lib usava até a 1.5.11.
const oldRegex = (html: string) => html.match(/"141":\[\[\["([^"]+)"/)?.[1] ?? null;

test("campo com rótulo (o que a 1.5.11 já lia): a mesma versão de antes", () => {
    const html = page("rotulo.html");
    expect(oldRegex(html)).toBe("1.0.0");
    expect(parsePlayStoreVersion(html)).toEqual({version: "1.0.0", reason: "ok"});
});

test("campo por posição (a 1.5.11 voltava vazia): acha a versão", () => {
    const html = page("posicao.html");
    expect(html.includes('"141":')).toBe(false);
    expect(oldRegex(html)).toBeNull();
    expect(parsePlayStoreVersion(html)).toEqual({version: "1.4.0", reason: "ok"});
});

test('"Varia de acordo com o dispositivo": sem versão, com o motivo', () => {
    expect(parsePlayStoreVersion(page("varia.html"))).toEqual({version: null, reason: "varies"});
});

test("app não publicado (página 404), vazio e lixo: sem versão e sem lançar", () => {
    expect(parsePlayStoreVersion(page("nao-publicado.html"))).toEqual({version: null, reason: "no_data"});
    for (const html of ["", null, undefined, 42, "<html></html>"]) {
        expect(parsePlayStoreVersion(html)).toEqual({version: null, reason: "no_data"});
    }
});

test("bloco quebrado ou de outro formato antes do bloco do app não atrapalha", () => {
    const before =
        "<script>AF_initDataCallback({key: 'ds:1', hash: '1', data:[1,2,, sideChannel: {}});</script>" +
        "<script>AF_initDataCallback({key: 'ds:2', hash: '2', data:null, sideChannel: {}});</script>" +
        "<script>AF_initDataCallback({key: 'ds:3', hash: '3', data:[[\"x\"],[1,2,3]], sideChannel: {}});</script>";
    expect(parsePlayStoreVersion(before + page("posicao.html"))).toEqual({version: "1.4.0", reason: "ok"});
    expect(parsePlayStoreVersion(before)).toEqual({version: null, reason: "not_found"});
});

test("o Google mudou o embrulho dos blocos: as reservas ainda acham a versão", () => {
    // O mesmo conteúdo com outro nome de função em volta: a leitura por bloco não acha nada.
    const rename = (html: string) => html.replace("AF_initDataCallback(", "AF_outroNome(");
    expect(parsePlayStoreVersion(rename(page("rotulo.html")))).toEqual({version: "1.0.0", reason: "ok"});
    expect(parsePlayStoreVersion(rename(page("posicao.html")))).toEqual({version: "1.4.0", reason: "ok"});
    expect(parsePlayStoreVersion(rename(page("varia.html"))).version).toBeNull();
});

test("jspbField: por posição, com rótulo e ausente", () => {
    expect(jspbField(["a", "b", "c"], 2)).toBe("b");
    expect(jspbField(["a", null, {"7": "g"}], 7)).toBe("g");
    expect(jspbField(["a", null, {"7": "g"}], 3)).toBeUndefined(); // a posição 3 é o objeto dos rótulos, não um campo
    expect(jspbField(["a", null, "c"], 2)).toBeUndefined();
    expect(jspbField(["a"], 9)).toBeUndefined();
    expect(jspbField(null, 1)).toBeUndefined();
});
