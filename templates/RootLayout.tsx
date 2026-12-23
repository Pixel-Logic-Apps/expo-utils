import {Stack, usePathname} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import {useEffect, useState} from "react";
import {View} from "react-native";
import Utils, {initHotUpdater, expoUtilsWarn} from "expo-utils/utils/Utils";
import {setupAppOpenListener} from "expo-utils/utils/appopen-ads";
import AskForReviewOverlay, {AskForReviewEvents} from "expo-utils/utils/ask-for-review";
import {BlurBehind} from "expo-utils/utils/blur-surface";
import PromotionalContent, {usePromotional} from "expo-utils/utils/modal-promotional-content";
import appConfig from "../../app.json";
import appStrings from "../constants/Strings";

SplashScreen.setOptions({duration: 150, fade: true});
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
    const [appIsReady, setAppIsReady] = useState(false);
    const [showReviewOverlay, setShowReviewOverlay] = useState(false);
    const pathname = usePathname();
    const {visible: showPromo, show: showPromoModal, hide: hidePromoModal} = usePromotional(pathname);

    useEffect(() => {
        (async () => {
            try {
                // Remote Config e versão na loja saem junto com a checagem de OTA; o prepare usa as duas já em voo.
                Utils.startBootRequests(appConfig);
                // Espera o OTA antes da 1ª tela de propósito: se houver atualização obrigatória, o app reinicia ainda no
                // splash e a pessoa não vê a tela abrir e piscar.
                await initHotUpdater(appStrings.hotUpdaterUrl, {apiKey: appStrings.hotUpdaterApiKey});
                await Utils.prepare(setAppIsReady, appConfig, appStrings);
                setupAppOpenListener();
                showPromoModal();
            } catch (e) {
                // Boot nunca pode deixar o app preso no splash: falhou → libera a UI e avisa.
                expoUtilsWarn("RootLayout boot:", e);
                setAppIsReady(true);
            }
        })();
        return AskForReviewEvents.onShowPopup(() => setShowReviewOverlay(true));
    }, []);

    if (!appIsReady) return null;

    return (
        <>
            {/* o que fica desfocado atrás do convite das notificações, no Android */}
            <BlurBehind>
                <Stack screenOptions={{headerShown: false, contentStyle: {backgroundColor: "#FFFFFF"}}}>
                    <Stack.Screen name="index" />
                </Stack>
            </BlurBehind>
            <PromotionalContent visible={showPromo} onClose={hidePromoModal} />
            <AskForReviewOverlay
                visible={showReviewOverlay}
                onClose={() => setShowReviewOverlay(false)}
                delay={global.remoteConfigUtils?.review_type_delay || 0}
            />
            <View onLayout={Utils.handleReady} />
        </>
    );
}

/*
───────────────────────────────────────────────────────────────────────────
ALTERNATIVA ENXUTA: <ExpoUtilsLayout>
───────────────────────────────────────────────────────────────────────────
Não quer cuidar de cada fase do boot? Apague TUDO acima e use isto. O
<ExpoUtilsLayout> encapsula todo o boot — prepare (Remote Config / RevenueCat /
push), hot updater, app-open ads, ATT pós-primeiro-frame, promo, ask-for-review
e os overlays. Você só envolve suas telas (Stack). Nada mais é necessário:

import {Stack} from "expo-router";
import {ExpoUtilsLayout} from "expo-utils/utils/ExpoUtilsLayout";
import appConfig from "../../app.json";
import appStrings from "../constants/Strings";

export default function RootLayout() {
    return (
        <ExpoUtilsLayout appConfig={appConfig} appStrings={appStrings}>
            <Stack screenOptions={{headerShown: false}}>
                <Stack.Screen name="index" />
            </Stack>
        </ExpoUtilsLayout>
    );
}

Props opcionais do <ExpoUtilsLayout>: umpDialogOnOpen, attDialogOnOpen e
pushDialogOnOpen (default true) — passe false p/ o diálogo não sair na abertura
e peça no onboarding com Utils.requestUmpConsent(), Utils.requestAttPermission()
e Utils.requestPushPermission(). fcmTrackingAllowed é o nome antigo do push.
dialogOrder (default ["ump", "att", "push"]) muda a ordem desses diálogos, e
appDialogsAfterOpen (default false) faz os pedidos do app pela trava
(Utils.withPermissionPrompt, ex.: localização) esperarem os diálogos da abertura.
appOpenOnLaunch (default false) mostra um app open sobre o splash, antes de o app
aparecer; no layout explícito, {appOpenOnLaunch: true} no 4º argumento do prepare.
pushPrompt define o convite das notificações deste app (formato, textos, cores, imagem);
no layout explícito, setPushPromptDefaults({...}) antes do prepare. Sem ele e sem o
push_prompt no Remote Config, quem pergunta é o diálogo do sistema.
───────────────────────────────────────────────────────────────────────────
*/
