import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { SettingsService } from '../loyalty/settings.service.js';
import { deliveryTiersJson } from './pricing.js';

/**
 * The delivery fee bands, as the back office sets them — so the app states the
 * grid orders are actually priced on, and not one it was built with.
 *
 * No `SupabaseAuthGuard`: the grid is shown on shop cards before sign-in and on
 * the shop sign-up form, and it is the same for everyone.
 */
@ApiTags('orders')
@Controller('delivery')
export class DeliveryFeesController {
  constructor(private readonly settings: SettingsService) {}

  /** Nearest first; the last band's `maxKm` is null — no upper limit. */
  @Get('fees')
  async fees() {
    return { tiers: deliveryTiersJson(await this.settings.deliveryTiers()) };
  }
}
