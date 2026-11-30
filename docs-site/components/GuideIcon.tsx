import { Bike, ShieldCheck, Store, type LucideIcon } from 'lucide-react';
import type { GuideSlug } from '@/lib/guides';

const ICONS: Record<GuideSlug, LucideIcon> = {
  'back-office': ShieldCheck,
  commercants: Store,
  livreurs: Bike,
};

/** The guide's mark: a shield for the team that oversees, a shop, a bike. */
export function GuideIcon({ guide, size = 18 }: { guide: GuideSlug; size?: number }) {
  const Icon = ICONS[guide];
  return <Icon size={size} strokeWidth={2} aria-hidden />;
}
