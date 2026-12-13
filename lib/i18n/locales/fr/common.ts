/** Shared by two or more personas. Anything used by exactly one belongs in that persona's file. */
export const common = {
  appName: 'Sougouba',
  continue: 'Continuer',
  cancel: 'Annuler',
  /** The one button of a dialog that only says something. */
  ok: 'Compris',
  save: 'Enregistrer',
  seeAll: 'Tout voir',
  retry: 'Réessayer',
  loading: 'Chargement…',
  comingSoon: 'Bientôt disponible',
  requiredField: 'Ce champ est requis',
  genericError: 'Une erreur s’est produite. Veuillez réessayer.',
  /** A dialog's title when something failed; its message says what. */
  errorTitle: 'Ça n’a pas fonctionné',
  /** Fallback when an order carries no customer name. */
  /** When a vendor name has not loaded yet, or the row predates the field. */
  genericShop: 'Commerce',
  genericCustomer: 'Client Sougouba',
  /** Day headings. The two nearest days get their names because that is how they are said out loud. */
  today: 'Aujourd’hui',
  yesterday: 'Hier',
  /**
   * Between items in a run-on list. A locale is entitled to a different one, so
   * it is a key rather than a `.join(', ')` buried in a component.
   */
  listSeparator: ', ',
  range7: '7 jours',
  range30: '30 jours',
  rangeDays: '%{count} jours',
  seeAllShort: 'Tout voir',
  later: 'Plus tard',
  order: 'Commande',
  orderRef: 'Commande %{reference}',
  delivery: 'Livraison',
  tracking: 'Suivi',
  dateAtTime: '%{date} à %{time}',
  stepLabel: 'Étape %{step} — %{title}',
  a11y: {
    edit: 'Modifier %{name}',
    navigateTo: 'Naviguer vers %{name}',
    remove: 'Supprimer %{name}',
    removeCard: 'Retirer la carte finissant par %{last4}',
    pointsEarned: 'Vous avez gagné %{count} points Sougouba',
    view: 'Voir %{name}',
    productOnSale: 'Produit en vente',
    addToCart: 'Ajouter %{name} au panier',
    runAt: 'Course chez %{shop}, %{amount}',
    priced: '%{name}, %{price}',
  },
  /**
   * What the app itself says when a request fails and the server sent no
   * sentence of its own (`data/http.ts`).
   */
  network: {
    timeout: 'La connexion a expiré. Vérifiez votre réseau et réessayez.',
    unreachable: 'Impossible de joindre le serveur. Vérifiez votre connexion.',
    sessionExpired: 'Votre session a expiré. Reconnectez-vous.',
    forbidden: 'Vous n’avez pas accès à cette ressource.',
    notFound: 'Introuvable.',
    conflict: 'Cette action entre en conflit avec un changement récent.',
    server: 'Le serveur a rencontré un problème. Réessayez dans un instant.',
    failed: 'La requête a échoué. Réessayez.',
  },
  /** A file that did not reach storage — the upload goes straight there, so no server sentence exists for it. */
  upload: {
    photoFailed: 'Envoi de la photo impossible. Veuillez réessayer.',
    documentFailed: 'Envoi du document impossible. Veuillez réessayer.',
  },
  /** Android's notification categories, as the phone's own settings list them (`lib/push.ts`). */
  notificationChannels: {
    orders: 'Commandes',
    offers: 'Offres de livraison',
  },
  ui: {
    back: 'Retour',
    close: 'Fermer %{label}',
    choose: 'Choisir',
    city: 'Ville',
    cityPick: 'Choisissez votre ville parmi celles où Sougouba livre.',
    showPassword: 'Afficher le mot de passe',
    hidePassword: 'Masquer le mot de passe',
    /**
     * The a11y separator. French puts a space before the colon and English does
     * not — an invisible difference a screen reader still pauses on, and the
     * reason this is a key rather than a `' : '` in JSX.
     */
    labelledValue: '%{label} : %{value}',
    quantity: 'Quantité : %{qty}',
    decrease: 'Diminuer la quantité',
    removeFromCart: 'Retirer du panier',
    increase: 'Augmenter la quantité',
  },
  price: {
    subtotal: 'Sous-total',
    /** GST/QST in English; the Québec acronyms are the French ones. */
    gst: 'Taxe fédérale (TPS)',
    qst: 'Taxe provinciale (TVQ)',
    delivery: 'Livraison',
    deliveryWithDistance: 'Livraison (%{distance})',
    points: 'Points Sougouba',
    coupon: 'Code promo',
    couponNamed: 'Code promo (%{code})',
    total: 'Total',
  },
  roleSelect: {
    title: 'Vous êtes...',
    body: 'Ce choix détermine votre expérience Sougouba — il ne peut pas être changé plus tard.',
    customer: {
      title: 'Je suis client',
      body: 'Je veux commander des produits auprès de commerces près de chez moi.',
    },
    business: {
      title: 'Je suis commerçant',
      body: 'Je veux inscrire ma boutique et vendre sur Sougouba.',
    },
    courier: {
      title: 'Je suis livreur',
      body: 'Je veux livrer les commandes des commerces de ma ville.',
    },
  },
  preferences: {
    title: 'Préférences',
    /** The courier profile said "Thème sombre" and the customer "Mode sombre". One control, one word. */
    darkMode: 'Mode sombre',
    darkModeA11y: 'Activer le mode sombre',
    language: 'Langue',
  },
  rating: {
    /** Read aloud for each star, and for a read-only row. */
    value: '%{value} sur 5',
  },
  /** `useImagePicker` — the one sheet every photo field opens. */
  imagePicker: {
    takePhoto: 'Prendre une photo',
    choosePhoto: 'Choisir dans la galerie',
    cameraDeniedTitle: 'Appareil photo non autorisé',
    cameraDeniedBody: 'Autorisez l’accès à l’appareil photo dans les réglages, ou choisissez une photo dans la galerie.',
    add: 'Ajouter une photo',
    change: 'Changer',
    remove: 'Retirer la photo',
    unsupportedTitle: 'Format non accepté',
    unsupportedBody: 'Choisissez une photo JPEG, PNG ou WebP.',
    uploadFailedTitle: 'Photo non envoyée',
    uploadFailed: 'Envoi de la photo impossible. Vérifiez votre connexion et réessayez.',
  },
  /** `useSignOut` — the one question asked before signing out, on the three profiles. */
  signOut: {
    confirmTitle: 'Se déconnecter ?',
    confirmBody: 'Vous ne recevrez plus de notifications sur cet appareil jusqu’à votre prochaine connexion.',
    confirmAction: 'Se déconnecter',
  },
  /** One wording for the three profiles: the consequence is the same whatever the role. */
  deleteAccount: {
    action: 'Supprimer mon compte',
    confirmTitle: 'Supprimer votre compte ?',
    confirmBody:
      'Votre profil, vos adresses et vos favoris seront supprimés définitivement, et vos points Sougouba seront perdus. L’historique des commandes est conservé sans votre nom, pour des raisons comptables. Cette action est irréversible.',
    confirmAction: 'Supprimer',
    failedTitle: 'Suppression impossible',
    /** What has to be typed before the button works — `DeleteAccountSheet`. */
    confirmWord: 'SUPPRIMER',
    typePrompt: 'Pour confirmer, écrivez %{word} ci-dessous.',
    typeLabel: 'Écrivez %{word}',
    keep: 'Garder mon compte',
  },
  /** How to reach the door: checkout, the address form, the courier's run and the order. */
  deliveryInstructions: {
    title: 'Instructions de livraison',
    hand: 'En main propre',
    door: 'Laisser à la porte',
    handHint: 'Le livreur vous remet la commande et vous lui donnez le code de livraison.',
    doorHint: 'Le livreur dépose la commande devant votre porte et la prend en photo.',
    unit: 'Appartement, étage',
    unitPlaceholder: 'Ex. App. 4, 2e étage',
    doorCode: 'Code de la porte',
    doorCodePlaceholder: 'Ex. 4821#',
    notes: 'Instructions pour le livreur',
    notesPlaceholder: 'Ex. Sonnez à l’interphone, porte de côté…',
    remembered: 'Enregistré pour vos prochaines commandes à cette adresse.',
    leaveAtDoor: 'À laisser à la porte',
    handToCustomer: 'À remettre en main propre',
    doorCodeLabel: 'Code de porte',
    unitLabel: 'Appartement',
    none: 'Aucune instruction',
  },
  /** The chat between a shopper and the courier carrying their order. Same screen on both sides. */
  orderChat: {
    title: 'Messages',
    withName: 'Discussion avec %{name}',
    courierFallback: 'Votre livreur',
    customerFallback: 'Le client',
    placeholder: 'Écrire un message…',
    send: 'Envoyer',
    empty: 'Aucun message pour l’instant. Les messages restent liés à cette commande.',
    closed: 'Cette commande est terminée : la conversation est en lecture seule.',
    notYet: 'La discussion s’ouvre dès qu’un livreur accepte votre commande.',
    loadFailed: 'Impossible de charger la conversation.',
    failed: 'Non envoyé.',
    read: 'Lu',
    privacy: 'Votre numéro de téléphone n’est pas partagé.',
    unreadA11y: 'Messages non lus : %{count}',
    quickCustomer: {
      comingDown: 'Je descends',
      leaveAtDoor: 'Laissez-la devant la porte',
      twoMinutes: 'J’arrive dans 2 minutes',
      thanks: 'Merci !',
    },
    quickCourier: {
      arrived: 'Je suis arrivé',
      downstairs: 'Je suis en bas',
      cantFind: 'Je ne trouve pas l’adresse',
      onMyWay: 'Je suis en route',
    },
  },
};
