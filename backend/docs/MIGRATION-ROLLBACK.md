# Migration / rollback
Migration: staging deploy -> copy of data -> counters check list-by-list -> parallel test (Android+PC+agent, offline, notifications) -> explicit Alexandros approval -> cutover (client endpoint switch) -> old Sheet/Apps Script retired, not deleted until verified.
Rollback before cutover: stop staging service, production untouched.
Rollback after cutover: export change_log since cutover, restore last backup (epoch+1, clients resend outbox same opIds), switch client endpoint back. No change lost.
Backup restore test required before cutover.
