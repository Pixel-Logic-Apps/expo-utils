import React, {useEffect, useRef, useState} from "react";
import {BannerAd, BannerAdSize} from "react-native-google-mobile-ads";
import Utils, {expoUtilsLog, whenAdsConsentReady} from "./Utils";
import {generatePlacementId, isPlacementBlocked} from "./AdPlacementTracker";
import {PremiumUtils} from "./PremiumUtils";
import {logAdRevenue} from "./ad-revenue";
import {noteAd} from "./debug-ads";
import {bannerConfirmed} from "./safe-banner-ad";
import {chooseBannerFormat, type BannerFormat} from "./banner-options";
import {BannerSlot} from "./banner-slot";
import type {BannerPlacement, BannerSize} from "./types";

type Props = {
    unitId?: string;
    /** Nome do lugar nos relatórios e no ad_blocklist. */
    tag?: string;
    /**
     * `standard` (padrão) ou `large`: a faixa grande do AdMob, até 20% da altura da tela, entre 50 e 150 pontos. O
     * `banner_size` do Remote Config, quando tem valor, vence. Alturas no README.
     */
    size?: BannerSize;
    /** Onde o banner fica na tela (padrão `bottom`): é para esse lado que o recolhível fecha. O Google só aceita as pontas. */
    placement?: BannerPlacement;
};

export default function BannerAdComponent({unitId, tag, size, placement}: Props) {
    // Só aparece com o anúncio confirmado ligado (bannerConfirmed), nunca antes da confirmação.
    const [IS_ADS_ENABLED, setIsAdsEnabled] = useState(false);
    const adUnits = (global as any).adUnits || {};
    const bannerUnitId = unitId ?? adUnits.banner;

    // Generate placement ID once on mount for stability
    const placementIdRef = useRef<string | null>(null);
    if (placementIdRef.current === null) {
        placementIdRef.current = generatePlacementId("banner", tag);
    }
    const placementId = placementIdRef.current;

    const [isBlocked, setIsBlocked] = useState(() => isPlacementBlocked(placementId));
    const [isLoading, setIsLoading] = useState(true);
    // Tamanho e recolhível deste banner, decididos uma vez, logo antes do pedido: trocar depois recarregaria o anúncio.
    const formatRef = useRef<BannerFormat>({size: "standard", collapsible: "bottom"});

    useEffect(() => {
        let mounted = true;
        const didLoaded = async () => {
            // Re-check blocklist in case it was loaded after mount
            if (isPlacementBlocked(placementId)) {
                setIsBlocked(true);
                return;
            }

            // Premium unificado (DEV: @isPremium; produção: RevenueCat).
            const isPremium = await PremiumUtils.getIsPremiumStatus();
            expoUtilsLog("isPremium", isPremium);
            if (isPremium) return;
            // Memoizado no Utils — todos os banners compartilham o fetch do prepare().
            const remoteConfigSettings = await Utils.getRemoteConfigUtils();
            expoUtilsLog("isAdsEnabled", global.isAdsEnabled);
            const confirmed = bannerConfirmed(remoteConfigSettings);
            // ads_wait_consent_enabled: só depois do UMP e da resposta do ATT (desligada, na hora).
            if (confirmed) await whenAdsConsentReady();
            if (mounted && confirmed) formatRef.current = chooseBannerFormat({size, placement}, remoteConfigSettings);
            if (mounted) setIsAdsEnabled(confirmed);
            expoUtilsLog("bannerUnitIds", bannerUnitId);
        };
        didLoaded().catch(() => {});
        return () => {
            mounted = false;
        };
    }, []);

    if (isBlocked) {
        expoUtilsLog(`[expo-utils] Banner blocked: ${placementId}`);
        return null;
    }

    // Sem unitId o <BannerAd> lança no render (validação do react-native-google-mobile-ads)
    // e derruba o app sem error boundary — sem ad é melhor que crash.
    if (!bannerUnitId) return null;

    const {size: bannerSize, collapsible} = formatRef.current;
    return (
        IS_ADS_ENABLED && (
            <BannerSlot size={bannerSize} isLoading={isLoading}>
                <BannerAd
                    size={bannerSize === "large" ? BannerAdSize.LARGE_ANCHORED_ADAPTIVE_BANNER : BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
                    requestOptions={collapsible ? {networkExtras: {collapsible}} : undefined}
                    unitId={bannerUnitId}
                    onAdLoaded={(data) => {
                        setIsLoading(false);
                        noteAd("banner", bannerUnitId, {type: "loaded", data});
                    }}
                    onAdFailedToLoad={(error) => {
                        setIsLoading(false);
                        noteAd("banner", bannerUnitId, {type: "error", error});
                    }}
                    onAdImpression={() => noteAd("banner", bannerUnitId, {type: "impression"})}
                    onAdClicked={() => noteAd("banner", bannerUnitId, {type: "clicked"})}
                    // ILRD: receita da impressão (valor/moeda/precisão) — ver utils/ad-revenue.ts.
                    onPaid={(e) => {
                        logAdRevenue("banner", placementId, e);
                        noteAd("banner", bannerUnitId, {type: "paid", data: e});
                    }}
                />
            </BannerSlot>
        )
    );
}
