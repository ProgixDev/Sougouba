-- Three months free, not one, before the monthly subscription is asked for (client, 2026-11-29).
--
-- 0066 gave a newly approved shop 30 days of selling before it must be
-- subscribed. The client now gives three months.
--
-- The length is a setting — `platform_settings.subscription_trial_days`, in
-- days, editable in the back office (Paramètres → Conditions de vente). This
-- moves its default, and the live value while it is still the old default: a
-- length somebody chose on purpose is left alone.
--
-- 90 days: the setting counts days, and three calendar months are 89 to 92 of
-- them depending on where they start.
--
-- Nothing else changes. A free period is a date kept on the shop when it is
-- granted (0066), so a shop already given one keeps its date; the new length
-- applies to shops approved from now on, and to every live shop on the day the
-- subscription becomes required.

alter table public.platform_settings
  alter column subscription_trial_days set default 90;
--> statement-breakpoint

do $$
begin
  update public.platform_settings
     set subscription_trial_days = 90,
         updated_at = now()
   where id = 1
     and subscription_trial_days = 30;

  -- A setting that changed without a line in the journal would be the one
  -- change to it an administrator could not find there. Written as the
  -- settings form writes its own (`settings_update`), with no administrator:
  -- nobody clicked.
  if found then
    insert into public.admin_audit_log (actor_id, actor_name, action, subject_type, subject_label, reason, changes)
    values (
      null,
      'Sougouba (mise à jour de la plateforme)',
      'settings.update',
      'settings'::public.audit_subject,
      'Réglages de la plateforme',
      'Période gratuite des nouveaux commerces portée de un à trois mois, à la demande du client.',
      jsonb_build_object('subscriptionTrialDays', jsonb_build_object('from', 30, 'to', 90))
    );
  end if;
end
$$;
