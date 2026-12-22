// Eventos do pedido de notificação (`push_prompt_show`, `push_prompt_action`, `push_prompt_result`): em qual tela a pessoa
// estava, há quanto tempo tinha aberto o app, o que tocou e em quanto tempo. Vale para o convite (utils/push-prompt.ts) e, no
// resultado, também para o diálogo do sistema direto (`native`, utils/Utils.ts). Quem é a pessoa já vai em todo evento: o
// user_id do GA4 é o do RevenueCat e, sem ele, fica o código anônimo do próprio Analytics.
import {getCurrentRoute} from "./AdPlacementTracker";
import {logUtilsEvent, type AnalyticsParams} from "./analytics";

const startedAt = Date.now();
let enteredAt = startedAt;
let openCount: number | undefined;

const secondsSince = (from: number): number => Math.max(0, Math.round((Date.now() - from) / 1000));

/** Uma entrada no app: abriu do zero ou voltou a ele. Devolve a hora. */
export const markPushPromptEntry = (): number => (enteredAt = Date.now());

/** Aberturas do app do zero neste aparelho, com esta. */
export const setPushPromptOpenCount = (count: number): void => {
    openCount = count;
};

/** Registra o evento com a tela e os tempos: `since_open_s` (abriu do zero) e `since_entry_s` (abriu ou voltou). */
export const logPushPrompt = (event: "show" | "action" | "result", params: AnalyticsParams): void => {
    const screen = getCurrentRoute();
    logUtilsEvent(`push_prompt_${event}`, {
        ...params,
        // Sem o RouteTracker montado a rota é "unknown".
        screen: screen === "unknown" ? undefined : screen,
        since_open_s: secondsSince(startedAt),
        since_entry_s: secondsSince(enteredAt),
        open_count: openCount,
    });
};
