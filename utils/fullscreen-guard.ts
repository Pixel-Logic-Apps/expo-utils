/**
 * Nenhum app open junto de outra tela cheia: com um intersticial, um rewarded ou uma compra na tela, e nos 10 s depois que
 * fecham, a volta ao app não mostra app open (utils/appopen-ads.tsx).
 *
 * Por quê: no Android o AppState do RN vira `background` quando outra Activity cobre a do app (anúncio, folha de compra), e
 * fechar essa Activity contava como volta ao app: saía um app open logo depois do intersticial. O react-native-applifecycle
 * resolve o caso simples, mas tocar no anúncio (abre a loja ou o navegador) e a compra que passa por outro app são saída e
 * volta de verdade. O AdMob pede para não mostrar app open por cima de outro anúncio nem logo antes ou depois dele.
 *
 * Tudo pela hora (Date.now), sem timer: no Android os timers do JS param com a Activity pausada.
 *
 * Módulo-folha (não importa nada).
 */

/** Tempo sem app open depois que a tela cheia fecha: a mesma janela que já existe entre dois app opens. */
const QUIET_MS = 10_000;
/** Tela cheia que nunca avisou que fechou (evento perdido no nativo): para de segurar o app open depois disso. */
const HOLD_LIMIT_MS = 10 * 60_000;

const holds = new Set<{since: number}>();
let closedAt = 0;

// Relógio que voltou para trás conta como fora do prazo: nada fica preso.
const isWithin = (since: number, now: number, ms: number): boolean => since > 0 && now >= since && now - since < ms;

/**
 * Uma tela cheia vai abrir. Devolve a função do fim dela: sem argumento, ela fechou (começam os 10 s); `false`, ela nem
 * chegou a aparecer (a exibição falhou). Só a 1ª chamada vale.
 */
export const holdAppOpen = (): ((closed?: boolean) => void) => {
    const hold = {since: Date.now()};
    holds.add(hold);
    return (closed = true) => {
        if (holds.delete(hold) && closed) closedAt = Date.now();
    };
};

/** Há outra tela cheia aberta, ou fechada há menos de 10 s: agora não sai app open. */
export const isAppOpenHeld = (now = Date.now()): boolean => {
    for (const hold of holds) if (isWithin(hold.since, now, HOLD_LIMIT_MS)) return true;
    return isWithin(closedAt, now, QUIET_MS);
};

let lastAdClosedAt = 0;

/** Uso interno: um anúncio de tela cheia da lib fechou. */
export const noteFullscreenAdClosed = (): void => {
    lastAdClosedAt = Date.now();
};

/**
 * Hora (`Date.now()`) em que o último anúncio de tela cheia da lib fechou nesta sessão: app open da abertura ou da volta,
 * intersticial e rewarded. 0: nenhum ainda. Síncrona e sem efeito. É para o app não pedir intersticial logo depois de um app
 * open (regra do AdMob): no iPhone o AppState não muda com o anúncio, e o app não tem outro sinal de que ele fechou.
 *
 * @example const longeDoUltimoAnuncio = Date.now() - lastFullscreenAdClosedAt() > 60_000;
 */
export const lastFullscreenAdClosedAt = (): number => lastAdClosedAt;

/**
 * Roda `fn` (compra pela loja, anúncio de tela cheia do próprio app) sem app open enquanto ela não termina e nos 10 s
 * seguintes. O intersticial e o rewarded do LoadAdsManager e as compras do PaywallUtils e da retenção já passam por aqui; use
 * na compra que o app chama direto no react-native-purchases. Devolve (ou rejeita com) o mesmo que `fn`.
 *
 * @example const {customerInfo} = await withoutAppOpen(() => Purchases.purchasePackage(pkg));
 */
export const withoutAppOpen = async <T>(fn: () => Promise<T>): Promise<T> => {
    const release = holdAppOpen();
    try {
        return await fn();
    } finally {
        release();
    }
};
