-- Two internal helpers the API could not run (found 2026-11-29).
--
-- A shopper rating a delivered order got « Database request failed ». The
-- review is saved by `order_review_submit`, which ends by calling
-- `private.refresh_review_aggregates` — and the API's role is refused there:
-- `permission denied for function refresh_review_aggregates`. Not one review
-- had ever been saved.
--
-- `0041_admin_moderation.sql` and `0043_admin_roles.sql` each close a helper
-- to everyone (`revoke execute … from public, anon, authenticated`) and stop
-- there. The API's role, `service_role`, only ever had the right through
-- `public`, so the revoke took it away with the rest; the functions that call
-- the helpers run as their caller, not their owner, and fail at the call. Every
-- other helper in `private` has the explicit grant these two lack.
--
-- What was broken:
--   * `order_review_submit`      — a shopper rates an order;
--   * `admin_review_moderate`    — the back office hides or removes a review;
--   * `admin_set_admin_role`, `admin_revoke_admin`, `admin_role_save` — the
--     back office changes an administrator's role, removes one, saves a role
--     (all three check that someone can still manage administrators).
--
-- Permissions only: no table, no data, no function body changes. Signed-in
-- accounts and visitors still cannot call either helper.

grant execute on function private.refresh_review_aggregates(uuid, uuid) to service_role;
--> statement-breakpoint
grant execute on function private.assert_admin_manager_remains() to service_role;
