import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-2xl px-4 py-24 sm:px-6">
        <h1 className="font-display text-[2rem] font-extrabold tracking-[-0.02em]">Cette page n’existe pas</h1>
        <p className="mt-3 text-muted-foreground">
          L’adresse a peut-être changé. Reprenez depuis l’accueil des guides, ou cherchez un mot dans le champ en haut de la page.
        </p>
        <Link href="/" className="mt-6 inline-block rounded-full bg-accent px-5 py-2.5 text-[0.9375rem] font-semibold text-background">
          Accueil des guides
        </Link>
      </main>
    </>
  );
}
