/** The platform settings page: commission, subscription, loyalty rules and the automatic delays. */
export const settings = {
  title: 'Paramètres de la plateforme',
  description: 'Monétisation et règles du programme de fidélité, appliquées à toute la plateforme.',
  saving: 'Enregistrement…',
  readOnly: 'Lecture seule — votre rôle ne permet pas de modifier les paramètres.',
  saved: 'Paramètres enregistrés.',
  saveFailed: 'Les paramètres n’ont pas pu être enregistrés.',
  monetization: {
    title: 'Monétisation',
    intro: 'Appliquées simultanément à chaque commerçant — commission par vente et abonnement mensuel.',
    commissionRate: 'Taux de commission (%)',
    commissionHelper: 'Calculé sur le sous-total des ventes, hors taxes et livraison.',
    monthlySubscription: 'Abonnement mensuel (CAD)',
  },
  subscriptionRule: {
    title: 'Abonnement obligatoire pour vendre',
    intro:
      'Quand l’abonnement est exigé, un commerce approuvé n’apparaît aux clients et ne reçoit de commandes que si son abonnement est en règle, ou pendant sa période gratuite. Les commandes déjà passées sont menées à terme. Le commerce revient en ligne de lui-même dès que l’abonnement est payé.',
    stateOff: 'L’abonnement n’est pas exigé : tous les commerces approuvés peuvent vendre.',
    stateOn: 'L’abonnement est exigé.',
    impact: {
      one: '{notInOrder} des {shops} commerces approuvés n’a pas d’abonnement en règle.',
      other: '{notInOrder} des {shops} commerces approuvés n’ont pas d’abonnement en règle.',
    },
    impactNone: 'Les {shops} commerces approuvés ont tous un abonnement en règle.',
    notEnforceable:
      'L’abonnement ne peut pas être exigé pour le moment : aucun montant mensuel n’est défini, ou Stripe n’est pas configuré sur ce serveur.',
    trialDays: 'Période gratuite (jours)',
    trialHelper:
      'Un commerce vend sans abonnement pendant ce nombre de jours après son approbation. Vaut pour les commerces approuvés à partir de maintenant : une date déjà annoncée à un commerce ne change pas. 0 = aucune période gratuite.',
    graceDays: 'Délai après un paiement échoué (jours)',
    graceHelper: 'Le commerce continue de vendre pendant ce délai, le temps que Stripe réessaie la carte. 0 = hors ligne dès le premier échec.',
    saveGrace: 'Enregistrer les délais',
    graceSaved: 'Délais enregistrés.',
    require: 'Exiger l’abonnement',
    stopRequiring: 'Ne plus exiger l’abonnement',
    requireTitle: 'Exiger l’abonnement ?',
    requireBody: {
      one: '{count} commerce sera mis hors ligne tout de suite, et son commerçant en sera avisé. Il revient en ligne dès que l’abonnement est payé.',
      other: '{count} commerces seront mis hors ligne tout de suite, et leurs commerçants en seront avisés. Ils reviennent en ligne dès que l’abonnement est payé.',
    },
    /** With a free period: nobody goes offline today. `date` is the period's last day. */
    requireBodyFree: {
      one: '{count} commerce n’a pas d’abonnement en règle. Il reste en ligne gratuitement pendant {days} jours, jusqu’au {date} inclus. Son commerçant en est avisé tout de suite, puis 7 jours et 2 jours avant la fin. Sans abonnement à cette date, il sera mis hors ligne.',
      other: '{count} commerces n’ont pas d’abonnement en règle. Ils restent en ligne gratuitement pendant {days} jours, jusqu’au {date} inclus. Leurs commerçants en sont avisés tout de suite, puis 7 jours et 2 jours avant la fin. Sans abonnement à cette date, ils seront mis hors ligne.',
    },
    requireBodyNone: 'Aucun commerce ne sera mis hors ligne : tous ont un abonnement en règle.',
    stopTitle: 'Ne plus exiger l’abonnement ?',
    stopBody: 'Les commerces hors ligne pour leur abonnement reviennent en ligne tout de suite, payés ou non.',
    nowRequired: 'L’abonnement est maintenant exigé.',
    noLongerRequired: 'L’abonnement n’est plus exigé.',
  },
  payoutRule: {
    title: 'Compte de versement obligatoire',
    intro:
      'Les clients paient Sougouba, qui verse sa part à chaque commerce et à chaque livreur le vendredi, sur un compte Stripe qu’ils doivent ouvrir. Quand ce compte est exigé, un commerce n’apparaît aux clients, et un livreur ne peut se mettre en service, qu’une fois son compte actif. Sans cela, Sougouba encaisse de l’argent qu’elle ne peut pas reverser.',
    stateOff: 'Le compte de versement n’est pas exigé : un commerce peut vendre sans en avoir.',
    stateOn: 'Le compte de versement est exigé.',
    impact: {
      one: '{without} des {shops} commerces approuvés n’a pas de compte de versement actif.',
      other: '{without} des {shops} commerces approuvés n’ont pas de compte de versement actif.',
    },
    impactNone: 'Les {shops} commerces approuvés ont tous un compte de versement actif.',
    notEnforceable: 'Le compte de versement ne peut pas être exigé pour le moment : Stripe n’est pas configuré sur ce serveur.',
    require: 'Exiger le compte de versement',
    stopRequiring: 'Ne plus exiger le compte de versement',
    requireTitle: 'Exiger le compte de versement ?',
    requireBody: {
      one: '{count} commerce sera mis hors ligne tout de suite, et son commerçant en sera avisé. Il passe en ligne dès que son compte Stripe est actif. Les livreurs sans compte actif ne pourront plus se mettre en service.',
      other: '{count} commerces seront mis hors ligne tout de suite, et leurs commerçants en seront avisés. Ils passent en ligne dès que leur compte Stripe est actif. Les livreurs sans compte actif ne pourront plus se mettre en service.',
    },
    requireBodyNone: 'Aucun commerce ne sera mis hors ligne : tous ont un compte de versement actif. Les livreurs sans compte actif ne pourront plus se mettre en service.',
    stopTitle: 'Ne plus exiger le compte de versement ?',
    stopBody: 'Les commerces hors ligne faute de compte de versement reviennent en ligne tout de suite, et les livreurs peuvent se mettre en service sans compte.',
    nowRequired: 'Le compte de versement est maintenant exigé.',
    noLongerRequired: 'Le compte de versement n’est plus exigé.',
  },
  loyalty: {
    title: 'Points Sougouba (fidélité)',
    intro: 'Règles du programme de points, coupons et parrainage.',
    pointsPerCad: 'Points gagnés par $ dépensé',
    pointsPerCadRedeemed: 'Points requis pour 1 $ de rabais',
    redemptionCap: 'Plafond de rachat (% du sous-total)',
    pointsExpiry: 'Expiration des points (mois)',
    referralPoints: 'Points de parrainage (chaque partie)',
    referralMinFirstOrder: '1re commande min. pour parrainage (CAD)',
    doublePointsTitle: 'Journées points doublés',
    doublePointsBody: 'Double temporairement les points gagnés sur chaque commande livrée.',
  },
  shopConfirm: {
    title: 'Commande sans réponse du commerce',
    intro:
      'Le client paie en commandant. Si le commerce n’accepte pas la commande, il reçoit un rappel, puis elle est annulée et le client remboursé en totalité. Le délai compte à partir de la commande.',
    remindAfter: 'Rappeler le commerce après (minutes)',
    remindHelper: 'Une notification sur son téléphone, une seule fois. 0 = pas de rappel.',
    cancelAfter: 'Annuler et rembourser après (minutes)',
    cancelHelper: 'Doit être plus long que le délai de rappel. 0 = jamais automatiquement.',
  },
  courierLate: {
    title: 'Livreur qui ne vient pas chercher la commande',
    intro:
      'Un livreur qui accepte une course la bloque pour les autres. Le retard se compte à partir de l’heure d’arrivée estimée quand il a accepté (selon sa distance et son véhicule). La course retirée repart vers un autre livreur ; une course sur laquelle le livreur a signalé un incident n’est jamais retirée automatiquement.',
    remindAfter: 'Rappeler le livreur après (minutes de retard)',
    remindHelper: 'Une notification, une seule fois. 0 = pas de rappel.',
    releaseAfter: 'Retirer la course après (minutes de retard)',
    releaseHelper: 'Doit être plus long que le délai de rappel. 0 = jamais automatiquement.',
  },
  noCourier: {
    title: 'Commande prête, sans livreur',
    intro:
      'Ce qui arrive quand une commande est prête et qu’aucun livreur ne la prend. Le délai compte à partir du moment où elle est prête — ou du moment où un livreur l’a rendue.',
    alertAfter: 'Prévenir l’équipe après (minutes)',
    alertHelper: 'Un courriel à l’équipe, et la commande s’affiche en haut de la page Commandes.',
    cancelAfter: 'Annuler et rembourser après (minutes)',
    cancelHelper: 'Doit être plus long que le délai d’alerte. 0 = jamais automatiquement : l’équipe décide.',
  },
};
