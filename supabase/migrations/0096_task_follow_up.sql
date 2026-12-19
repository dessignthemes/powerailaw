-- 0096: A follow-up date on tasks ("Follow up on…" / snooze). Until that day the
-- task stays off the daily email and isn't shown as due or overdue; on that day
-- it comes back as a follow-up. In-progress tasks are emailed only on their
-- follow-up date. Safe to run more than once.

alter table public.tasks add column if not exists follow_up_date date;

notify pgrst, 'reload schema';
