import { type ArgumentMetadata, BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

import { textIn } from '../i18n/bilingual.js';

/**
 * Per-route validation against one of the mobile app's own `lib/validation/*`
 * rules ported to Zod — used as `@UsePipes(new ZodValidationPipe(schema))`
 * rather than wired globally, since (unlike `class-validator`) a Zod schema
 * has no decorator metadata for Nest to discover automatically per-DTO-class.
 *
 * A schema writes its messages in both languages (`bothText`). They are taken
 * apart here — one list in French, one in English, each line `field: what is
 * wrong` — and the filter answers with the list the request asked for.
 */
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodType) {}

  transform(value: unknown, metadata?: ArgumentMetadata) {
    // Applied with `@UsePipes`, a pipe runs on *every* argument of the route —
    // including `@CurrentUser()` (a custom decorator, the caller's id string)
    // and `@Param()`. The schema describes the body or query, so those two are
    // passed through untouched. Without this, every route pairing the pipe with
    // `@CurrentUser()` answered 400 "expected object, received string".
    if (metadata?.type === 'custom' || metadata?.type === 'param') return value;

    const result = this.schema.safeParse(value);
    if (!result.success) {
      const lines = (locale: 'fr' | 'en') =>
        result.error.issues.map((i) => `${i.path.join('.')}: ${textIn(i.message, locale)}`);
      throw new BadRequestException({ message: lines('fr'), en: lines('en') });
    }
    return result.data;
  }
}
