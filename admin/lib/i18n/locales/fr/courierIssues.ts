/** Problems couriers report during a run: the queue with its figures, and one report. */
export const courierIssues = {
  list: {
    title: 'Incidents livreurs',
    description: 'Problèmes signalés par les livreurs pendant une course.',
    tabs: {
      open: 'Ouverts',
      resolved: 'Résolus',
      all: 'Tous',
    },
    columns: {
      order: 'Commande',
      courier: 'Livreur',
      shop: 'Commerce',
      reason: 'Motif',
      reported: 'Signalé',
      status: 'Statut',
    },
    kpis: {
      open: 'Ouverts',
      openHint: 'Un livreur attend une décision',
      resolved: 'Résolus',
      reported30: '{count} signalés sur 30 jours',
      avgTime: 'Délai moyen',
      avgTimeHint: 'Du signalement à la résolution',
    },
    reasons: {
      title: 'Motifs',
      subtitle: 'Tous les incidents, par cause',
    },
    empty: {
      title: 'Aucun incident',
      description: 'Aucun incident ne correspond à ce filtre pour le moment.',
    },
  },
  detail: {
    /** An incident opened by « Je ne peux plus livrer »: the courier has the order and cannot go on. */
    cannotDeliver: {
      title: 'Le livreur a la commande et ne peut plus la livrer',
      body: 'Envoyez un autre livreur : la commande repart en recherche, à récupérer là où il se trouve, et il est payé pour la distance parcourue. Cela clôt cet incident. Si personne ne peut la reprendre, annulez la commande depuis sa page.',
    },
    notFound: 'Incident introuvable',
    title: 'Incident — {reason}',
    unassignedCourier: 'Livreur non assigné',
    orderLink: 'Commande #{id}',
    markResolved: 'Marquer résolu',
    report: 'Échange avec le livreur',
    resolvedOn: 'Résolu le {date}',
    statusResolved: 'Résolu',
    /** Whose turn it is, on an open incident. */
    yourTurn: 'À vous de répondre',
    awaitingCourier: 'En attente du livreur',
    /** The name over the closing line: an administrator's answer, or the delivery that closed it. */
    answer: 'Réponse de Sougouba',
    closedByDelivery: 'Clos par la livraison',
    replied: 'Message envoyé au livreur.',
    openHint: 'Vous pouvez lire cet incident. Y répondre demande le droit de résoudre les incidents.',
    /** A courier waiting at a door nobody answers, while it is happening. */
    waiting: {
      title: 'Le livreur attend à la porte',
      running: 'Le client est prévenu. Le livreur pourra déposer la commande à la porte à {ready}. Un appel au client est ce qui aide le plus.',
      over: 'L’attente est terminée depuis {ready} : le livreur peut déposer la commande à la porte, photo à l’appui.',
    },
    confirm: {
      title: 'Marquer cet incident comme résolu ?',
      description: 'Expliquez ce qui a été fait — le livreur lit cette note comme réponse, et elle reste consultable.',
      noteLabel: 'Note de résolution',
    },
    resolved: 'Incident marqué comme résolu.',
  },
  /** The box the back office writes to the courier in. */
  thread: {
    adminLabel: 'Répondre au livreur',
    adminPlaceholder: 'Dites-lui quoi faire, ou posez une question…',
    adminHint: 'Le livreur est prévenu et peut vous répondre. L’incident reste ouvert : « Marquer résolu » le clôt.',
  },
  /** The lines of an incident nobody typed: written by the wait at the door, and by the delivery that ends it. */
  auto: {
    absentWait: 'Client injoignable à la livraison : le livreur attend à la porte.',
    leftAtDoor: 'Commande déposée à la porte après l’attente, photo à l’appui.',
    handedOver: 'Le client s’est présenté : commande remise.',
  },
};
