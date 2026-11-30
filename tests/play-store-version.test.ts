// Leitura da versão publicada na Google Play (utils/play-store-version.ts), com trechos reais da página nas duas formas
// em que ela escreve a versão. Até a 1.5.9 a lib só lia a forma com rótulo, e ficha com notas da versão vem na outra.
import {describe, expect, test} from "bun:test";
import {parsePlayStoreVersion, playStoreUrl} from "../utils/play-store-version";
import {
    PLAY_PAGE_LABEL,
    PLAY_PAGE_NO_VERSION,
    PLAY_PAGE_NOT_FOUND,
    PLAY_PAGE_POSITION,
    PLAY_PAGE_POSITION_NOTES,
    PLAY_PAGE_VERSION_TEXT,
} from "./helpers/play-store-fixtures";

// O que a lib usava até a 1.5.9.
const readerUpTo159 = (html: string) => html.match(/"141":\[\[\["([^"]+)"/)?.[1] ?? null;

describe("parsePlayStoreVersion", () => {
    test("forma com rótulo (ficha sem notas da versão)", () => {
        expect(parsePlayStoreVersion(PLAY_PAGE_LABEL)).toBe("1.7.1");
        expect(readerUpTo159(PLAY_PAGE_LABEL)).toBe("1.7.1");
    });

    test("forma por posição, ficha com notas da versão: a que a 1.5.9 não lia", () => {
        expect(PLAY_PAGE_POSITION_NOTES).toContain("Fresh new look"); // as notas da versão estão na página
        expect(readerUpTo159(PLAY_PAGE_POSITION_NOTES)).toBeNull();
        expect(parsePlayStoreVersion(PLAY_PAGE_POSITION_NOTES)).toBe("1.2.0");
    });

    test("forma por posição sem notas da versão (outro campo vizinho preenchido)", () => {
        expect(readerUpTo159(PLAY_PAGE_POSITION)).toBeNull();
        expect(parsePlayStoreVersion(PLAY_PAGE_POSITION)).toBe("1.2.1");
    });

    test("versão que não é só números sai como está na página", () => {
        expect(parsePlayStoreVersion(PLAY_PAGE_VERSION_TEXT)).toBe("354.12 - Stable");
    });

    test('app com versão "varia por aparelho": a página não traz a versão', () => {
        expect(parsePlayStoreVersion(PLAY_PAGE_NO_VERSION)).toBeNull();
    });

    test("app fora da loja (página 404)", () => {
        expect(PLAY_PAGE_NOT_FOUND).toContain("Not Found");
        expect(parsePlayStoreVersion(PLAY_PAGE_NOT_FOUND)).toBeNull();
    });

    test("entrada vazia ou que não é texto", () => {
        expect(parsePlayStoreVersion("")).toBeNull();
        expect(parsePlayStoreVersion(undefined)).toBeNull();
        expect(parsePlayStoreVersion(null)).toBeNull();
        expect(parsePlayStoreVersion({})).toBeNull();
    });

    test("com as duas formas na mesma página, vale o rótulo", () => {
        expect(parsePlayStoreVersion(PLAY_PAGE_POSITION_NOTES + PLAY_PAGE_LABEL)).toBe("1.7.1");
    });
});

test("playStoreUrl: a página do app, sem parâmetros (o Google escolhe país e língua pelo aparelho)", () => {
    expect(playStoreUrl("com.exemplo.app")).toBe("https://play.google.com/store/apps/details?id=com.exemplo.app");
});
