import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BadRequestException, ConflictException, HttpStatus } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { HttpExceptionFilter } from '../filters/http-exception.filter.js';
import { ZodValidationPipe } from '../pipes/zod-validation.pipe.js';
import { both, bothText, localeOf, textIn } from './bilingual.js';

describe('the language a request asks for', () => {
  it('is French when it says nothing, or names neither language', () => {
    expect(localeOf(undefined)).toBe('fr');
    expect(localeOf('')).toBe('fr');
    expect(localeOf('de-DE,de;q=0.9')).toBe('fr');
    expect(localeOf('*')).toBe('fr');
  });

  it('is the one language the app or the back office sends', () => {
    expect(localeOf('en')).toBe('en');
    expect(localeOf('fr')).toBe('fr');
    expect(localeOf('EN-ca')).toBe('en');
  });

  it('is the preferred one of a browser’s list', () => {
    expect(localeOf('en-CA,en;q=0.9,fr;q=0.8')).toBe('en');
    expect(localeOf('fr-CA,fr;q=0.9,en;q=0.8')).toBe('fr');
    // The weight decides, not the order.
    expect(localeOf('fr;q=0.2, en;q=0.9')).toBe('en');
    expect(localeOf('de, en;q=0.5')).toBe('en');
    // A language explicitly refused is not chosen.
    expect(localeOf('en;q=0, fr;q=0.1')).toBe('fr');
    expect(localeOf(['de', 'en'])).toBe('en');
  });
});

describe('a sentence held in one string', () => {
  it('gives each language back, and leaves a plain string alone', () => {
    const held = bothText('Nom requis', 'Name required');
    expect(textIn(held, 'fr')).toBe('Nom requis');
    expect(textIn(held, 'en')).toBe('Name required');
    expect(textIn('Invalid input', 'fr')).toBe('Invalid input');
    expect(textIn('Invalid input', 'en')).toBe('Invalid input');
  });
});

/** What the filter answers for `thrown`, to a request sending this `Accept-Language`. */
function answer(thrown: unknown, acceptLanguage?: string) {
  const send = vi.fn((_body: Record<string, unknown>) => undefined);
  const status = vi.fn((_code: number) => ({ send }));
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ url: '/orders', headers: acceptLanguage === undefined ? {} : { 'accept-language': acceptLanguage } }),
    }),
  } as unknown as ArgumentsHost;
  const filter = new HttpExceptionFilter();
  // The filter logs what it did not expect; that is not what is under test.
  vi.spyOn((filter as unknown as { logger: { error: () => void } }).logger, 'error').mockImplementation(() => undefined);
  filter.catch(thrown, host);
  return { status: status.mock.calls[0][0], body: send.mock.calls[0][0] };
}

describe('what a refused caller reads', () => {
  const refusal = new ConflictException(both('Cette offre a expiré', 'This offer has expired'));

  it('is French to a caller that asks for nothing — an older app, a script', () => {
    expect(answer(refusal).body.message).toBe('Cette offre a expiré');
  });

  it('is English to one that asks for English, French to one that asks for French', () => {
    expect(answer(refusal, 'en').body.message).toBe('This offer has expired');
    expect(answer(refusal, 'fr').body.message).toBe('Cette offre a expiré');
  });

  it('keeps the status, and the code and details a client acts on', () => {
    const out = answer(
      new ConflictException({ ...both('Indisponible', 'Not available'), code: 'items_unavailable', details: { items: [1] } }),
      'en'
    );
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ statusCode: 409, message: 'Not available', code: 'items_unavailable', details: { items: [1] } });
    // The other language is not sent along.
    expect(out.body).not.toHaveProperty('en');
  });

  it('logs and tests in French: the exception’s own message is the French sentence', () => {
    expect(refusal.message).toBe('Cette offre a expiré');
  });

  it('says a validation failure field by field, in the language asked for', () => {
    const pipe = new ZodValidationPipe(
      z.object({ fullName: z.string().min(2, bothText('Nom complet requis', 'Full name required')), age: z.number() })
    );
    let thrown: unknown;
    try {
      pipe.transform({ fullName: 'A', age: 'x' }, { type: 'body' });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(BadRequestException);

    const french = answer(thrown).body.message as string[];
    const english = answer(thrown, 'en').body.message as string[];
    expect(french[0]).toBe('fullName: Nom complet requis');
    expect(english[0]).toBe('fullName: Full name required');
    // A message zod wrote itself has one language; it is the same in both lists.
    expect(french[1]).toBe(english[1]);
    expect(french[1]).toMatch(/^age: /);
    // The separator between the two languages never leaves the server.
    expect([...french, ...english].some((line) => line.includes('\u001f'))).toBe(false);
  });

  it('takes apart a two-language string that reached it by another road', () => {
    const leaked = new BadRequestException(bothText('Code requis', 'Code required'));
    expect(answer(leaked).body.message).toBe('Code requis');
    expect(answer(leaked, 'en').body.message).toBe('Code required');
  });

  it('says nothing of an unexpected error but that there was one, in the language asked for', () => {
    const crash = new Error('relation "orders" does not exist');
    expect(answer(crash)).toMatchObject({ status: HttpStatus.INTERNAL_SERVER_ERROR, body: { message: 'Erreur interne du serveur' } });
    expect(answer(crash, 'en').body.message).toBe('Internal server error');
  });

  it('passes on a sentence the framework wrote, as it is', () => {
    expect(answer(new BadRequestException('Unexpected token } in JSON'), 'fr').body.message).toBe('Unexpected token } in JSON');
  });
});

/**
 * The rule itself, read from the source — the way `audit.spec.ts` reads the
 * routes: a sentence written in one language only does not get in.
 *
 * It is what makes « written where it is thrown » safe. Nothing else would say
 * so when the next refusal is typed as a bare string out of habit: the app
 * would show it, in French, to someone reading English.
 */
describe('every sentence the API answers with is written in both languages', () => {
  const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  /** Start-up messages for whoever deploys the server: never sent to a caller. */
  const NOT_FOR_CALLERS = new Set(['config/env.ts']);

  function sourceFiles(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) sourceFiles(path, out);
      else if (name.endsWith('.ts') && !name.endsWith('.spec.ts') && !name.endsWith('.d.ts')) out.push(path);
    }
    return out;
  }

  const isText = (node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression =>
    ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node);

  /** What a literal says, with whatever it interpolates left out. */
  function written(node: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression): string {
    if (!ts.isTemplateExpression(node)) return node.text;
    return node.head.text + node.templateSpans.map((span) => span.literal.text).join(' ');
  }

  const files = sourceFiles(SRC).map((path) => {
    const text = readFileSync(path, 'utf8');
    return { rel: relative(SRC, path), text, tree: ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true) };
  });
  const at = (file: (typeof files)[number], node: ts.Node) =>
    `${file.rel}:${file.tree.getLineAndCharacterOfPosition(node.getStart(file.tree)).line + 1}`;

  it('reads the whole server', () => {
    // A wrong path would make every check below pass on nothing.
    expect(files.length).toBeGreaterThan(150);
    expect(files.some((f) => f.rel === 'orders/orders.service.ts')).toBe(true);
  });

  it('no exception is thrown with a sentence in one language', () => {
    const oneLanguage: string[] = [];

    /** A bare sentence, an object whose `message` is one, a ternary choosing between them — or a database's own words. */
    function check(file: (typeof files)[number], arg: ts.Expression | undefined): void {
      if (!arg) return;
      if (ts.isParenthesizedExpression(arg)) return check(file, arg.expression);
      if (ts.isConditionalExpression(arg)) {
        check(file, arg.whenTrue);
        check(file, arg.whenFalse);
        return;
      }
      if (ts.isBinaryExpression(arg) && arg.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
        check(file, arg.left);
        check(file, arg.right);
        return;
      }
      if (isText(arg)) {
        oneLanguage.push(`${at(file, arg)} — ${written(arg).slice(0, 60)}`);
        return;
      }
      if (ts.isObjectLiteralExpression(arg)) {
        for (const property of arg.properties) {
          if (ts.isPropertyAssignment(property) && property.name.getText(file.tree) === 'message' && isText(property.initializer)) {
            oneLanguage.push(`${at(file, property)} — ${written(property.initializer).slice(0, 60)}`);
          }
        }
        return;
      }
      // `error.message`: PostgREST's sentence, or a database function's — one language, and not ours to show.
      if (ts.isPropertyAccessExpression(arg) && arg.name.text === 'message') {
        oneLanguage.push(`${at(file, arg)} — passes ${arg.getText(file.tree)} on to the caller`);
      }
    }

    for (const file of files) {
      const visit = (node: ts.Node): void => {
        if (ts.isNewExpression(node) && node.expression.getText(file.tree).endsWith('Exception')) check(file, node.arguments?.[0]);
        ts.forEachChild(node, visit);
      };
      visit(file.tree);
    }
    expect(oneLanguage).toEqual([]);
  });

  it('no validation message is written in one language', () => {
    const oneLanguage: string[] = [];
    /** Has a space, an accent, or starts like a sentence: something to read, not an enum value or a column name. */
    const SENTENCE = /\s|[À-ÿ’]|^[A-ZÀ-Ý][a-zà-ÿ]/;
    /** The zod checks that take a message after their value. */
    const TAKES_A_MESSAGE =
      /\.(min|max|length|regex|refine|superRefine|email|uuid|url|int|positive|nonnegative|date|datetime|nonempty|gt|gte|lt|lte|multipleOf)$/;

    /**
     * Whether a call is zod being told what to say: a chain that starts at
     * `z`, one that ends on a check taking a message, or `ctx.addIssue`.
     * A request schema's own file (`*.dto.ts`) counts whole — its small
     * helpers (`money('Prix requis')`) hand their argument straight to zod.
     */
    const speaksForZod = (callee: string, rel: string) =>
      /^z\b/.test(callee) || TAKES_A_MESSAGE.test(callee) || /(^|\.)addIssue$/.test(callee) || rel.endsWith('.dto.ts');

    for (const file of files) {
      if (NOT_FOR_CALLERS.has(file.rel) || !/from 'zod'/.test(file.text)) continue;
      const visit = (node: ts.Node): void => {
        if (isText(node) && SENTENCE.test(written(node))) {
          const parent = node.parent;
          const messagePosition =
            (ts.isCallExpression(parent) && parent.arguments.includes(node)) ||
            (ts.isPropertyAssignment(parent) && /^(message|error)$/.test(parent.name.getText(file.tree)) && parent.initializer === node) ||
            ts.isConditionalExpression(parent);
          let excused = false;
          let call: ts.CallExpression | undefined;
          for (let up: ts.Node | undefined = node.parent; up && !excused; up = up.parent) {
            if (ts.isDecorator(up) || ts.isImportDeclaration(up)) excused = true;
            // An exception's own sentence is the previous test's business.
            if (ts.isNewExpression(up) && up.expression.getText(file.tree).endsWith('Exception')) excused = true;
            if (ts.isCallExpression(up)) {
              call ??= up;
              if (/^(both|bothText)$/.test(up.expression.getText(file.tree))) excused = true;
            }
          }
          const callee = call?.expression.getText(file.tree).replace(/\s+/g, '') ?? '';
          if (messagePosition && !excused && speaksForZod(callee, file.rel)) {
            oneLanguage.push(`${at(file, node)} — ${written(node).slice(0, 60)}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(file.tree);
    }
    expect(oneLanguage).toEqual([]);
  });

  it('the two languages are given in the right order, and are two', () => {
    const wrong: string[] = [];
    /** Letters English does not write. In the second argument, they mean the French was put there. */
    const FRENCH_ONLY = /[àâäéèêëîïôöùûüçœ«»]/i;
    let pairs = 0;

    for (const file of files) {
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && /^(both|bothText)$/.test(node.expression.getText(file.tree)) && node.arguments.length === 2) {
          const [fr, en] = node.arguments;
          if (isText(fr) && isText(en)) {
            pairs++;
            if (written(fr).trim() === written(en).trim()) wrong.push(`${at(file, node)} — the same sentence twice: ${written(fr).slice(0, 50)}`);
            if (FRENCH_ONLY.test(written(en))) wrong.push(`${at(file, node)} — French where the English goes: ${written(en).slice(0, 50)}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(file.tree);
    }
    // Hundreds of them: far fewer would mean this read the wrong thing.
    expect(pairs).toBeGreaterThan(300);
    expect(wrong).toEqual([]);
  });
});
