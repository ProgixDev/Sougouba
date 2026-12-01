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
    /** An open report the team has answered: it is the shop's turn. */
    awaitingShop: 'En attente du commerce',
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
    report: 'Conversation avec le commerce',
    resolvedOn: 'Traité le {date}',
    confirm: {
      title: 'Marquer ce signalement comme traité ?',
      description:
        'Écrivez la conclusion : ce qui a été fait. C’est le dernier message de la conversation — le commerce le lira dans son application et ne pourra plus répondre.',
      noteLabel: 'Conclusion pour le commerce',
    },
    resolved: 'Signalement marqué comme traité. Le commerce est prévenu.',
    reportedBy: 'Signalé par {shop} le {date}',
    statusResolved: 'Traité',
    answer: 'Réponse de Sougouba',
    /** Under an open report, for someone who may not write on it. */
    openHint:
      'Ce signalement est ouvert. Le commerce et l’équipe Sougouba s’y écrivent ; il se clôt avec une conclusion.',
    /** On an open report: whose turn it is. */
    yourTurn: 'À vous de répondre',
    replied: 'Message envoyé. Le commerce est prévenu.',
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
  /** The conversation on a report — `ShopIssueThread`, in the back office and in the shop's portal. */
  thread: {
    you: 'Vous',
    send: 'Envoyer',
    sending: 'Envoi…',
    failed: 'Message non envoyé. Veuillez réessayer.',
    /** Photos on a report or a message — `ShopIssuePhotoPicks`. */
    addPhotos: 'Ajouter des photos',
    removePhoto: 'Retirer cette photo',
    tooMany: '3 photos au maximum.',
    photosHint: 'Jusqu’à 3 photos (JPEG, PNG ou WebP, 8 Mo chacune). Seuls Sougouba et le commerce les voient.',
    /** The back office's box. */
    adminLabel: 'Répondre au commerce',
    adminPlaceholder: 'Posez une question, ou dites ce qui est en cours…',
    adminHint: 'Le commerce est prévenu et peut vous répondre. Le signalement reste ouvert : « Marquer traité » le clôt.',
    /** The shop's box, in its portal. */
    shopLabel: 'Écrire à Sougouba',
    shopPlaceholder: 'Répondez, ou ajoutez une précision…',
    shopHint: 'Votre message est transmis à l’équipe Sougouba.',
    shopTurn: 'Sougouba attend votre réponse.',
  },
};
