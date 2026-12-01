import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { MAX_PAID_PICKUP_KM } from '../courier/courier-pay.js';
import { SettingsService } from '../loyalty/settings.service.js';
import { deliveryTiersJson, pickupLegPaid } from './pricing.js';

/**
 * How a delivery is priced, as the back office sets it — so the app states the
 * prices orders are actually charged, and not ones it was built with: which of
 * the two ways (`DeliveryFeeMode`), the bands, and the courier's rates — which
 * are the shopper's price when the fee is the courier's fare, and what the
 * courier's own screens state in either case, with whether the leg to the shop
 * is paid at those rates too (`pickupLegPaid`) and up to how many kilometres.
 *
 * No `SupabaseAuthGuard`: the fee is shown on shop cards before sign-in and on
 * the shop sign-up form, and it is the same for everyone.
 */
@ApiTags('orders')
@Controller('delivery')
export class DeliveryFeesController {
  constructor(private readonly settings: SettingsService) {}

  /** `tiers` nearest first; the last band's `maxKm` is null — no upper limit. */
  @Get('fees')
  async fees() {
    const pricing = await this.settings.deliveryPricing();
    return {
      mode: pricing.mode,
      tiers: deliveryTiersJson(pricing.tiers),
      rates: pricing.rates,
      pickupLegPaid: pickupLegPaid(pricing.mode),
      pickupLegMaxKm: MAX_PAID_PICKUP_KM,
    };
  }
}
