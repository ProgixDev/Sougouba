import { Module } from '@nestjs/common';

import { WaitlistController } from './waitlist.controller.js';
import { WaitlistService } from './waitlist.service.js';

/** The web site's « Me prévenir » list (migration 0093). The back office reads it through `AdminModule`. */
@Module({
  controllers: [WaitlistController],
  providers: [WaitlistService],
  exports: [WaitlistService],
})
export class WaitlistModule {}
