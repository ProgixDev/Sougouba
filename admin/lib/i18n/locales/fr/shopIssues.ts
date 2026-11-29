/** Problems shops report on their orders: the queue, and one report. */
export const shopIssues = {
  list: {
    title: 'Signalements commerces',
    description: 'Problèmes signalés par les commerces sur leurs commandes : livreur, client, paiement.',
    tabs: {
      open: 'Ouverts',
      resolved: 'Traités',
      all: 'Tous',
    },
    columns: {
      order: 'Commande',
      shop: 'Commerce',
      reason: 'Motif',
      courier: 'Livreur',
      reported: 'Signalé',
      status: 'Statut',
    },
    empty: {
      title: 'Aucun signalement',
      description: 'Aucun signalement ne correspond à ce filtre pour le moment.',
    },
  },
  detail: {
    notFound: 'Signalement introuvable',
    title: 'Signalement — {reason}',
    noCourier: 'Aucun livreur assigné',
    customer: 'Client : {name}',
    orderLink: 'Commande #{id}',
    shopLink: 'Fiche du commerce',
    markResolved: 'Marquer traité',
    report: 'Message du commerce',
    resolvedOn: 'Traité le {date}',
    confirm: {
      title: 'Marquer ce signalement comme traité ?',
      description:
        'Expliquez ce qui a été fait. La note est ajoutée au signalement : c’est la réponse que le commerce lira dans son application.',
      noteLabel: 'Réponse au commerce',
    },
    resolved: 'Signalement marqué comme traité. Le commerce est prévenu.',
    reportedBy: 'Signalé par {shop} le {date}',
    statusResolved: 'Traité',
    answer: 'Réponse de Sougouba',
    /** Under an open report: what the answer is for, and what to do before writing it. */
    openHint:
      'Le commerce lira votre réponse sous son message. Joignez-le si besoin — ses coordonnées sont à droite —, puis marquez le signalement traité.',
    contacts: {
      title: 'Contacts',
      shop: 'Commerce',
      customer: 'Client',
      courier: 'Livreur',
      contactName: 'Contact : {name}',
      call: 'Appeler {name}',
      write: 'Écrire à {name}',
      noPhone: 'Pas de numéro',
      noCourier: 'Aucun livreur sur cette commande',
      unavailable: 'Les coordonnées n’ont pas pu être lues.',
    },
  },
};
