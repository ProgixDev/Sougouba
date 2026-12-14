/** The web site's « Me prévenir » list (migration 0093). */
export const waitlist = {
  title: 'Liste d’attente',
  description: 'Les adresses laissées sur le site pour être prévenu de l’ouverture des applications.',
  count: { one: '{count} inscrit', other: '{count} inscrits' },
  export: 'Exporter (CSV)',
  exportEmpty: 'Rien à exporter pour l’instant.',
  email: 'Adresse courriel',
  source: 'Provenance',
  date: 'Inscrit le',
  sources: {
    landing: 'Site web',
  },
  emptyTitle: 'Personne pour l’instant',
  emptyDescription: 'Les adresses laissées dans « Me prévenir » sur sougouba.ca apparaîtront ici.',
  loadFailed: 'La liste n’a pas pu être chargée.',
};
