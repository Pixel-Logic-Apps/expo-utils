import type {ReactNode} from "react";
import {Platform, useWindowDimensions, View} from "react-native";
import {bannerHeight} from "./banner-options";
import type {BannerSize} from "./types";

/**
 * O lugar do banner na tela, guardado até a 1ª carga terminar, com ou sem anúncio.
 *
 * No iPhone com a arquitetura nova, o BannerAd fica com tamanho zero até o anúncio chegar: o nativo manda a altura antes de
 * ter para quem mandar, e o aviso se perde. Sem o lugar guardado, o conteúdo pula e, num pé de tela, o banner nasce por baixo
 * da barra, onde o SDK não abre o recolhível. No Android a altura chega na montagem.
 */
export const BannerSlot = ({size, isLoading, children}: {size: BannerSize; isLoading: boolean; children: ReactNode}) => {
    const {width, height} = useWindowDimensions();
    const reserved = isLoading && Platform.OS === "ios" ? {width, height: bannerHeight(size, width, height)} : undefined;
    // collapsable: sem o estilo, a View sairia da árvore nativa e o banner trocaria de pai com o anúncio na tela.
    return (
        <View collapsable={false} style={reserved}>
            {children}
        </View>
    );
};
