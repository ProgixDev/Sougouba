/**
 * The merchant portal's shop components (`components/merchant/`): the shop's
 * details, its opening hours, its shelves, its subscription, its payouts, and
 * the form fields they share.
 */
export const portalShop = {
  saveFailed: 'Enregistrement impossible. Veuillez réessayer.',
  saved: 'Boutique enregistrée',
  fixFields: 'Corrigez les champs indiqués avant d’enregistrer.',
  unsaved: {
    title: 'Modifications non enregistrées',
    body: 'Votre vitrine et vos horaires changent pour les clients dès l’enregistrement.',
  },
  nav: {
    label: 'Sections de la boutique',
    vitrine: 'Vitrine',
    horaires: 'Horaires',
    rayons: 'Rayons',
    menu: 'Sections du menu',
    abonnement: 'Abonnement',
  },
  /** The preview of the shop's page at the top of « Boutique ». */
  hero: {
    label: 'Aperçu de votre boutique',
    preview: 'Aperçu client',
    type: {
      grocery: 'Épicerie',
      restaurant: 'Restaurant',
    },
    status: {
      approved: 'En ligne',
      pending: 'En cours de vérification',
      changes_requested: 'Dossier à corriger',
      suspended: 'Suspendue',
      rejected: 'Demande non retenue',
      subscription_hold: 'Hors ligne',
    },
    openUntil: 'Ouvert · ferme à {time}',
    opensAt: 'Fermé · ouvre à {time}',
    opensTomorrow: 'Fermé · ouvre demain à {time}',
    opensOn: 'Fermé · ouvre {day} à {time}',
    closedAllWeek: 'Fermé toute la semaine',
    eta: '{minutes} min',
    halal: 'Halal',
  },
  /** `ShopInfoCard` — what customers read about the shop. */
  info: {
    title: 'Votre vitrine',
    subtitle: 'Ce que les clients voient en ouvrant votre page. L’aperçu ci-dessus suit ce que vous tapez.',
    cover: 'Photo de couverture',
    coverHelper: 'Une photo large de votre boutique ou de vos produits. JPEG, PNG ou WebP, 8 Mo au maximum.',
    name: 'Nom de la boutique',
    specialty: 'Spécialité',
    specialtyHelper: 'En quelques mots : « Épicerie sénégalaise », « Pâtisserie orientale »…',
    etaLabel: 'Délai annoncé',
    etaHelper: 'Préparation et livraison, annoncées aux clients : de 10 à 180 minutes.',
    minutes: 'min',
    halal: 'Certifié halal',
    halalHint: 'Affiche le badge halal sur votre boutique.',
    nothingToSave: 'Rien à enregistrer',
    errors: {
      name: 'Nom de la boutique requis',
      specialty: 'Entre 3 et 40 caractères',
      eta: 'Entre 10 et 180 minutes',
    },
  },
  /** `ShopHoursCard`. The days' names come from `Intl`, not from here. */
  hours: {
    title: 'Horaires d’ouverture',
    subtitle: 'En dehors de ces heures, votre boutique s’affiche fermée et ne reçoit pas de commandes.',
    summary: {
      one: 'Ouvert {count} jour sur 7 · {hours} h par semaine, heure de Montréal',
      other: 'Ouvert {count} jours sur 7 · {hours} h par semaine, heure de Montréal',
    },
    summaryClosed: 'Fermé toute la semaine : activez au moins un jour pour recevoir des commandes.',
    today: 'Aujourd’hui',
    copyMonday: 'Copier le lundi sur toute la semaine',
    openSwitch: '{day} : ouvert',
    closed: 'Fermé',
    opening: '{day}, ouverture',
    to: 'à',
    closing: '{day}, fermeture',
    invalid: 'Heures invalides',
    wrongOrder: 'L’heure de fermeture doit suivre l’heure d’ouverture.',
  },
  /** `ShopSectionsCard` — « rayons » for a grocery, « sections du menu » for a restaurant. */
  sections: {
    shelves: {
      title: 'Rayons',
      intro: 'Les rayons de votre boutique : « Épices », « Boissons », « Surgelés »… Chaque produit est rangé dans un rayon.',
      empty: 'Aucun rayon pour l’instant. Ajoutez-en un pour pouvoir créer des produits.',
      nameLabel: 'Nom du rayon',
      newLabel: 'Nouveau rayon',
      removeBody: 'Seul un rayon vide peut être supprimé. Les produits ne sont jamais supprimés avec lui.',
      count: { one: '{count} rayon', other: '{count} rayons' },
      placeholder: 'Épices, Boissons, Surgelés…',
    },
    menu: {
      title: 'Sections du menu',
      intro: 'Les parties de votre menu : « Entrées », « Plats », « Boissons »… Chaque plat est rangé dans une section.',
      empty: 'Aucune section pour l’instant. Ajoutez-en une pour pouvoir créer des plats.',
      nameLabel: 'Nom de la section',
      newLabel: 'Nouvelle section',
      removeBody: 'Seule une section vide peut être supprimée. Les plats ne sont jamais supprimés avec elle.',
      count: { one: '{count} section', other: '{count} sections' },
      placeholder: 'Entrées, Plats, Desserts…',
    },
    saveName: 'Enregistrer le nom',
    rename: 'Renommer {name}',
    remove: 'Supprimer {name}',
    removeTitle: 'Supprimer « {name} » ?',
    addFailed: 'Ajout impossible. Veuillez réessayer.',
    renameFailed: 'Modification impossible. Veuillez réessayer.',
    removeFailed: 'Suppression impossible. Veuillez réessayer.',
    notEmpty: 'Il contient encore des produits. Déplacez-les ou supprimez-les d’abord.',
  },
  /** `SubscriptionCard`. */
  /** The screen an unpaid shop gets in place of its pages — `SubscriptionGate`. The app's own, in the same words. */
  paywall: {
    title: 'Abonnez-vous pour continuer à vendre',
    /** Why — one of these four, followed by `offline`. */
    freeOver: 'Votre période gratuite est terminée.',
    ended: 'Votre abonnement a pris fin.',
    pastDue: 'Le paiement de votre abonnement a été refusé.',
    never: 'L’abonnement mensuel est requis pour vendre sur Sougouba.',
    offline: 'Votre boutique est hors ligne : les clients ne la voient plus et vous ne recevez pas de nouvelles commandes.',
    commissionLine: 'En plus de la commission de {rate} sur chaque vente.',
    backOnline: 'Votre boutique revient en ligne dès le paiement.',
    unavailable: 'Le paiement est momentanément indisponible. Réessayez dans un instant.',
    check: 'J’ai déjà payé : vérifier',
    loadFailed: 'Impossible de lire votre abonnement.',
    retry: 'Réessayer',
    stillOpen: 'Toujours accessible',
    orders: 'Commandes en cours',
    ordersHint: 'Les commandes déjà reçues se poursuivent.',
    money: 'Versements et relevés',
    moneyHint: 'Ce que vous avez vendu vous est toujours versé.',
  },
  subscription: {
    title: 'Abonnement mensuel',
    intro: 'Un montant fixe par mois, en plus de la commission sur chaque vente. Prélevé sur votre carte par Stripe.',
    status: {
      inactive: 'Non abonné',
      active: 'Actif',
      pastDue: 'Paiement en retard',
      canceled: 'Annulé',
    },
    loadFailed: 'Impossible de lire votre abonnement. Rechargez la page.',
    perMonth: 'par mois',
    monthly: 'Abonnement',
    commission: 'Commission',
    perSale: 'par vente',
    secure: 'Paiement sécurisé par Stripe : Sougouba ne voit jamais votre carte.',
    unavailable: 'Le paiement en ligne de l’abonnement n’est pas encore activé. Vous serez prévenu dès qu’il le sera.',
    opening: 'Ouverture…',
    updateCard: 'Mettre à jour ma carte',
    manage: 'Gérer mon abonnement',
    subscribe: 'S’abonner',
    stripeFailed: 'Ouverture de Stripe impossible. Veuillez réessayer.',
    /** A subscription bought in the mobile app: Apple or Google bill it, not Stripe. */
    inStore: 'Abonnement actif, payé via {store} depuis l’application. Gérez-le ou résiliez-le dans les réglages de votre téléphone.',
    inStorePastDue: 'Le paiement de votre abonnement via {store} a échoué. Mettez-le à jour dans les réglages de votre téléphone : votre boutique revient en ligne dès qu’il passe.',
    describe: {
      cancelling: 'Résilié : votre abonnement reste actif jusqu’au {date}.',
      nextCharge: 'Prochain prélèvement le {date}.',
      active: 'Votre abonnement est actif.',
      pastDue: 'Le dernier prélèvement a échoué. Mettez votre carte à jour pour garder votre abonnement.',
      canceled: 'Votre abonnement est terminé. Vous pouvez vous réabonner quand vous voulez.',
      inactive: 'Vous n’êtes pas encore abonné.',
    },
    /** Shown under the description while the subscription is required to sell. */
    notice: {
      offline: 'Votre boutique est hors ligne tant que l’abonnement n’est pas réglé. Elle revient en ligne dès le paiement.',
      /** Offline for want of a payout account, not for the subscription. */
      offlinePayouts: 'Votre boutique est hors ligne tant que votre compte de versement n’est pas actif. Configurez vos versements : elle passe en ligne dès que Stripe l’active.',
      offlineOn: 'Sans règlement, votre boutique sera mise hors ligne le {date}.',
      required: 'L’abonnement est requis pour que votre boutique soit en ligne.',
      /** A shop selling on its free period; `date` is the period's last day. */
      freeUntil: 'Gratuit jusqu’au {date}. Abonnez-vous d’ici là pour que votre boutique reste en ligne.',
    },
    /** Under the subscribe button, while subscribing now would not charge the card yet. */
    firstCharge: 'En vous abonnant aujourd’hui, votre carte ne sera débitée que le {date}.',
  },
  /** `PayoutsCard`. */
  payouts: {
    intro: 'Chaque semaine, pour les commandes livrées : vos produits et leurs taxes, moins la commission et vos codes promo.',
    nextTitle: 'Prochain versement',
    nextOn: '{date}',
    nextOnWithOrders: { one: '{date} · {count} commande livrée', other: '{date} · {count} commandes livrées' },
    summaryFailed: 'Le montant à verser n’a pas pu être lu. Rechargez la page.',
    none: 'Aucun versement pour l’instant. Le premier part avec le versement de la semaine qui suit votre première commande livrée.',
    onItsWay: 'En cours',
    orders: { one: '{count} commande', other: '{count} commandes' },
    state: {
      active: {
        label: 'Versements actifs',
        body: 'Stripe dépose votre part des ventes sur votre compte bancaire, chaque semaine.',
      },
      review: {
        label: 'Vérification en cours',
        body: 'Stripe vérifie vos informations. Vos ventes s’accumulent d’ici là et seront versées ensuite.',
      },
      setup: {
        label: 'Compte bancaire à ajouter',
        body: 'Votre part des ventes reste en attente tant qu’aucun compte n’est relié. Stripe recueille vos coordonnées bancaires — Sougouba ne les voit jamais.',
      },
      unavailable: {
        label: 'Statut indisponible',
        body: 'Impossible de joindre le service de paiement pour le moment. Vos ventes sont bien enregistrées.',
      },
    },
    negative: 'Des remboursements dépassent vos ventes livrées depuis le dernier versement. La différence sera retenue sur les prochains.',
    notOpen: 'Les versements automatiques ne sont pas encore ouverts par Sougouba. Vos ventes sont enregistrées et figurent sur vos relevés.',
    opening: 'Ouverture…',
    setUp: 'Configurer mes versements',
    review: 'Revoir mes informations',
    stripeFailed: 'Ouverture de Stripe impossible. Veuillez réessayer.',
    recent: 'Derniers versements',
  },
  /** `fields.tsx` — the form controls shared by the shop page and the product form. */
  fields: {
    image: {
      choose: 'Choisir une photo',
      replace: 'Remplacer la photo',
      remove: 'Retirer la photo',
      uploading: 'Envoi…',
      formats: 'JPEG, PNG ou WebP, 8 Mo au maximum.',
      uploadFailed: 'Envoi de la photo impossible.',
    },
  },
};
