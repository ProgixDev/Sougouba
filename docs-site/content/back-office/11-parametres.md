---
title: Régler la plateforme
summary: La commission, l’abonnement et sa période gratuite, les points de fidélité et les délais automatiques.
---

La page **Paramètres** tient les règles qui s’appliquent à toute la plateforme. Quatre sections, dans le menu de gauche de la page.

## Enregistrer

Les chiffres des sections **Monétisation**, **Fidélité** et **Délais automatiques** forment un seul formulaire.

- Dès que vous modifiez une valeur, une barre **Modifications non enregistrées** apparaît en bas, avec **Annuler** et **Enregistrer**.
- Un point orange marque, dans le menu, les sections qui contiennent un changement.
- Rien ne s’applique tant que vous n’avez pas cliqué sur **Enregistrer**.

![La page Paramètres](/captures/back-office/parametres.webp "Les délais automatiques. Le déroulé au-dessus de chaque règle se met à jour pendant la saisie.")

## Monétisation

- **Taux de commission** : la part retenue sur le sous-total des ventes, hors taxes et livraison.
- **Abonnement mensuel** : le montant payé par chaque commerce.

## Conditions de vente

Ce qu’un commerce doit avoir pour apparaître aux clients. Chaque règle s’enregistre seule, derrière une confirmation qui annonce combien de commerces sont concernés.

| Règle | Quand elle est exigée |
|---|---|
| **Abonnement obligatoire pour vendre** | Un commerce sans abonnement en règle est mis hors ligne. Il revient seul dès qu’il paie. |
| **Compte de versement obligatoire** | Un commerce sans compte Stripe actif est hors ligne, et un livreur ne peut pas se mettre en service. |

Deux délais accompagnent l’abonnement. Ils s’enregistrent avec **Enregistrer les délais**, dans la carte de la règle.

- **Période gratuite** : le nombre de jours pendant lesquels un nouveau commerce vend sans abonnement, à compter de son approbation. **0** : aucune période gratuite.
- **Délai après un paiement échoué** : le temps pendant lequel le commerce continue de vendre, le temps que Stripe réessaie la carte. **0** : hors ligne dès le premier échec.

> [!WARNING]
> Exiger une règle peut mettre des commerces hors ligne. Lisez le nombre annoncé dans la fenêtre de confirmation avant de valider. Avec une période gratuite, personne n’est mis hors ligne le jour même : un compte à rebours commence, et chaque commerçant est prévenu.

> [!NOTE]
> Changer la période gratuite ne déplace pas une date déjà annoncée à un commerce. La nouvelle durée vaut pour les commerces approuvés ensuite.

## Fidélité

La section s’intitule **Points Sougouba (fidélité)** : les points gagnés par dollar dépensé, les points requis pour un dollar de rabais, le plafond de rachat, l’expiration des points, et le parrainage, avec les points offerts à chacun et le montant minimal de la première commande du filleul. L’interrupteur **Journées points doublés** double temporairement les points gagnés sur chaque commande livrée.

## Délais automatiques

Ce que la plateforme fait seule quand une commande se bloque. Une valeur de **0** veut dire « jamais automatiquement ».

| Situation | Premier délai | Second délai |
|---|---|---|
| **Commande sans réponse du commerce** | Rappel au commerce | Annulation et remboursement |
| **Livreur qui ne vient pas** | Rappel au livreur | Retrait de la course, proposée à un autre |
| **Commande prête, sans livreur** | Alerte à l’équipe | Annulation et remboursement |

Le second délai doit toujours être plus long que le premier.
