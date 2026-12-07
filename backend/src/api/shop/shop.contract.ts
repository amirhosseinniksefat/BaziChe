/**
 * What the shop module lets the browser and other modules' schemas see: its schemas, the types
 * they infer, its port and its rules. Nothing here reaches the database; another module's schemas,
 * types and routes import this file rather than `index.ts`, so the browser's typecheck never meets
 * a decorated entity.
 */
export {
    ownedLook,
    shopBalance,
    shopChooseInput,
    shopCollection,
    shopOrder,
    shopOrderInput,
    shopOrders,
    shopOrdersQuery,
    shopPurchase,
    shopState,
    tableLook
} from './shop.schema.ts';
export {
    type ShopBalance,
    type ShopCollectionView,
    type ShopOrders,
    type ShopOrderView,
    type ShopPort,
    type ShopPurchase,
    type ShopState
} from './shop.types.ts';
export {
    BUNDLE_OFF_BPS,
    type BundleId,
    bundleOf,
    bundlePriceFor,
    BUNDLES,
    CELEBRATION_SLOT,
    COLLECTION_BLURBS,
    COLLECTION_NAMES,
    FEATURED_FIRST,
    fitsSlot,
    GAME_SLOTS,
    gameKinds,
    isItemId,
    isSlot,
    type ItemId,
    LEGENDARY_COLLECTIONS,
    LEGENDARY_TIER_OF,
    type LookId,
    lookOf,
    LOOKS,
    PROFILE_SLOTS,
    SHOP_COLLECTIONS,
    SHOP_KINDS,
    SHOP_SLOTS,
    SHOP_TIERS,
    type ShopBundle,
    type ShopCollection,
    type ShopGame,
    type ShopKind,
    type ShopLook,
    type ShopSlot,
    type ShopTier,
    SLOT_IDS,
    tableSlotsOf,
    TIER_OF,
    TIER_PRICE,
    tierOf
} from './shop.catalogue.ts';
export {
    chosenIn,
    PROFILE_LOOKS,
    type ProfileLookColumn,
    profileLookColumns,
    type ProfileLooks,
    worn
} from './shop.looks.ts';
export {
    ORDER_STATES,
    type OrderState,
    OWNED_VIA,
    type OwnedVia,
    SHOP_ITEM_STATUSES,
    SHOP_MAY,
    type ShopItemStatus,
    type ShopMay
} from './shop.policy.ts';
export { isShopRefusal, SHOP_REFUSALS, type ShopRefusal } from './shop.refusals.ts';
export { isRepricePercent, movedBy, type Priced, REPRICE_LEAST, REPRICE_MOST, repriced } from './shop.reprice.ts';
