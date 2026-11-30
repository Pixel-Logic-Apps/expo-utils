// Confere, na Google Play de verdade, se a lib consegue ler a versão publicada de cada app. A trava da loja
// (Utils.disableAdsIfBuildIsNewerThanStore) depende dessa leitura: sem ela, é fail-closed e desliga os anúncios.
//
// Uso: bun scripts/check-play-store-version.ts <pacote> [<pacote> …]
//
// Precisa de rede e não roda no tests/run.sh. Usa o mesmo leitor do app (utils/play-store-version.ts) e pede a página
// como o app pede (sem parâmetros, com o User-Agent do OkHttp). Sai com 1 se algum app que está na loja (HTTP 200) vier
// sem versão legível. Rode antes de publicar versão nova da lib e quando um app aparecer sem anúncio no Android.
import {parsePlayStoreVersion, playStoreUrl} from "../utils/play-store-version";

const packages = process.argv.slice(2);
if (!packages.length) {
    console.error("uso: bun scripts/check-play-store-version.ts <pacote> [<pacote> …]");
    process.exit(2);
}

let unreadable = 0;
for (const applicationId of packages) {
    let line: string;
    try {
        const response = await fetch(playStoreUrl(applicationId), {headers: {"User-Agent": "okhttp/4.12.0"}});
        const html = await response.text();
        const version = parsePlayStoreVersion(html);
        if (version) {
            const form = /"141":\[\[\["/.test(html) ? "com rótulo" : "por posição";
            line = `versão ${version} (escrita ${form})`;
        } else if (response.status === 404) {
            line = "fora da loja (404): a trava mantém os anúncios desligados, como na revisão da 1ª versão";
        } else {
            unreadable += 1;
            // Campo 141 sem a versão: [[null,[]],[[[<SDK alvo>]],[null,[]]]]
            const varies = /\[\[null,\[\]\],\[\[\[\d+\]\],\[null,\[\]\]\]\]/.test(html);
            line = varies
                ? `SEM VERSÃO (HTTP ${response.status}): a ficha mostra "varia por aparelho"; a trava desliga os anúncios deste app`
                : `SEM VERSÃO LEGÍVEL (HTTP ${response.status}, ${html.length} caracteres): a página mudou? Ver utils/play-store-version.ts`;
        }
    } catch (error) {
        unreadable += 1;
        line = `ERRO ao buscar a página: ${String(error)}`;
    }
    console.log(`${applicationId.padEnd(40)} ${line}`);
}

if (unreadable) {
    console.error(`\n${unreadable} app(s) sem versão legível: nesses a trava da loja desliga os anúncios (ou depende de android_store_version no Remote Config).`);
    process.exit(1);
}
console.log("\nA lib lê a versão de todos os apps publicados da lista.");
