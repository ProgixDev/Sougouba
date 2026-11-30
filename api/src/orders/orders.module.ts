import { Module } from '@nestjs/common';

import { CourierModule } from '../courier/courier.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { CourierChatController, CustomerChatController } from './order-chat.controller.js';
import { OrderChatService } from './order-chat.service.js';
import { OrderCancellationService } from './order-cancellation.service.js';
import { DeliveryFeesController } from './delivery-fees.controller.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { PaymentsService } from './payments.service.js';
import { OrderReceiptController, ReceiptDownloadController } from './receipts/receipts.controller.js';
import { ReceiptsService } from './receipts/receipts.service.js';
import { SettlementsService } from './settlements.service.js';
import { StalledOrdersScheduler, StalledOrdersService } from './stalled-orders.service.js';
import { VendorOrdersController } from './vendor-orders.controller.js';
import { GeoModule } from '../geo/geo.module.js';

/**
 * Checkout, orders, order status and disputes.
 *
 * Disputes live here rather than in a module of their own: a dispute has no
 * life independent of the order it is about, and every read of one already
 * holds the order. Phase 6 adds the admin resolution endpoints, which is where
 * a dispute first gets a life beyond the two parties.
 */
@Module({
  // `CourierModule` only for `DispatchScheduler.nudge`: a placed order should
  // reach a courier immediately on a host where no dispatch timer runs. Safe
  // to import — `CourierModule` reaches into this module's files directly
  // (`order-view`, `order-status`) but does not import the module, so there is
  // no cycle.
  // Checkout needs all three of what `LoyaltyModule` exports: the balance to
  // clamp a redemption against, the debit to write once the order exists, and
  // the coupon to price and then mark used.
  imports: [LoyaltyModule, CourierModule, GeoModule],
  controllers: [
    OrdersController,
    DeliveryFeesController,
    VendorOrdersController,
    CustomerChatController,
    CourierChatController,
    OrderReceiptController,
    ReceiptDownloadController,
  ],
  // `ReceiptsService` lives here rather than in a module of its own: it needs
  // `PaymentsService` and `OrdersService` needs it, which between two modules
  // would be a cycle.
  //
  // `OrderCancellationService` and the stalled-order sweep are here for the
  // same reason: they refund through `PaymentsService` and email through
  // `ReceiptsService`. The sweep cancels orders, so it cannot sit beside
  // dispatch in `CourierModule`, which this module imports.
  providers: [
    OrdersService,
    PaymentsService,
    OrderChatService,
    ReceiptsService,
    OrderCancellationService,
    StalledOrdersService,
    StalledOrdersScheduler,
    SettlementsService,
  ],
  // `PaymentsService` is exported so Phase 6's refunds go back through the same
  // Stripe client that took the money, rather than a second one configured
  // separately. `ReceiptsService` likewise: a refund sends the shopper a
  // notice, and the back office resends a receipt.
  // The cancellation path and the stalled-order list are exported for the
  // back office, the scheduler for the cron route. `SettlementsService` — the
  // shop's side of each order — is written by the back office's refunds and
  // read by the payout run in `BillingModule`.
  exports: [
    OrdersService,
    PaymentsService,
    ReceiptsService,
    OrderCancellationService,
    StalledOrdersService,
    StalledOrdersScheduler,
    SettlementsService,
  ],
})
export class OrdersModule {}
