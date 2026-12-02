// Nomes canônicos de locais de estoque da PRODUÇÃO. Constantes puras (client-safe):
// não importam Prisma nem libs de servidor, então servem tanto no front quanto no back.

/**
 * Estoque ÚNICO de embalagem (dez/2026: "almoxarifado" e "Produção" unificados).
 * Compra entra aqui e a OP baixa daqui direto — não há mais "liberar p/ a
 * produção" (requisição de transferência) para embalagem.
 */
export const LOCAL_EMBALAGEM_PRODUCAO_NOME = "Estoque de Embalagem";

/** Local único de produto em processo (WIP úmido/seco/queimado — estado é dimensão de ITEM). */
export const LOCAL_PEP_NOME = "Estoque de Produto em Processo";
/** Local do produto acabado da produção. */
export const LOCAL_PA_NOME = "Estoque de Produto Acabado";
