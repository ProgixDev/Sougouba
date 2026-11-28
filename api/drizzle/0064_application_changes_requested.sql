-- A file sent back to its applicant for corrections (client, 2026-11-28) —
-- see 0065 for what moves a file in and out of it.
--
-- An administrator reviewing a shop's or a courier's file had two answers,
-- approve or refuse, and a refusal is final by design. A blurred licence photo
-- or a mistyped number therefore cost the applicant their account: nothing
-- could be fixed, and one file is all an account may hold.
--
-- `changes_requested` is the third answer: the file is neither accepted nor
-- closed, it is waiting on its applicant. Every customer-facing read already
-- asks for `status = 'approved'`, so a file in this state is as invisible as a
-- pending one without touching any of them.
--
-- Alone in its migration because Postgres will not let a new enum value be
-- used in the transaction that adds it.

alter type public.vendor_status add value if not exists 'changes_requested';
--> statement-breakpoint
alter type public.courier_status add value if not exists 'changes_requested';
