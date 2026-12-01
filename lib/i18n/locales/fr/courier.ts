import { plural } from '../plural';

/** Livreur-facing screens. Keyed `courier.<file>.<element>`. */
export const courier = {
  tabs: {
    missions: 'Missions',
    history: 'Courses',
    earnings: 'Gains',
    profile: 'Profil',
  },
  earningsScreen: {
    runs: 'Courses',
    title: 'Vos gains',
    collected: 'Encaissé',
    emptyTitle: 'Rien sur cette période',
    payoutNote:
      'Vos gains sont virés chaque semaine sur le compte bancaire relié via Stripe. Les pourboires vous reviennent intégralement.',
  },
  payouts: {
    nextPayout: 'Prochain versement',
    activeTitle: 'Versements actifs',
    activeBody: 'Stripe dépose vos gains sur votre compte bancaire.',
    reviewTitle: 'Vérification en cours',
    reviewBody: 'Stripe vérifie vos informations. Vos gains vous attendent d’ici là.',
    reviewCta: 'Revoir mes informations',
    setupTitle: 'Ajoutez votre compte bancaire',
    setupBody:
      'Vos gains restent en attente tant qu’aucun compte n’est relié. Stripe recueille vos coordonnées bancaires — Sougouba ne les voit jamais.',
    setupCta: 'Configurer mes versements',
    unavailableTitle: 'Statut indisponible',
    unavailableBody: 'Impossible de joindre le service de paiement pour le moment. Vos gains sont bien enregistrés.',
    row: { active: 'Actifs', review: 'En vérification', setup: 'À configurer', unavailable: 'Indisponible', loading: '…' },
  },
  historyScreen: {
    title: 'Vos courses',
    delivered: 'Livrées',
    emptyTitle: 'Aucune course',
    emptyBody: 'Vos livraisons terminées s’afficheront ici.',
  },
  profile: {
    /** Under the three figures at the top: "6 courses", "4,0 note", "55 km parcourus". */
    stats: {
      runs: 'courses',
      rating: 'note',
      /** In the rating's place, for a courier nobody has rated yet. */
      newcomer: 'nouveau',
      travelled: 'parcourus',
    },
    sector: 'Secteur',
    insurance: 'Assurance',
    payouts: 'Versements',
    memberSince: 'Membre depuis',
    /** The rows of "Votre rémunération". "Distance" is the same word in both languages and stays in the screen. */
    baseFare: 'Prise en charge',
    travelTime: 'Temps de trajet',
    tips: 'Pourboires',
    roleLabel: 'Livreur Sougouba',
    approved: 'Dossier validé',
    phone: 'Téléphone',
    yourFile: 'Votre dossier',
    yourPay: 'Votre rémunération',
    lifetimeEarnings: 'Gains cumulés',
    signOut: 'Se déconnecter',
  },
  delivery: {
    /** The screen's title: "Course SGB-1042", or the bare word while the order is still loading. */
    title: 'Course',
    titleWithReference: 'Course %{reference}',
    notFoundTitle: 'Course introuvable',
    tip: 'Pourboire',
    notFound: 'Cette course n’existe plus ou ne vous est pas attribuée.',
    codeTitle: 'Code de livraison',
    codeHint: 'Le client vous le donne à la remise. Il figure aussi sur sa commande.',
    toPickUp: 'À récupérer',
    distance: 'Distance de livraison',
    yourEarnings: 'Votre gain',
    reportProblem: 'Signaler un problème avec cette course',
    messageCustomer: 'Écrire au client',
    reported: 'Signalé',
  },
  /** Directions to a stop, in the phone's maps app — `hooks/useItinerary.ts`. */
  itinerary: {
    action: 'Itinéraire',
    toShop: 'Itinéraire vers le commerce',
    toCustomer: 'Itinéraire vers le client',
    title: 'Ouvrir l’itinéraire avec',
    appleMaps: 'Plans (Apple)',
    googleMaps: 'Google Maps',
    failedTitle: 'Impossible d’ouvrir l’itinéraire',
    failedBody: 'Aucune application de cartes n’a pu s’ouvrir sur ce téléphone.',
  },
  proof: {
    signHere: 'Signez ici',
    clearSignature: 'Effacer',
    /** The keypad's backspace, read out by a screen reader. */
    deleteDigit: 'Effacer',
    title: 'Confirmer la livraison',
    takePhoto: 'Prendre une photo',
    retakePhoto: 'Reprendre la photo',
    tapToShoot: 'Toucher pour photographier',
  },
  release: {
    action: 'Rendre cette course',
    lateHint: 'Si vous ne pouvez pas venir, rendez la course : une commande non récupérée à temps est confiée à un autre livreur.',
    title: 'Rendre la course',
    note: 'La commande repart tout de suite vers un autre livreur. Vous ne serez pas payé pour cette course et elle ne vous sera plus proposée.',
    why: 'Pourquoi la rendez-vous ?',
    details: 'Précisions',
    detailsRequired: 'Dites-nous pourquoi, en quelques mots.',
    submit: 'Rendre la course',
    failed: 'Impossible de rendre la course. Vérifiez votre connexion et réessayez.',
    tooLateTitle: 'Trop tard pour la rendre',
    tooLateBody: 'Vous avez déjà récupéré la commande. Si quelque chose bloque, signalez un problème : Sougouba prendra le relais.',
  },
  report: {
    title: 'Signaler un problème',
    whatHappened: 'Ce qui s’est passé',
    submit: 'Envoyer le signalement',
    note: 'Votre signalement est transmis à Sougouba. La course reste ouverte — vous avez toujours la commande.',
  },
  gate: {
    pendingBody:
      'La validation prend généralement un jour ouvrable. Vous recevrez une notification dès que votre dossier est approuvé.',
  },
  signup: {
    title: 'Devenir livreur',
    confirmed: 'Dossier envoyé',
    note: 'Ces informations sont transmises à Sougouba pour validation. Rien n’est publié.',
  },
  signupForm: {
    payoutLater:
      'Vos versements se configurent avec Stripe une fois votre dossier approuvé — vos coordonnées bancaires ne passent jamais par Sougouba.',
    phone: 'Téléphone',
    cityHint: 'Les villes où Sougouba a des courses aujourd’hui.',
    postalHint:
      'Doit correspondre à la ville choisie. Sert à vous proposer les courses près de chez vous.',
    howDoYouDeliver: 'Comment livrez-vous ?',
    plate: 'Plaque d’immatriculation',
    licence: 'Numéro de permis de conduire',
    vehicleInsurance: 'Assurance du véhicule',
    insurer: 'Compagnie d’assurance',
    policy: 'Numéro de police',
    expiry: 'Échéance (MM/AAAA)',
    insuranceNote: 'La preuve d’assurance se joint à l’étape suivante.',
    bikeNote:
      'Aucun document de véhicule n’est demandé pour une livraison à vélo. Votre pièce d’identité se joint à l’étape suivante.',
    bankName: 'Nom de la banque',
    chooseBank: 'Choisir votre banque',
    bankOther: 'Nom de votre banque',
    account: 'Numéro de compte',
    payoutNote:
      'Vos gains sont versés par dépôt direct. Ces informations restent visibles de vous seul.',
    transit: 'Transit (5 chiffres)',
    submit: 'Envoyer mon dossier',
    /** A file sent back for corrections, opened again with its answers. */
    resubmit: 'Renvoyer mon dossier',
    correctionTitle: 'Corriger mon dossier',
    correctionAsked: 'Ce que Sougouba vous demande',
    documentOnFile: 'Déjà au dossier. Joignez-en un nouveau seulement pour le remplacer.',
    /** Step 3 — the papers an administrator opens before approving the file. */
    documentsIntro:
      'Sougouba vérifie ces documents avant d’approuver votre dossier. Eux seuls y ont accès ; rien n’est montré aux clients ni aux commerces.',
    idDocument: 'Pièce d’identité',
    idDocumentHint: 'Permis de conduire, passeport ou carte d’assurance maladie, avec photo.',
    licenceDocument: 'Permis de conduire',
    licenceDocumentHint: 'Une photo nette du recto, en cours de validité.',
    insuranceDocument: 'Preuve d’assurance',
    insuranceDocumentHint: 'Le certificat de votre assureur, au nom du véhicule déclaré.',
  },
  signupSteps: {
    identity: 'Vous et votre ville',
    vehicle: 'Votre véhicule',
    documents: 'Vos documents',
    payout: 'Vos versements',
  },
  missionPhase: {
    to_pickup: 'En route vers le commerce',
    awaiting_pickup: 'Sur place — récupérez la commande',
    to_dropoff: 'En route vers le client',
    delivered: 'Livrée',
  },
  proofSteps: {
    code: 'Le client vous donne son code à 4 chiffres.',
    photo: 'Photographiez la commande à l’endroit où vous la laissez.',
    signature: 'Faites signer le client sur l’écran.',
    signatureCaptured: 'Signature recueillie à la livraison',
  },
  reportErrors: {
    describe: 'Décrivez brièvement ce qui s’est passé.',
    failed: 'Signalement impossible. Un problème a peut-être déjà été signalé.',
  },
  sendFailed: 'Envoi impossible. Veuillez réessayer.',
  insuranceLine: '%{insurer} — échéance %{expiry}',
  perKm: '%{amount} du kilomètre',
  perMin: '%{amount} la minute',
  pickupLegPaid: 'Le trajet jusqu’au commerce est payé aussi, au même tarif.',
  pickupLegPaidUpTo: 'Le trajet jusqu’au commerce est payé aussi, au même tarif, jusqu’à %{km} km.',
  mapPreview: 'Aperçu du trajet — la carte s’activera avec la clé Mapbox.',
  perRun: 'Par course',
  baseFarePerRun: '%{amount} par course',
  allYours: '100 % pour vous',
  noRunsToday: 'aucune course aujourd’hui',
  runsToday: plural({ zero: 'aucune course aujourd’hui', one: '%{count} course aujourd’hui', other: '%{count} courses aujourd’hui' }),
  bestDay: 'meilleur jour · %{label}',
  tipAmount: '%{amount} de pourboire',
  wrongCode: 'Code incorrect. Demandez-le au client.',
  yourBank: 'Votre banque',
  ranges: {
    today: 'Aujourd’hui',
    week: '7 jours',
    month: '30 jours',
  },
  missions: {
    waiting: 'En attente d’une course',
    offline: 'Vous êtes hors ligne',
    waitingBody: 'Nous vous proposons la prochaine commande prête près de vous.',
    offlineBody: 'Passez en ligne pour recevoir des propositions de course.',
    demoCode: 'Course de démonstration — code du client : %{code}',
  },
  /** The courier's portrait — the Profile tab, the registration form and the first-steps card. */
  photo: {
    choose: 'Choisir ma photo',
    label: 'Votre photo',
    hint: 'Un portrait net, visage dégagé. Le client la voit quand vous livrez.',
  },
  /** `CourierSetupCard` — what a newly approved courier still has to do before a first run. */
  gettingStarted: {
    title: 'Avant votre première course',
    progress: '%{done} sur %{total}',
    doneA11y: '%{step} : terminé',
    /** A permission the phone has stopped asking about — the row opens its Settings. */
    blockedHint: 'Refusée sur ce téléphone. Touchez pour ouvrir les réglages et l’autoriser.',
    payouts: {
      title: 'Configurez vos versements',
      hint: 'Sans compte bancaire relié, vos gains ne peuvent pas vous être versés.',
    },
    photo: {
      title: 'Ajoutez votre photo',
      hint: 'Le client voit qui lui apporte sa commande.',
    },
    notifications: {
      title: 'Autorisez les notifications',
      hint: 'Les offres de course arrivent par notification et ne restent que quelques secondes.',
    },
    location: {
      title: 'Autorisez votre position',
      hint: 'Elle sert à vous proposer les courses proches et à guider la livraison.',
    },
  },
  /** Going on shift without a payout account, while one is required — the missions screen and `useDispatchEngine`. */
  /** A shift the server refused — it says why in its own sentence; this is the title, and the words when it gave none. */
  shiftRefused: {
    title: 'Mise en service impossible',
    body: 'Votre dossier ne permet pas de vous mettre en service pour le moment.',
  },
  /** `app/(courier)/vehicle.tsx` — the courier's vehicle and papers, and asking for them to be changed. */
  vehicleFile: {
    title: 'Véhicule et documents',
    row: 'Véhicule et documents',
    insuranceExpired: 'Assurance échue',
    insuranceExpiring: 'Assurance à renouveler',
    pendingRow: 'Demande en cours',
    current: 'Votre dossier',
    expired: 'Échue',
    expiredNotice: 'Votre assurance est échue : vous ne pouvez plus vous mettre en service. Envoyez la nouvelle ci-dessous.',
    noFileTitle: 'Aucun dossier',
    noFileBody: 'Ce compte n’a pas de dossier livreur.',
    notApprovedTitle: 'Dossier en cours de validation',
    notApprovedBody: 'Vous pourrez modifier votre véhicule et vos documents une fois votre dossier approuvé.',
    unavailableTitle: 'Bientôt disponible',
    unavailableBody: 'La modification du dossier n’est pas encore disponible. Écrivez au soutien si votre véhicule ou votre assurance a changé.',
    pendingTitle: 'Demande envoyée',
    pendingBadge: 'En vérification',
    pendingBody: 'L’équipe Sougouba vérifie votre demande. Vous continuez à livrer avec votre dossier actuel en attendant.',
    papersOnly: 'De nouveaux documents, sans autre changement.',
    edit: 'Modifier ma demande',
    cancel: 'Annuler la demande',
    refusedTitle: 'Votre dernière demande n’a pas été retenue',
    refusedNoReason: 'Sougouba n’a pas précisé de motif. Vous pouvez envoyer une nouvelle demande.',
    formTitle: 'Demander une modification',
    formIntro: 'Changez ce qui a changé, joignez les documents demandés, puis envoyez. Votre dossier actuel reste valable jusqu’à la réponse de Sougouba.',
    fullName: 'Nom complet',
    nameHint: 'Tel qu’il figure sur votre pièce d’identité. Le client le voit à la livraison.',
    nameRequired: 'Indiquez votre nom complet.',
    documentsTitle: 'Documents à joindre',
    noDocuments: 'Aucun document à joindre pour cette modification.',
    missingDocument: 'Joignez ce document.',
    note: 'Message à Sougouba (facultatif)',
    submit: 'Envoyer la demande',
    nothingChanged: 'Modifiez au moins une information avant d’envoyer.',
    sendFailed: 'Envoi impossible. Veuillez réessayer.',
    fields: {
      fullName: 'Nom',
      vehicle: 'Véhicule',
      plate: 'Plaque',
      licenceNumber: 'Permis',
      insurerName: 'Assurance',
      policyNumber: 'Police',
      insuranceExpiry: 'Échéance',
    },
  },
  payoutRequired: {
    title: 'Configurez vos versements',
    body: 'Pour vous mettre en service, votre compte de versement doit être actif : c’est là que vos courses vous sont payées.',
    review: 'Stripe vérifie encore vos informations. Vous pourrez vous mettre en service dès que votre compte sera actif.',
    setUp: 'Configurer',
    later: 'Plus tard',
  },
  /** Android's permanent notification while a run's position is being sent — `lib/courierTracking.ts`. */
  tracking: {
    notificationTitle: 'Course en cours',
    notificationBody: 'Votre position est partagée avec le client jusqu’à la remise.',
  },
  gateCopy: {
    completeCta: 'Remplir mon dossier',
    completeBody: 'Il reste quelques informations avant de pouvoir livrer : vos coordonnées, votre véhicule et vos documents.',
    pendingTitle: 'Dossier en attente',
    completeTitle: 'Complétez votre dossier',
    pendingBody:
      'Votre dossier est déposé. Un administrateur Sougouba doit le valider avant que vous puissiez recevoir des courses.',
    /** The file came back with something to fix — the administrator's message follows. */
    changesTitle: 'Votre dossier est à corriger',
    changesBody:
      'Sougouba a lu votre dossier et vous demande une correction avant de l’approuver. Tout le reste est conservé : corrigez ce qui est demandé, puis renvoyez-le.',
    changesLabel: 'Ce qui est demandé',
    changesCta: 'Corriger mon dossier',
    /** Final. The administrator's reason follows. */
    rejectedTitle: 'Votre dossier n’a pas été retenu',
    rejectedBody: 'Sougouba a examiné votre dossier et ne peut pas l’accepter. Cette décision est définitive pour ce compte.',
    rejectedLabel: 'Motif',
    noReason: 'Aucune précision n’a été donnée.',
    contactSupport: 'Écrire au soutien',
  },
  earningsEmpty: {
    lifetime: 'Vous avez encaissé %{amount} depuis vos débuts. Passez en ligne pour ajouter à ce total.',
    body: 'Vos gains apparaîtront ici dès votre première course livrée.',
  },
  reportState: {
    alreadyTitle: 'Déjà signalé',
    nothingTitle: 'Rien à signaler',
    alreadyBody: 'Un problème a déjà été signalé sur cette course. Sougouba revient vers vous.',
    nothingBody: 'Cette course est terminée — il n’y a plus rien à débloquer.',
    notFoundTitle: 'Course introuvable',
  },
  signupConfirmed: {
    body: 'Votre candidature de livreur est partie en validation. Merci — nous revenons vers vous rapidement.',
    body3: 'Tant que le dossier est en attente, vous ne recevez aucune offre.',
    back: 'Retour aux missions',
    body1: 'Un administrateur Sougouba vérifie votre permis, votre assurance et vos coordonnées bancaires.',
    body2: 'Dès la validation, les courses proches de vous commencent à s’afficher.',
  },
  offer: {
    newRun: 'Nouvelle course',
    minimum: 'minimum',
    toPickup: '%{distance} pour le ramassage',
    toDropoff: '%{distance} de livraison',
    decline: 'Refuser',
    accept: 'Accepter',
    /** Accepting was refused: cancelled since, expired, or taken by another courier. */
    goneTitle: 'Cette course n’est plus disponible',
    goneBody: 'Elle a été annulée ou attribuée entre-temps. La prochaine arrive dès qu’une commande est prête près de vous.',
  },
  mission: {
    onSite: 'Sur place — récupérez la commande',
    delivered: 'Livrée',
    accepted: 'Course acceptée',
    yourVehicle: 'Votre véhicule',
  },
  runCount: plural({ zero: 'aucune course', one: '%{count} course', other: '%{count} courses' }),
  history: {
    fromCity: 'depuis %{city}',
    tip: '%{amount} de pourboire',
    runsWithDistance: '%{runs} · %{distance}',
  },
  shift: {
    /** What the switch does, read out by a screen reader. */
    goOnline: 'Passer en ligne',
    goOffline: 'Passer hors ligne',
    online: 'En ligne',
    offline: 'Hors ligne',
  },
  earnings: {
    /** `one` is suppletive — "hier" reads better than "les 1 jours précédents". */
    vsPrevious: plural({ one: 'Contre hier', other: 'Contre les %{count} jours précédents' }),
    vsPreviousShort: plural({ one: 'vs hier', other: 'vs %{count} j préc.' }),
    /**
     * Not a plural. "rien hier" and "pas de période à comparer" are different
     * *statements*, not two grammatical numbers of one — forcing them into one
     * key would leave a translator guessing which is which.
     */
    noComparisonYesterday: 'rien hier',
    noComparisonPeriod: 'pas de période à comparer',
    baseFareRow: 'Prise en charge (%{runs})',
    title: 'Gains · %{range}',
    distanceRow: 'Distance (%{distance})',
    tipsRow: 'Pourboires',
    rateNote:
      '%{base} par course plus %{perKm} du kilomètre livré. Les pourboires vous reviennent intégralement.',
    rateNoteWithTime:
      '%{base} par course, %{perKm} du kilomètre livré et %{perMin} la minute de trajet. Les pourboires vous reviennent intégralement.',
  },
  chart: {
    title: 'Gains par jour',
    selectedDay: '%{label} · %{runs}',
    bestDay: 'meilleur jour · %{label}',
    barA11y: '%{label}, %{amount}, %{runs}',
  },
};
