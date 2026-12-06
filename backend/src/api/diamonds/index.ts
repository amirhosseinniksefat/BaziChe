/** Diamonds: packs bought with money, with an Iranian bank card, through Zarinpal or Zibal. The module's public surface. */
import { DiamondOrder } from './entities/diamond-order.entity.ts';

export * from './diamonds.contract.ts';
export { createDiamonds, type Diamonds, type DiamondsDeps, type DiamondSweep } from './diamonds.payments.ts';
export { createDiamondPort, type DiamondPortDeps } from './diamonds.port.ts';
export { createDiamondService } from './diamonds.service.ts';
export { DiamondOrder };

/** The module's entities, for the data source. */
export const DIAMOND_ENTITIES = [DiamondOrder];
