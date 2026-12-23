// O log na memória e a porta da tela de debug (utils/debug-log.ts).
import {beforeEach, expect, jest, setSystemTime, test} from "bun:test";
import {
    addDebugHost,
    addDebugSection,
    closeDebugScreen,
    debugLog,
    debugTap,
    debugTapAt,
    getDebugLines,
    getDebugSections,
    getDebugVersion,
    isDebugUnlocked,
    isDebugOpenAt,
    openDebugScreen,
    subscribeDebugDoor,
    subscribeDebugLog,
    unlockDebug,
} from "../utils/debug-log";
import {md5} from "../utils/md5";

const last = () => getDebugLines()[getDebugLines().length - 1];
const tap = (times: number, gapMs: number, press = debugTap) => {
    for (let i = 0; i < times; i++) {
        setSystemTime(Date.now() + gapMs);
        press();
    }
};

beforeEach(() => {
    (globalThis as any).remoteConfigUtils = undefined;
    closeDebugScreen();
    setSystemTime(Date.now() + 60_000);
});

test("uma linha junta os pedaços e esconde segredo", () => {
    debugLog("net", "GET", "https://a.com?key=abc", {status: 200});
    expect(last()).toMatchObject({kind: "net", text: 'GET https://a.com?key=[oculto] {"status":200}'});
});

test("texto enorme: diz quanto ficou de fora, e meio segredo não aparece", () => {
    debugLog("log", `${`AIza${"b".repeat(35)} `.repeat(90)}senha=${"z".repeat(1000)}`);
    expect(last().text).toBe(`${"[oculto] ".repeat(90)}… (+2606 caracteres)`);
    debugLog("log", "x".repeat(90_000));
    expect(last().text).toBe("… (+88000 caracteres)");
});

test("guarda só as últimas linhas", () => {
    for (let i = 0; i < 4000; i++) debugLog("log", `linha ${i}`);
    expect(getDebugLines().length).toBeLessThanOrEqual(3300);
    expect(last().text).toBe("linha 3999");
});

test("um getter que escreve no log não entra em laço", () => {
    const noisy = Object.defineProperty({}, "x", {enumerable: true, get: () => (debugLog("warn", "de dentro"), 1)});
    debugLog("log", noisy);
    expect(last().text).toBe('{"x":1}');
});

test("com a tela fechada nenhum timer sai; aberta, uma rajada avisa uma vez", () => {
    jest.useFakeTimers();
    try {
        debugLog("log", "ninguém ouve");
        expect(jest.getTimerCount()).toBe(0);
        let calls = 0;
        const stop = subscribeDebugLog(() => calls++);
        const before = getDebugVersion();
        for (let i = 0; i < 50; i++) debugLog("log", i);
        expect(calls).toBe(0);
        jest.advanceTimersByTime(400);
        expect(calls).toBe(1);
        expect(getDebugVersion()).toBe(before + 1);
        stop();
    } finally {
        jest.useRealTimers();
    }
});

test("sem onde desenhar, não abre", () => expect(openDebugScreen()).toBe(false));

test("5 toques seguidos abrem; 4, ou devagar, não", () => {
    const remove = addDebugHost("a");
    tap(4, 200);
    expect(isDebugOpenAt("a")).toBe(false);
    tap(1, 200);
    expect(isDebugOpenAt("a")).toBe(true);
    closeDebugScreen();
    tap(20, 900);
    expect(isDebugOpenAt("a")).toBe(false);
    remove();
});

test("senha: a errada não abre; a do Remote Config vale; o que não é md5 não vale; a certa fica até o app fechar", () => {
    const setPassword = (value?: string) => ((globalThis as any).remoteConfigUtils = {debug_screen_password_md5: value});
    for (const value of [undefined, md5("expo-utils:de-teste"), "de-teste", ""]) {
        setPassword(value);
        expect([unlockDebug(""), unlockDebug("errada"), isDebugUnlocked()]).toEqual([false, false, false]);
    }
    setPassword("de-teste");
    expect(unlockDebug("de-teste")).toBe(false);
    setPassword(md5("expo-utils:de-teste").toUpperCase());
    expect(unlockDebug(" de-teste ")).toBe(true);
    expect(isDebugUnlocked()).toBe(true);
});

test("Remote Config desliga", () => {
    const remove = addDebugHost("a");
    (globalThis as any).remoteConfigUtils = {debug_screen_enabled: false};
    tap(10, 200);
    expect(openDebugScreen()).toBe(false);
    (globalThis as any).remoteConfigUtils = {};
    expect(openDebugScreen()).toBe(true);
    remove();
});

test("abre num lugar só: no último montado, ou no da versão tocada", () => {
    let changes = 0;
    const stop = subscribeDebugDoor(() => changes++);
    const removeRoot = addDebugHost("raiz");
    const removeModal = addDebugHost("janela");
    const open = () => ["raiz", "janela", "versao"].filter(isDebugOpenAt);
    openDebugScreen();
    expect(open()).toEqual(["janela"]);
    closeDebugScreen();
    tap(5, 200, () => debugTapAt("versao"));
    expect(open()).toEqual(["versao"]);
    closeDebugScreen();
    removeModal();
    openDebugScreen();
    expect(open()).toEqual(["raiz"]);
    expect(changes).toBe(5);
    removeRoot();
    stop();
});

test("seção do app: o mesmo título troca, e tirar a velha não tira a nova", () => {
    const removeOld = addDebugSection("Conta", () => ({a: 1}));
    const read = () => ({a: 2});
    const removeNew = addDebugSection("Conta", read);
    removeOld();
    expect(getDebugSections()).toEqual([["Conta", read]]);
    removeNew();
    expect(getDebugSections()).toEqual([]);
});
