# Scheduled jobs

Placeholder for Milestone 7 (reminders and notifications).

Planned approach on the free tier: Supabase `pg_cron` calling a database function or an
Edge Function once a day to materialise upcoming reminders. Jobs never mark a payment as
completed — only a member's confirmation (or verified payment data) can do that.
