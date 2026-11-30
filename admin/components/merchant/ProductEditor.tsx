'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Apple, CircleDollarSign, EyeOff, LayoutList, Minus, Package, Plus, Tags, Trash2, X } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { ImageField, Switch, TextArea, Toggle } from './fields';
import { Callout, Chip, PortalSection, SaveBar, SelectInput, TextField } from './PortalUi';
import {
  createProduct,
  getMyShop,
  listCategories,
  removeProduct,
  updateProduct,
  uploadProductImage,
  type Category,
  type Product,
  type ProductInput,
  type Shop,
} from '@/lib/api/merchantCatalog';
import { failureMessage, moneyText, parseCount, parseMoney } from '@/lib/merchantForm';
import { formatCad, formatPercent } from '@/lib/format';
import { cn } from '@/lib/cn';
import { t, useLocale } from '@/lib/i18n';

/**
 * The product form of the merchant portal — one for "new" and for "edit".
 *
 * The fields and the rules are the mobile app's product form's: the API
 * validates both the same way, and what the form checks here is only what it
 * can say sooner and closer to the field than a refused save would.
 */

/** What both product pages need before the form can open: the shop's shelves and the platform's categories. */
export function useProductEditorData() {
  const [shop, setShop] = useState<Shop | null>(null);
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getMyShop().then(setShop).catch(() => setFailed(true));
    listCategories().then(setCategories).catch(() => setFailed(true));
  }, []);

  return { shop, categories, failed };
}

interface Form {
  name: string;
  description: string;
  sectionId: string;
  categoryId: string;
  price: string;
  compareAt: string;
  stock: string;
  isAvailable: boolean;
  tags: string;
  imageUrl: string;
  hasNutrition: boolean;
  calories: string;
  proteinG: string;
  fatG: string;
  weightG: string;
}

type Errors = Partial<Record<keyof Form, string>>;

const numberText = (value: number | undefined) => (value === undefined ? '' : String(value).replace('.', ','));

function initialForm(product: Product | undefined, shop: Shop): Form {
  return {
    name: product?.name ?? '',
    description: product?.description ?? '',
    // A shop with a single shelf has nothing to choose between.
    sectionId: product?.sectionId ?? (shop.sections.length === 1 ? shop.sections[0].id : ''),
    categoryId: product?.categoryId ?? (shop.categoryIds.length === 1 ? shop.categoryIds[0] : ''),
    price: moneyText(product?.priceCad),
    compareAt: moneyText(product?.compareAtPriceCad),
    stock: product ? String(product.stockQty) : '',
    isAvailable: product?.isAvailable ?? true,
    tags: product?.tags.join(', ') ?? '',
    imageUrl: product?.imageUrl ?? '',
    hasNutrition: Boolean(product?.nutrition),
    calories: numberText(product?.nutrition?.calories),
    proteinG: numberText(product?.nutrition?.proteinG),
    fatG: numberText(product?.nutrition?.fatG),
    weightG: numberText(product?.nutrition?.weightG),
  };
}

/** The form as the API wants it, or what is wrong with it. `editing` decides how "no value" is said. */
function read(form: Form, editing: boolean): { input: ProductInput } | { errors: Errors } {
  const errors: Errors = {};

  const name = form.name.trim();
  if (name.length < 2) errors.name = t('portalProduct.errors.name');
  const description = form.description.trim();
  if (description.length < 10) errors.description = t('portalProduct.errors.description');
  if (!form.sectionId) errors.sectionId = t('portalProduct.errors.section');
  if (!form.categoryId) errors.categoryId = t('portalProduct.errors.category');

  const price = parseMoney(form.price);
  if (price === null || price <= 0) errors.price = t('portalProduct.errors.price');

  let compareAt: number | null = null;
  if (form.compareAt.trim()) {
    compareAt = parseMoney(form.compareAt);
    if (compareAt === null || compareAt <= 0) errors.compareAt = t('portalProduct.errors.compareAtInvalid');
    else if (price !== null && compareAt <= price) errors.compareAt = t('portalProduct.errors.compareAtTooLow');
  }

  const stock = parseCount(form.stock);
  if (stock === null) errors.stock = t('portalProduct.errors.stock');

  const tags = form.tags
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  if (tags.length > 20) errors.tags = t('portalProduct.errors.tags');

  let nutrition: ProductInput['nutrition'];
  if (form.hasNutrition) {
    const calories = parseCount(form.calories);
    if (calories === null) errors.calories = t('portalProduct.errors.calories');
    const grams = (key: 'proteinG' | 'fatG' | 'weightG') => {
      const value = parseMoney(form[key]);
      if (value === null) errors[key] = t('portalProduct.errors.grams');
      return value ?? 0;
    };
    nutrition = { calories: calories ?? 0, proteinG: grams('proteinG'), fatG: grams('fatG'), weightG: grams('weightG') };
  } else if (editing) {
    // An edit says "no nutrition" out loud; a new product simply has none.
    nutrition = null;
  }

  if (Object.keys(errors).length > 0 || price === null || stock === null) return { errors };

  return {
    input: {
      name,
      description,
      sectionId: form.sectionId,
      categoryId: form.categoryId,
      priceCad: price,
      // Same reason as nutrition: `null` takes a product off sale, and only an edit has a sale to take off.
      ...(compareAt !== null ? { compareAtPriceCad: compareAt } : editing ? { compareAtPriceCad: null } : {}),
      stockQty: stock,
      isAvailable: form.isAvailable,
      tags,
      imageUrl: form.imageUrl,
      ...(nutrition !== undefined ? { nutrition } : {}),
    },
  };
}

/**
 * Only what the merchant actually changed.
 *
 * Sending the whole form back would re-submit fields nobody touched, and the
 * API checks every field it is sent: a product whose photo predates Storage
 * paths (an absolute URL from the seeded catalogue) would have its price edit
 * refused over a photo that was never part of it.
 */
function changesTo(product: Product, input: ProductInput): Partial<ProductInput> {
  const patch: Partial<ProductInput> = {};
  if (input.name !== product.name) patch.name = input.name;
  if (input.description !== product.description) patch.description = input.description;
  if (input.sectionId !== product.sectionId) patch.sectionId = input.sectionId;
  if (input.categoryId !== product.categoryId) patch.categoryId = input.categoryId;
  if (input.priceCad !== product.priceCad) patch.priceCad = input.priceCad;
  if ((input.compareAtPriceCad ?? null) !== (product.compareAtPriceCad ?? null)) patch.compareAtPriceCad = input.compareAtPriceCad ?? null;
  if (input.stockQty !== product.stockQty) patch.stockQty = input.stockQty;
  if (input.isAvailable !== product.isAvailable) patch.isAvailable = input.isAvailable;
  if (input.imageUrl !== product.imageUrl) patch.imageUrl = input.imageUrl;
  // Compared the way the API stores them: trimmed, lower-cased, without repeats.
  const tags = [...new Set(input.tags.map((tag) => tag.toLowerCase()))];
  if (tags.join('\n') !== product.tags.join('\n')) patch.tags = input.tags;
  const before = product.nutrition ?? null;
  const after = input.nutrition ?? null;
  const sameNutrition =
    before === null || after === null
      ? before === after
      : before.calories === after.calories && before.proteinG === after.proteinG && before.fatG === after.fatG && before.weightG === after.weightG;
  if (!sameNutrition) patch.nutrition = after;
  return patch;
}

export function ProductEditor({ product, shop, categories }: { product?: Product; shop: Shop; categories: Category[] }) {
  useLocale();
  const router = useRouter();
  const toast = useToast();
  const [initial, setInitial] = useState<Form>(() => initialForm(product, shop));
  const [form, setForm] = useState<Form>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const shelf = shop.vendorType === 'restaurant' ? t('portalProduct.shelf.restaurant') : t('portalProduct.shelf.grocery');
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  function set<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  }

  async function save() {
    const result = read(form, Boolean(product));
    if ('errors' in result) {
      setErrors(result.errors);
      toast('error', t('portalProduct.toast.fixFields'));
      return;
    }
    const patch = product ? changesTo(product, result.input) : null;
    if (patch && Object.keys(patch).length === 0) {
      // Only what the API would store the same way was touched (spaces, a tag's case): nothing to send.
      setInitial(form);
      toast('info', t('portalProduct.toast.noChanges'));
      return;
    }
    setSaving(true);
    try {
      if (product && patch) await updateProduct(product.id, patch);
      else await createProduct(result.input);
      toast('success', product ? t('portalProduct.toast.saved') : t('portalProduct.toast.added'));
      router.push('/merchant/products');
    } catch (error) {
      toast('error', failureMessage(error, t('portalProduct.toast.saveFailed')));
      setSaving(false);
    }
  }

  async function remove() {
    if (!product) return;
    setDeleting(true);
    try {
      await removeProduct(product.id);
      toast('success', t('portalProduct.toast.removed'));
      router.push('/merchant/products');
    } catch (error) {
      toast('error', failureMessage(error, t('portalProduct.toast.removeFailed')));
      setDeleting(false);
      setConfirmingDelete(false);
    }
  }

  if (shop.sections.length === 0) {
    return (
      <Card className="flex flex-col items-start gap-3 p-6">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-200">
          <LayoutList size={20} />
        </div>
        <Text variant="subtitle">{t('portalProduct.noSections.title')}</Text>
        <Text variant="body" tone="muted" className="max-w-xl">
          {t('portalProduct.noSections.body')}
        </Text>
        <Link
          href="/merchant/shop#rayons"
          className="mt-1 inline-flex h-11 items-center rounded-full bg-primary px-5 font-sans text-[0.875rem] font-semibold text-primary-foreground shadow-cta-primary"
        >
          {t('portalProduct.noSections.link')}
        </Link>
      </Card>
    );
  }

  const price = parseMoney(form.price);
  const compareAt = parseMoney(form.compareAt);
  const discount = price !== null && compareAt !== null && compareAt > price ? 1 - price / compareAt : null;
  const stock = parseCount(form.stock);
  const tags = form.tags
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      noValidate
      className="flex flex-col gap-6"
    >
      {product?.hiddenByAdmin && (
        <Callout tone="danger" icon={EyeOff} title={t('portalProduct.hidden.title')}>
          {product.hiddenByAdmin.reason
            ? t('portalProduct.hidden.reason', { reason: product.hiddenByAdmin.reason.replace(/[.\s]+$/, '') })
            : t('portalProduct.hidden.noReason')}{' '}
          {t('portalProduct.hidden.fix')}
        </Callout>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,21rem)]">
        <div className="flex min-w-0 flex-col gap-6">
          <PortalSection icon={Package} title={t('portalProduct.details.title')} subtitle={t('portalProduct.details.subtitle')}>
            <div className="flex flex-col gap-5">
              <TextField label={t('portalProduct.details.name')} required value={form.name} error={errors.name} maxLength={80} onChange={(value) => set('name', value)} />
              <TextArea
                label={t('portalProduct.details.description')}
                required
                value={form.description}
                error={errors.description}
                // Counted until it is long enough, then what to put in it.
                helper={
                  form.description.trim().length < 10
                    ? t('portalProduct.details.descriptionCount', { count: form.description.trim().length })
                    : t('portalProduct.details.descriptionHelper')
                }
                maxLength={2000}
                onChange={(value) => set('description', value)}
              />
              <div className="grid gap-5 sm:grid-cols-2">
                <SelectInput
                  label={shelf}
                  required
                  value={form.sectionId}
                  error={errors.sectionId}
                  placeholder={t('portalProduct.details.choose')}
                  options={shop.sections.map((section) => ({ value: section.id, label: section.nameFr }))}
                  onChange={(value) => set('sectionId', value)}
                />
                <SelectInput
                  label={t('portalProduct.details.category')}
                  required
                  value={form.categoryId}
                  error={errors.categoryId}
                  helper={t('portalProduct.details.categoryHelper')}
                  placeholder={t('portalProduct.details.choose')}
                  options={categories.map((category) => ({ value: category.id, label: category.nameFr }))}
                  onChange={(value) => set('categoryId', value)}
                />
              </div>
            </div>
          </PortalSection>

          <PortalSection icon={CircleDollarSign} title={t('portalProduct.pricing.title')} subtitle={t('portalProduct.pricing.subtitle')}>
            <div className="flex flex-col gap-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <TextField
                  label={t('portalProduct.pricing.price')}
                  required
                  inputMode="decimal"
                  value={form.price}
                  error={errors.price}
                  unit="$"
                  align="right"
                  onChange={(value) => set('price', value)}
                />
                <TextField
                  label={t('portalProduct.pricing.compareAt')}
                  inputMode="decimal"
                  value={form.compareAt}
                  error={errors.compareAt}
                  unit="$"
                  align="right"
                  helper={discount !== null ? t('portalProduct.pricing.discountShown', { discount: formatPercent(discount) }) : t('portalProduct.pricing.compareAtHelper')}
                  onChange={(value) => set('compareAt', value)}
                />
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <div className="w-full max-w-[15rem]">
                  <span className="mb-1.5 block font-sans text-[0.8125rem] font-medium text-foreground">
                    {t('portalProduct.pricing.stock')}
                    <span className="ml-0.5 text-destructive">*</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <StepButton label={t('portalProduct.pricing.less')} onClick={() => set('stock', String(Math.max(0, (stock ?? 0) - 1)))} disabled={(stock ?? 0) <= 0}>
                      <Minus size={16} />
                    </StepButton>
                    <TextField label={t('portalProduct.pricing.stock')} hideLabel inputMode="numeric" value={form.stock} align="right" className="min-w-0 flex-1" onChange={(value) => set('stock', value)} />
                    <StepButton label={t('portalProduct.pricing.more')} onClick={() => set('stock', String((stock ?? 0) + 1))}>
                      <Plus size={16} />
                    </StepButton>
                  </div>
                </div>
                <StockPill stock={stock} />
              </div>
              {errors.stock && (
                <p role="alert" className="-mt-3 font-sans text-[0.75rem] text-destructive">
                  {errors.stock}
                </p>
              )}
              <div className="rounded-xl border border-border px-4 py-3.5">
                <Toggle label={t('portalProduct.pricing.available')} hint={t('portalProduct.pricing.availableHint')} checked={form.isAvailable} onChange={(checked) => set('isAvailable', checked)} />
              </div>
            </div>
          </PortalSection>

          <PortalSection icon={Tags} title={t('portalProduct.details.tags')} subtitle={t('portalProduct.details.tagsHelper')}>
            <TagsField value={form.tags} error={errors.tags} onChange={(value) => set('tags', value)} />
          </PortalSection>

          <PortalSection
            icon={Apple}
            title={t('portalProduct.nutrition.title')}
            subtitle={t('portalProduct.nutrition.hint')}
            aside={<Switch checked={form.hasNutrition} onChange={(checked) => set('hasNutrition', checked)} label={t('portalProduct.nutrition.title')} />}
          >
            {form.hasNutrition ? (
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <TextField label={t('portalProduct.nutrition.calories')} inputMode="numeric" unit={t('portalProduct.nutrition.kcal')} align="right" value={form.calories} error={errors.calories} onChange={(value) => set('calories', value)} />
                <TextField label={t('portalProduct.nutrition.protein')} inputMode="decimal" unit="g" align="right" value={form.proteinG} error={errors.proteinG} onChange={(value) => set('proteinG', value)} />
                <TextField label={t('portalProduct.nutrition.fat')} inputMode="decimal" unit="g" align="right" value={form.fatG} error={errors.fatG} onChange={(value) => set('fatG', value)} />
                <TextField label={t('portalProduct.nutrition.weight')} inputMode="decimal" unit="g" align="right" value={form.weightG} error={errors.weightG} onChange={(value) => set('weightG', value)} />
              </div>
            ) : (
              <Text variant="body" tone="muted">
                {t('portalProduct.nutrition.off')}
              </Text>
            )}
          </PortalSection>

          {product && (
            <Card className="flex flex-col gap-3 border border-destructive/25 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6" elevated={false}>
              <div>
                <Text variant="body" className="font-semibold">
                  {t('portalProduct.danger.title')}
                </Text>
                <Text variant="caption" tone="muted" className="mt-0.5 max-w-lg">
                  {t('portalProduct.danger.body')}
                </Text>
              </div>
              <Button variant="danger" onClick={() => setConfirmingDelete(true)} disabled={saving || deleting}>
                <Trash2 size={15} /> {t('portalProduct.actions.remove')}
              </Button>
            </Card>
          )}
        </div>

        <aside className="order-first flex flex-col gap-4 lg:sticky lg:top-6 lg:order-none">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
              <Text as="h2" variant="subtitle">
                {t('portalProduct.preview.title')}
              </Text>
              <ProductStateBadge hidden={Boolean(product?.hiddenByAdmin)} available={form.isAvailable} stock={stock} />
            </div>
            <div className="flex flex-col gap-4 p-5">
              <ImageField label={t('portalProduct.photo')} hideLabel value={form.imageUrl} upload={uploadProductImage} onChange={(path) => set('imageUrl', path)} previewClassName="w-full" />
              <div className="flex flex-col gap-1.5">
                <Text variant="caption" tone="muted">
                  {shop.sections.find((section) => section.id === form.sectionId)?.nameFr ?? shelf}
                </Text>
                <Text variant="subtitle" className="[overflow-wrap:anywhere]">
                  {form.name.trim() || t('portalProduct.preview.untitled')}
                </Text>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-display text-[1.375rem] font-bold tabular text-foreground">{price !== null ? formatCad(price) : '—'}</span>
                  {discount !== null && compareAt !== null && (
                    <>
                      <span className="font-sans text-[0.875rem] tabular text-muted-foreground line-through">{formatCad(compareAt)}</span>
                      <Badge tone="secondary">−{formatPercent(discount)}</Badge>
                    </>
                  )}
                </div>
                {tags.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {tags.slice(0, 6).map((tag) => (
                      <span key={tag} className="rounded-full bg-muted px-2 py-0.5 font-sans text-[0.6875rem] font-semibold text-muted-foreground">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>
          <Text variant="caption" tone="muted" className="px-1">
            {t('portalProduct.preview.note')}
          </Text>
        </aside>
      </div>

      {(dirty || !product) && (
        <SaveBar
          title={product ? t('portalProduct.unsaved.title') : t('portalProduct.unsaved.newTitle')}
          body={product ? t('portalProduct.unsaved.body') : t('portalProduct.unsaved.newBody')}
          saving={saving || deleting}
          saveLabel={product ? undefined : t('portalProduct.actions.add')}
          onSave={() => void save()}
          onDiscard={
            product
              ? () => {
                  setForm(initial);
                  setErrors({});
                }
              : () => router.push('/merchant/products')
          }
        />
      )}

      <ConfirmDialog
        open={confirmingDelete}
        title={t('portalProduct.remove.title')}
        description={t('portalProduct.remove.body', { name: product?.name ?? '' })}
        confirmLabel={t('common.actions.delete')}
        tone="destructive"
        busy={deleting}
        onConfirm={remove}
        onCancel={() => setConfirmingDelete(false)}
      />
    </form>
  );
}

function StepButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  useLocale();
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border-[1.5px] border-border-strong text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/** Where the stock leaves the product, said beside the number. */
function StockPill({ stock }: { stock: number | null }) {
  useLocale();
  if (stock === null) return null;
  const [tone, label] =
    stock === 0
      ? (['bg-destructive/10 text-destructive', t('portalProduct.pricing.soldOut')] as const)
      : stock <= 5
        ? (['bg-mustard-50 text-mustard-800 dark:bg-mustard-950 dark:text-mustard-200', t('portalProduct.pricing.low')] as const)
        : (['bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-200', t('portalProduct.pricing.inStock')] as const);
  return <span className={cn('mb-2 rounded-full px-2.5 py-1 font-sans text-[0.75rem] font-semibold', tone)}>{label}</span>;
}

/** What a customer would be told of the product right now. */
export function ProductStateBadge({ hidden, available, stock }: { hidden: boolean; available: boolean; stock: number | null }) {
  useLocale();
  if (hidden) return <Badge tone="destructive">{t('portalProduct.status.hidden')}</Badge>;
  if (!available) return <Badge tone="neutral">{t('portalProduct.status.offSale')}</Badge>;
  if (stock === 0) return <Badge tone="warning">{t('portalProduct.status.soldOut')}</Badge>;
  return <Badge tone="success">{t('portalProduct.status.onSale')}</Badge>;
}

/**
 * The tags as chips: typed and added with Entrée or a comma, taken off with
 * their cross. The form keeps them as the comma-separated text it always had.
 */
function TagsField({ value, error, onChange }: { value: string; error?: string; onChange: (value: string) => void }) {
  useLocale();
  const [typing, setTyping] = useState('');
  const tags = value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const write = (next: string[]) => onChange(next.join(', '));
  // Tags are words of the catalogue, offered in the reader's language.
  const suggestions = t('portalProduct.details.tagSuggestions')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const add = (raw: string) => {
    const tag = raw.trim().replace(/,+$/, '').trim();
    if (!tag || tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) return;
    write([...tags, tag]);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className={cn('flex min-h-11 flex-wrap items-center gap-1.5 rounded-lg border-[1.5px] bg-card px-2.5 py-2', error ? 'border-destructive' : 'border-border-strong focus-within:border-primary')}>
        {tags.map((tag) => (
          <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-forest-50 py-1 pl-2.5 pr-1 font-sans text-[0.75rem] font-semibold text-forest-800 dark:bg-forest-950 dark:text-forest-100">
            {tag}
            <button
              type="button"
              aria-label={t('portalProduct.details.removeTag', { tag })}
              onClick={() => write(tags.filter((existing) => existing !== tag))}
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full hover:bg-forest-100 dark:hover:bg-forest-900"
            >
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          value={typing}
          aria-label={t('portalProduct.details.addTag')}
          placeholder={tags.length === 0 ? t('portalProduct.details.tagsPlaceholder') : ''}
          onChange={(e) => {
            const next = e.target.value;
            if (next.endsWith(',')) {
              add(next);
              setTyping('');
            } else setTyping(next);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(typing);
              setTyping('');
            } else if (e.key === 'Backspace' && !typing && tags.length > 0) {
              write(tags.slice(0, -1));
            }
          }}
          onBlur={() => {
            if (typing.trim()) {
              add(typing);
              setTyping('');
            }
          }}
          className="h-7 min-w-[8rem] flex-1 bg-transparent px-1 font-sans text-[0.875rem] text-foreground outline-none placeholder:text-muted-foreground/70"
        />
      </div>
      {error && (
        <p role="alert" className="-mt-1.5 font-sans text-[0.75rem] text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 font-sans text-[0.75rem] text-muted-foreground">{t('portalProduct.details.suggestions')}</span>
        {suggestions.filter((suggestion) => !tags.some((tag) => tag.toLowerCase() === suggestion.toLowerCase())).map((suggestion) => (
          <Chip key={suggestion} onClick={() => add(suggestion)}>
            + {suggestion}
          </Chip>
        ))}
      </div>
    </div>
  );
}
