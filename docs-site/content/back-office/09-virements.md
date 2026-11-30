---
title: Verser l’argent
summary: Ce que la plateforme doit aux livreurs et aux commerces, quand les virements partent, et que faire quand l’un échoue.
---

Les clients paient Sougouba. La plateforme reverse ensuite sa part à chaque livreur et à chaque commerce, sur un compte Stripe que chacun relie depuis son application.

## Les livreurs

Ouvrez **Virements**.

- Les virements partent **automatiquement chaque vendredi à 3 h**, heure de Montréal.
- **Lancer les virements** les fait partir tout de suite, sans attendre vendredi.

Quatre onglets.

| Onglet | Contenu |
|---|---|
| **À payer** | Chaque livreur, le montant dû, le nombre de courses, l’état de son compte Stripe |
| **Échecs** | Les virements refusés ou non enregistrés |
| **Virements** | Les virements effectués |
| **Lancements** | Chaque passage, automatique ou manuel, avec son résultat |

![La page Virements](/captures/back-office/virements.webp "Ce qui est dû aux livreurs, et le calendrier des virements.")

## Les commerces

En haut de la page **Virements**, le lien **Versements aux commerces** ouvre la même vue pour les boutiques : ce qui est à verser, les commerces sans compte Stripe, et l’historique. Les versements partent aussi chaque vendredi ; **Payer les commerces** les lance à la main.

Un commerce reçoit le prix de ses produits et leurs taxes, moins la commission de la plateforme et ses propres codes promo.

## Quand un virement n’aboutit pas

| Ce qui est affiché | Ce que ça veut dire | Quoi faire |
|---|---|---|
| **Pas de compte Stripe** | La personne n’a pas relié de compte | Lui demander de terminer la configuration dans son application. Le montant reste dû et partira au prochain passage. |
| **Refusé par Stripe** | Stripe a refusé le virement | Vérifier le compte dans le tableau de bord Stripe, puis relancer. |
| **Envoyé, non enregistré** | L’argent est parti, mais l’écriture a échoué | Ne pas relancer. Vérifier dans Stripe et prévenir le développeur. |

> [!NOTE]
> Tant que le compte de versement n’est pas exigé (voir [Paramètres](/back-office/parametres/#conditions-de-vente)), un commerce ou un livreur peut travailler sans compte Stripe. Ce qu’il gagne s’accumule dans **À payer** jusqu’à ce qu’il en relie un.
