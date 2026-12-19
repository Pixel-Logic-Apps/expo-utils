/**
 * Toque numa notificação, venha de onde vier: app em 2º plano, app fechado ou o alerta que a lib mostra com o app aberto.
 *
 * Por quê: no iPhone o `getInitialNotification` entrega a notificação que abriu o app UMA vez, e a lib lê antes do app (é dela
 * o `push_opened`). Quem perguntava depois recebia null e a pessoa caía na tela inicial: acontecia com o app open da abertura,
 * que faz o layout montar mais tarde. Aqui o toque fica guardado até alguém ouvir.
 *
 * Módulo-folha (não importa nada).
 */

/** O que interessa da mensagem do Firebase (RemoteMessage do RNFB) para escolher a tela. */
export type PushMessage = {
    messageId?: string;
    data?: Record<string, unknown>;
    notification?: {title?: string; body?: string};
};

type Opener = {open: (message: PushMessage) => void; canOpen: (message: PushMessage) => boolean};

const openers = new Set<Opener>();
let waiting: PushMessage | null = null;
let lastId = "";

/**
 * Chama `open` a cada toque. O toque que abriu o app antes de o layout montar chega na hora da inscrição. Devolve a função que
 * para de ouvir.
 *
 * `canOpen` (opcional) diz se a mensagem leva a alguma tela. Com o app aberto a lib mostra um alerta, e o botão "Ver" só aparece
 * quando ele responde true; sem ele, toda mensagem tem o botão.
 *
 * @example
 * useEffect(() => onPushOpened(({data}) => router.navigate(data?.rota as Href), ({data}) => !!data?.rota), []);
 */
export const onPushOpened = (open: Opener["open"], canOpen: Opener["canOpen"] = () => true): (() => void) => {
    const opener = {open, canOpen};
    openers.add(opener);
    if (waiting) {
        const message = waiting;
        waiting = null;
        open(message);
    }
    return () => {
        openers.delete(opener);
    };
};

/**
 * Uso interno (Utils): a pessoa tocou. Devolve false quando não há mensagem ou quando é a mesma de antes (no iPhone o toque que
 * abre o app chega pelo `getInitialNotification` e pelo `onNotificationOpenedApp`).
 */
export const notePushOpened = (message: PushMessage | null | undefined): boolean => {
    if (!message) return false;
    const id = message.messageId ?? "";
    if (id && id === lastId) return false;
    lastId = id;
    if (openers.size) openers.forEach(({open}) => open(message));
    else waiting = message;
    return true;
};

/** Uso interno (Utils): alguém abre esta mensagem? */
export const canOpenPush = (message: PushMessage): boolean => [...openers].some(({canOpen}) => canOpen(message));
