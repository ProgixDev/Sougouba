---
title: Suivre les commandes
summary: Lire la liste, repérer les commandes bloquées, annuler et rembourser, renvoyer un reçu.
---

La page **Commandes** montre toutes les commandes de la plateforme. La plupart suivent leur cours sans vous. Celles qui se bloquent remontent en haut de la page.

## La carte « À traiter maintenant »

Elle n’apparaît que s’il y a quelque chose à faire. Trois onglets, du plus urgent au moins urgent.

| Onglet | Ce que c’est |
|---|---|
| **Sans livreur** | La commande est prête et aucun livreur ne l’a prise. |
| **Livreur absent** | Un livreur a accepté la course et ne vient pas la chercher. |
| **Sans réponse** | Le commerce n’a ni accepté ni refusé la commande. |

Chaque ligne donne la commande, le commerce, le client (ou le livreur), le montant et l’attente. La pastille d’attente est **rouge au-delà d’un jour** : passé ce délai, les minuteries automatiques ne s’en occupent plus, il faut décider à la main.

![La page Commandes](/captures/back-office/commandes.webp "La carte « À traiter maintenant », au-dessus des chiffres et de la liste.")

> [!NOTE]
> La plateforme relance et annule d’elle-même dans la plupart des cas : rappel au commerce, puis annulation et remboursement ; rappel au livreur, puis retrait de la course. Les délais se règlent dans [Paramètres → Délais automatiques](/back-office/parametres/#delais-automatiques).

## Chercher une commande

- Le menu **Tous les statuts** filtre : En attente, Confirmée, En préparation, Prête, En livraison, Livrée, Annulée.
- Le champ **Rechercher un numéro ou un client…** cherche dans la liste.
- **Exporter (CSV)** télécharge la liste telle qu’elle est filtrée.

## La fiche d’une commande

Un clic sur une ligne ouvre la fiche : les articles et les montants, le client, le commerce, le livreur et le déroulé étape par étape. S’il y a un litige, un incident ou un signalement sur la commande, il y figure aussi, avec un lien vers son dossier.

![La fiche d’une commande](/captures/back-office/commande-fiche.webp "La fiche d’une commande : articles, déroulé, livreur et reçu.")

## Annuler une commande

Possible tant que la commande n’est pas livrée.

1. Ouvrez la fiche de la commande.
2. Cliquez sur **Annuler la commande**.
3. Lisez ce que la fenêtre annonce : le montant remboursé au client, et ce qui arrive au livreur s’il y en a un.
4. Écrivez le **motif**. Il est conservé dans le journal d’audit.
5. Confirmez.

Le client est remboursé en totalité, le stock revient au commerce et les points utilisés reviennent au client. Le client, le commerçant et le livreur sont prévenus.

> [!WARNING]
> L’annulation est définitive. Si un livreur a déjà récupéré la commande, il est libéré et n’est pas payé pour cette course.

Une commande **déjà livrée** ne s’annule pas. Un remboursement après livraison passe par un [litige](/back-office/litiges/).

## Le reçu

Sur la fiche, **Reçu (PDF)** ouvre le reçu du client et **Renvoyer le reçu** le lui envoie de nouveau par courriel.
