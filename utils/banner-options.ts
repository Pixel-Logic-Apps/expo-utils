import type {BannerPlacement, BannerSize, RemoteConfigUtilsType} from "./types";

/**
 * Tamanho e recolhível do banner (utils/banner-ad.tsx). Sem prop e sem chave no Remote Config, o pedido é o de sempre:
 * tamanho `standard` com o recolhível ancorado embaixo.
 *
 * O recolhível é o banner que abre grande por cima da tela e a pessoa minimiza na seta; fechado, fica do tamanho pedido. O
 * Google aceita os dois juntos (tamanho grande e recolhível), no iPhone e no Android, ancorado em cima ou embaixo.
 *
 * Módulo-folha (só tipos), testado em tests/banner-ad.test.ts.
 */

export type BannerFormat = {
    size: BannerSize;
    /** O lado em que o recolhível ancora (extra `collapsible` do pedido). null = banner comum, sem abrir grande. */
    collapsible: BannerPlacement | null;
};

/**
 * Altura, em pontos, do banner adaptativo no iPhone e no iPad. É a conta do SDK do Google (conferida com a 13.13, de 320 a
 * 1366 de largura): cada formato cresce com a largura até o teto dele, e nenhum passa de 20% (large) ou 15% (standard) da
 * altura da tela.
 */
export const bannerHeight = (size: BannerSize, width: number, screenHeight: number): number => {
    const grow = (adWidth: number, adHeight: number, max: number) => Math.min(max, Math.round((width * adHeight) / adWidth));
    if (size === "large") return Math.min(grow(320, 100, 150), Math.round(screenHeight * 0.2));
    const height = Math.max(grow(320, 50, 68), grow(468, 60, 81), grow(728, 90, 90));
    return Math.min(height, Math.round(screenHeight * 0.15));
};

const isBannerSize = (value: unknown): value is BannerSize => value === "standard" || value === "large";

// Hora do último pedido recolhível desta sessão, de qualquer banner do app (`banner_collapsible_min_interval_seconds`).
let lastCollapsibleAt = 0;

/** Recolhível ligado e fora do intervalo mínimo. Relógio que voltou para trás conta como fora do intervalo. */
const canAskCollapsible = (config: Partial<RemoteConfigUtilsType> | null | undefined, now: number): boolean => {
    if (config?.banner_collapsible_enabled === false) return false;
    const seconds = config?.banner_collapsible_min_interval_seconds;
    if (typeof seconds !== "number" || !(seconds > 0) || !lastCollapsibleAt) return true;
    const elapsed = now - lastCollapsibleAt;
    return elapsed < 0 || elapsed >= seconds * 1000;
};

/**
 * O formato do banner que vai pedir anúncio agora. O tamanho do Remote Config (`banner_size`), quando é válido, vence a prop.
 * Anota a hora do pedido recolhível: chame uma vez por banner, na hora de pedir.
 */
export const chooseBannerFormat = (
    props: {size?: BannerSize; placement?: BannerPlacement},
    config: Partial<RemoteConfigUtilsType> | null | undefined,
    now = Date.now(),
): BannerFormat => {
    const size = [config?.banner_size, props.size].find(isBannerSize) ?? "standard";
    if (!canAskCollapsible(config, now)) return {size, collapsible: null};
    lastCollapsibleAt = now;
    return {size, collapsible: props.placement === "top" ? "top" : "bottom"};
};
