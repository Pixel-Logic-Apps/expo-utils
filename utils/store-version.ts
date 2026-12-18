// Versão publicada lida da página do Google Play, para a trava de anúncios por versão da loja
// (Utils.disableAdsIfBuildIsNewerThanStore). Módulo-folha: não importa nada, e o teste roda no bun contra páginas
// reais gravadas (tests/fixtures/play-store).
//
// A página traz os dados em blocos `AF_initDataCallback({key: 'ds:N', hash: '…', data:<JSON>, sideChannel: {}});`.
// Os detalhes do app ficam em data[1][2], uma mensagem gravada como lista: o campo N fica na posição N-1. O campo
// 141 é [[["<versão>"]], [[[<SDK alvo>]], [[[<SDK mínimo>, "<Android mínimo>"]]]]].
// O Google grava o MESMO campo de dois jeitos, conforme quantos campos do fim da lista a página do app preenche:
//   com rótulo:  [ …113 posições…, {"137": …, "141": [[["1.0.0"]], …], "146": …} ]
//   por posição: [ …, null, null, null, [[["1.0.0"]], …], null, … ]   (155 posições ou mais, sem o objeto no fim)
// Até a 1.5.11 a lib só achava o jeito com rótulo (regex `"141":`): na página por posição a leitura voltava vazia
// e a trava desligava os anúncios de um app já publicado, sem aviso.

export type PlayStoreVersionReason =
    | "ok" // achou a versão
    | "varies" // o campo existe sem versão: a loja mostra "Varia de acordo com o dispositivo"
    | "no_data" // página sem os blocos de dados (app não publicado, página de consentimento, bloqueio)
    | "not_found"; // blocos de dados sem o campo: o Google mudou a página
export type PlayStoreVersion = {version: string | null; reason: PlayStoreVersionReason};

const VERSION_FIELD = 141;
const DATA_BLOCK = /AF_initDataCallback\(\{key: '[^']+', hash: '[^']*', data:/g;
const DATA_BLOCK_END = ", sideChannel: {}});";
// Reservas, para o dia em que o Google mudar o embrulho dos blocos: a regex de antes (com rótulo) e a forma do
// campo (versão seguida do SDK alvo e do SDK mínimo), que não depende do rótulo nem da posição.
const LABEL_RE = /"141":\[\[\["([^"]+)"/;
const SHAPE_RE = /\[\[\["(\d[^"]{0,39})"\]\],\[\[\[\d+\]\],\[\[\[\d+,"[^"]*"\]\]\]\]\]/;

/** Campo `n` (a partir de 1) de uma mensagem gravada como lista: na posição n-1 ou no objeto do fim. */
export const jspbField = (message: unknown, n: number): unknown => {
    if (!Array.isArray(message)) return undefined;
    const last = message[message.length - 1];
    const labeled = last !== null && typeof last === "object" && !Array.isArray(last) ? (last as Record<string, unknown>) : null;
    const positions = labeled ? message.length - 1 : message.length;
    if (n - 1 < positions && message[n - 1] != null) return message[n - 1];
    return labeled?.[String(n)] ?? undefined;
};

const asVersion = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const version = value.trim();
    return version && version.length <= 40 ? version : null;
};

/** Versão publicada, lida do HTML da página do app no Google Play. Nunca lança. */
export const parsePlayStoreVersion = (html: unknown): PlayStoreVersion => {
    if (typeof html !== "string" || !html) return {version: null, reason: "no_data"};
    let blocks = 0;
    let sawField = false;
    DATA_BLOCK.lastIndex = 0;
    while (DATA_BLOCK.exec(html)) {
        const start = DATA_BLOCK.lastIndex;
        const end = html.indexOf(DATA_BLOCK_END, start);
        if (end < 0) continue;
        blocks += 1;
        let data: any;
        try {
            data = JSON.parse(html.slice(start, end));
        } catch {
            continue;
        }
        const field: any = jspbField(data?.[1]?.[2], VERSION_FIELD);
        if (!Array.isArray(field)) continue;
        sawField = true;
        const version = asVersion(field[0]?.[0]?.[0]);
        if (version) return {version, reason: "ok"};
    }
    const version = asVersion(html.match(LABEL_RE)?.[1]) ?? asVersion(html.match(SHAPE_RE)?.[1]);
    if (version) return {version, reason: "ok"};
    if (sawField) return {version: null, reason: "varies"};
    return {version: null, reason: blocks ? "not_found" : "no_data"};
};
