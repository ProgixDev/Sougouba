/** Orders in the back office: the list with its alerts and figures, and one order's file. */
export const orders = {
  /** Who is speaking, and the name shown when a person has none. */
  roles: {
    customer: 'Client',
    merchant: 'Commerçant',
    courier: 'Livreur',
  },
  list: {
    title: 'Commandes',
    description: 'Toutes les commandes de la plateforme, et leur tendance.',
    filters: {
      allStatuses: 'Tous les statuts',
      searchPlaceholder: 'Rechercher un numéro ou un client…',
    },
    columns: {
      order: 'Commande',
      customer: 'Client',
      shop: 'Commerce',
      date: 'Date',
      total: 'Total',
      status: 'Statut',
    },
    csv: {
      type: 'Type',
      courier: 'Livreur',
      subtotal: 'Sous-total ($)',
      total: 'Total ($)',
      refundedOn: 'Remboursé le',
      refundAmount: 'Montant remboursé ($)',
      dispute: 'Litige',
      courierIssue: 'Incident livreur',
    },
    /** « 3 h 10 » — minutes and days are in `common.time`. */
    waitHours: '{hours} h {minutes}',
    autoCancelOff: 'L’annulation automatique est désactivée : c’est à vous de décider.',
    /** The card of stuck orders on top of the list — the three kinds below are its tabs. */
    stuck: {
      heading: 'À traiter maintenant',
      summary: {
        one: '{count} commande bloquée attend une décision',
        other: '{count} commandes bloquées attendent une décision',
      },
      tabs: { waiting: 'Sans livreur', lateDeliveries: 'Livraison en retard', latePickups: 'Livreur absent', unanswered: 'Sans réponse' },
      columns: {
        order: 'Commande',
        shop: 'Commerce',
        customer: 'Client',
        courier: 'Livreur',
        amount: 'Montant',
        waiting: 'Attente',
        late: 'Retard',
      },
      showAll: 'Voir les {count}',
      showLess: 'Afficher moins',
    },
    unanswered: {
      title: { one: '{count} commande sans réponse du commerce', other: '{count} commandes sans réponse du commerce' },
      autoCancel:
        'Une commande sans réponse est annulée et remboursée automatiquement après {minutes} min. Celles-ci attendent depuis plus d’un jour : elles restent à annuler à la main.',
    },
    lateDeliveries: {
      title: {
        one: '{count} livraison en cours, en retard chez le client',
        other: '{count} livraisons en cours, en retard chez le client',
      },
      customerReported: 'non reçue selon le client',
      cannotGoOn: 'le livreur ne peut plus livrer',
      explanation:
        'Le livreur a récupéré la commande et dépasse de plus de {minutes} min l’heure d’arrivée prévue chez le client. Rien n’est annulé automatiquement : il a la commande. Ouvrez-la pour l’appeler, ou appeler le client.',
    },
    latePickups: {
      title: {
        one: '{count} commande acceptée par un livreur qui ne vient pas',
        other: '{count} commandes acceptées par un livreur qui ne vient pas',
      },
      autoRelease:
        'Un livreur en retard de {minutes} min perd la course, qui repart vers un autre. Celles-ci n’ont pas été reprises : retard de plus d’un jour, ou un incident a été signalé dessus.',
      autoReleaseOff: 'Le retrait automatique est désactivé : c’est à vous de décider.',
      courier: 'Livreur : {name}',
      issueReported: 'incident signalé',
      late: '{duration} de retard',
    },
    waiting: {
      title: { one: '{count} commande prête sans livreur', other: '{count} commandes prêtes sans livreur' },
      intro: 'Prêtes depuis plus de {minutes} min, aucun livreur ne les a prises.',
      autoCancel:
        'Elles sont annulées et remboursées automatiquement après {minutes} min — sauf celles qui attendent depuis plus d’un jour, qui restent à traiter à la main.',
      noCourierInRange: 'aucun livreur à portée',
      handover: 'relais : commande entre les mains d’un livreur',
      couriersAsked: { one: '{count} livreur sollicité', other: '{count} livreurs sollicités' },
    },
    /** A row's refund: a badge by its status and the amount under its total. */
    refund: {
      full: 'Remboursée',
      partial: 'Remboursement partiel',
      amount: '{amount} remboursés',
    },
    kpis: {
      orders30: 'Commandes · 30 j',
      ordersHint: '{today} aujourd’hui · {active} en cours',
      gmv30: 'Volume d’affaires · 30 j',
      avgBasket: 'Panier moyen {amount}',
      unassigned: 'Sans livreur',
      unassignedHint: 'Commandes prêtes ou en préparation, en attente d’un livreur',
      cancelRate30: 'Taux d’annulation · 30 j',
      refunded: '{amount} remboursés',
    },
    charts: {
      gmvByDay: 'Volume d’affaires par jour',
      gmvByDayHint: 'Total des commandes, hors annulées, 30 jours',
      byStatus: 'Par statut',
      byStatusHint: 'Commandes des 30 derniers jours',
      delivered: 'Livrées',
      outForDelivery: 'En livraison',
      preparing: 'En préparation',
      cancelled: 'Annulées',
    },
    empty: {
      title: 'Aucune commande',
      description: 'Aucune commande ne correspond à ce filtre pour le moment.',
    },
  },
  detail: {
    notFound: 'Commande introuvable',
    title: 'Commande #{id}',
    receipt: {
      label: 'Reçu',
      numbered: 'Reçu {number}',
      emailedOn: 'envoyé au client le {date}',
      notEmailed: 'pas encore envoyé par courriel',
      pdf: 'Reçu (PDF)',
      resend: 'Renvoyer le reçu',
      sending: 'Envoi…',
      resent: 'Reçu renvoyé au client par courriel.',
      openFailed: 'Le reçu n’a pas pu être ouvert.',
      sendFailed: 'Le reçu n’a pas pu être envoyé.',
    },
    /** The action: its button, its confirmation and what it answers. */
    cancel: {
      action: 'Annuler la commande',
      confirmTitle: 'Annuler cette commande ?',
      willRefund: 'Le client sera remboursé de {amount} et ses points lui reviennent.',
      nothingToRefund: 'Les points du client lui reviennent. Aucun paiement par carte à rembourser.',
      stockBack: 'Le stock est remis en rayon.',
      stockGone: 'La marchandise a quitté la boutique : le stock n’est pas remis en rayon.',
      /** The two decisions on an order a courier had already picked up. */
      keepSale: 'La boutique garde sa vente',
      keepSaleHint:
        'Elle a préparé la commande et l’a remise au livreur : elle est payée comme pour une commande livrée. Le remboursement du client est à la charge de Sougouba.',
      atFault: 'Le livreur n’a pas livré la commande',
      atFaultHint:
        'Inscrit à son dossier comme commande non livrée. Ne cochez pas si le livreur n’y est pour rien : accident, client introuvable, annulation demandée par le client.',
      saleNotKept:
        'La vente n’a pas pu être laissée à la boutique : aucune part n’est enregistrée pour cette commande. Si elle doit être payée, voyez-le avec elle.',
      courierCarrying:
        'Attention : un livreur a déjà récupéré cette commande. Il sera libéré et ne sera pas payé pour cette course.',
      courierAssigned: 'Le livreur assigné sera libéré.',
      courierHolding: 'Attention : la commande est encore entre les mains de {name}, qui attendait un autre livreur.',
      final: 'Le client, le commerçant et le livreur sont prévenus. Cette action est définitive.',
      reasonLabel: 'Motif (visible dans le journal d’audit)',
      refundFailed: 'Commande annulée, mais le remboursement n’est pas parti. Remboursez le client depuis Stripe.',
      refunded: 'Commande annulée. {amount} remboursés au client.',
      noRefund: 'Commande annulée. Aucun paiement à rembourser.',
      failed: 'La commande n’a pas pu être annulée.',
    },
    /** The card on an order that was cancelled. */
    cancellation: {
      on: 'Le',
      reason: 'Motif',
      customerNote: 'Précisions du client',
      refund: 'Remboursement',
      noCardPayment: 'Aucun paiement par carte sur cette commande',
      shop: 'Boutique',
      shopKeeps: 'Garde sa vente : {amount} lui sont payés comme pour une commande livrée',
      courier: 'Livreur',
      courierAtFault: 'Commande ramassée et non livrée, inscrite à son dossier',
    },
    /** A courier who has the order and cannot go on: the request, the decision, the wait for the next courier. */
    handover: {
      action: 'Envoyer un autre livreur',
      requestTitle: 'Le livreur ne peut plus livrer cette commande : {reason}',
      requestBody: '{name} l’a signalé le {date}. Il a toujours la commande.',
      phone: 'Son téléphone : {phone}.',
      seePosition: 'Voir sa position sur la carte',
      noPosition: 'Sa position est inconnue : appelez-le.',
      whatToDo:
        '« Envoyer un autre livreur » remet la commande en recherche, à récupérer là où il se trouve ; il est payé pour la distance parcourue. Si personne ne peut la reprendre, annulez-la : le client est remboursé et la boutique garde sa vente.',
      confirmTitle: 'Envoyer un autre livreur ?',
      confirmBody:
        'La course de {name} s’arrête ici : il est payé pour la distance parcourue depuis la boutique et doit garder la commande jusqu’à l’arrivée du prochain livreur. La commande repart en recherche, à récupérer là où il se trouve. Le client est prévenu du changement.',
      done: 'Un autre livreur est recherché. Le premier est payé {amount} pour {km} parcourus.',
      failed: 'Le relais n’a pas pu être lancé.',
      pendingTitle: 'Relais en cours : la commande attend un autre livreur',
      pendingBody: '{name} ne peut plus livrer et garde la commande depuis le {date}.',
      searching: 'Aucun livreur ne l’a encore prise. Si personne ne vient, elle sera annulée automatiquement, le client remboursé, et la boutique gardera sa vente.',
      taken: '{name} a accepté et vient la récupérer.',
    },
    /** The customer said the order has not arrived, while it is still on the road. */
    notReceived: {
      title: 'Le client dit ne pas avoir reçu cette commande',
      body: 'Signalé le {date}. Le livreur a été prévenu que le client attend. Appelez le livreur ; s’il ne répond pas, annulez la commande : le client est remboursé et vous décidez si la boutique garde sa vente.',
    },
    /** The money sent back — its own card at the top, and a badge by the status. */
    refund: {
      badge: 'Remboursée',
      badgePartial: 'Remboursement partiel',
      badgeMissing: 'Remboursement non envoyé',
      title: 'Remboursé au client',
      titlePartial: 'Remboursé en partie au client',
      ofPaid: 'Sur {total} payés par carte',
      missingTitle: 'Remboursement non envoyé',
      missingBody: 'La commande est annulée, mais le client n’a pas été remboursé. Remboursez-le depuis Stripe.',
    },
    items: {
      title: 'Articles',
      qtyPrice: 'Qté {qty} × {price}',
      subtotal: 'Sous-total',
      gst: 'TPS',
      qst: 'TVQ',
      delivery: 'Livraison',
      points: 'Points Sougouba ({points} pts)',
      coupon: 'Code promo {code}',
      total: 'Total',
      refunded: 'Remboursé',
      kept: 'Encaissé après remboursement',
    },
    delivery: {
      title: 'Livraison',
      dropoff: 'Remise',
      leaveAtDoor: 'Laisser à la porte',
      inPerson: 'En main propre',
      unit: 'Appartement',
      doorCode: 'Code de porte',
      instructions: 'Instructions',
    },
    statusHistory: 'Historique du statut',
    releases: {
      title: 'Livreurs qui ont eu cette commande',
      deletedCourier: 'Livreur supprimé',
      cancelledAfterPickup: 'Avait récupéré la commande quand elle a été annulée',
      cancelledEnRoute: 'En route vers le commerce quand la commande a été annulée',
      noShow: 'Course retirée automatiquement : commande non récupérée à temps',
      notDelivered: 'Avait récupéré la commande et ne l’a pas livrée',
      breakdown: 'N’a pas pu terminer la livraison ; un autre livreur a été envoyé. Payé {amount} pour {km} parcourus',
      gaveBack: 'A rendu la course — {reason}',
      /** What happened, then what the courier wrote about it. */
      withNote: '{summary} : {note}',
    },
    dispute: {
      title: 'Litige — {reason}',
      link: 'Voir dans la file des litiges →',
    },
    courierIssue: {
      title: 'Incident livreur — {reason}',
      link: 'Voir dans la file des incidents →',
    },
    shopIssue: {
      title: 'Signalement du commerce — {reason}',
      link: 'Voir dans la file des signalements →',
    },
  },
};
