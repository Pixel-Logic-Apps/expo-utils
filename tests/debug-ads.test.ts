// O que a tela de debug anota dos anúncios (utils/debug-ads.ts), com os eventos no formato do react-native-google-mobile-ads.
import {expect, test} from "bun:test";
import {getAdStats, noteAd, statsText} from "../utils/debug-ads";
import {getDebugLines} from "../utils/debug-log";

const UNIT = "ca-app-pub-0000000000000000/1111111111";
const last = () => getDebugLines()[getDebugLines().length - 1].text;
const rows = [
    {adSourceName: "Rede A", latencyMillis: 210, adError: {code: 3, message: "No fill."}},
    {adSourceName: "Rede B", latencyMillis: 640, adError: null},
];

test("carregou: a rede que serviu e a cascata", () => {
    noteAd("interstitial", UNIT, {type: "loaded", data: {responseInfo: {loadedAdapterResponse: rows[1], adapterResponses: rows}}});
    expect(last()).toBe("interstitial …/1111111111 carregou · Rede A: No fill. (3) em 210 ms · Rede B: ok em 640 ms");
});

test("falhou: motivo, mensagem e cascata também quando ela vem como texto", () => {
    noteAd("interstitial", UNIT, {type: "error", error: {code: "no-fill", reason: "no-fill", message: "Sem anúncio", responseInfoJson: JSON.stringify({adapterResponses: [rows[0]]})}});
    expect(last()).toBe("interstitial …/1111111111 falhou · no-fill: Sem anúncio · Rede A: No fill. (3) em 210 ms");
});

test("abriu, apareceu, tocaram, rendeu e fechou; a conta do bloco soma, e abrir com aparecer é uma vez só", () => {
    noteAd("interstitial", UNIT, {type: "opened"});
    noteAd("interstitial", UNIT, {type: "impression"});
    noteAd("interstitial", UNIT, {type: "clicked"});
    noteAd("interstitial", UNIT, {type: "paid", data: {value: 0.0012, currency: "USD", precision: 1}});
    expect(last()).toBe("interstitial …/1111111111 rendeu · 0.001200 USD");
    noteAd("interstitial", UNIT, {type: "closed"});
    const [entry] = getAdStats();
    expect(statsText(entry)).toBe("carregou 1 · falhou 1 · apareceu 1 · toques 1 · rendeu 0.001200 USD · última rede Rede B · último erro no-fill: Sem anúncio");
});

test("evento sem dados, sem bloco ou estranho não lança", () => {
    noteAd("banner", undefined, {type: "loaded"});
    expect(last()).toBe("banner sem bloco carregou");
    noteAd("banner", UNIT, {type: "error", error: new Error("caiu")});
    expect(last()).toBe("banner …/1111111111 falhou · caiu");
    noteAd("banner", UNIT, {type: "novidade", data: "texto"});
    expect(last()).toBe("banner …/1111111111 novidade");
    noteAd("banner", UNIT, {type: "error", error: {responseInfoJson: "{quebrado"}});
    expect(last()).toBe("banner …/1111111111 falhou · sem motivo");
});
