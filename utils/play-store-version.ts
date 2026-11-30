// Versão publicada na Google Play, lida do HTML da página do app. Módulo-folha (não importa nada): o Utils.ts usa na trava
// da loja, e os testes e o scripts/check-play-store-version.ts leem páginas de verdade com ele.
//
// A página traz os dados do app num vetor e o bloco da versão (campo 141) é sempre
//   [[["<versão>"]],[[[<SDK alvo>]],[[[<SDK mínimo>,"<Android mínimo>"]]]]]
// mas ela o escreve de duas formas, conforme os campos da ficha que estão preenchidos:
//   com rótulo:   …,1],"141":[[["1.7.1"]],[[[35]],[[[24,"7.0"]]]]],"146":[["Oct 21, 2025",…
//   por posição:  …,1],null,null,null,[[["1.2.0"]],[[[36]],[[[24,"7.0"]]]]],null,null,null,[null,[null,"<notas>"]],…
// Ficha com notas da versão ("O que há de novo", campo 145) vem por posição; outros campos vizinhos também mudam a forma.
// Até a 1.5.9 a lib só lia o rótulo: em 18/11/2026 o Bobbie Goods 1.2.0 entrou no ar com notas da versão, a leitura deu
// null e a trava (fail-closed) desligou os anúncios de todo o Android. Medido nesse dia em 22 apps: o rótulo existia em
// 9 (nenhum dos 12 com notas), o bloco nos 22.
// App com versão "varia por aparelho" não traz o bloco, e app fora da loja responde 404: nos dois casos, null.

const VERSION_LABEL = /"141":\[\[\["([^"]{1,60})"/;
const VERSION_BLOCK = /\[\[\["([^"]{1,60})"\]\],\[\[\[\d+\]\],\[\[\[\d+,"[^"]*"\]\]\]\]\]/;

/** Versão do app na página da Play, nas duas formas em que a página a escreve. null quando a página não traz a versão. */
export const parsePlayStoreVersion = (html: unknown): string | null => {
    if (typeof html !== "string" || !html) return null;
    const version = (VERSION_LABEL.exec(html) ?? VERSION_BLOCK.exec(html))?.[1]?.trim();
    return version || null;
};

export const playStoreUrl = (applicationId: string): string =>
    `https://play.google.com/store/apps/details?id=${applicationId}`;
