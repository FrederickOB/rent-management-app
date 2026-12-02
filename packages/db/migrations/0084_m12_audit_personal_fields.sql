-- M12 (founder, 2026-11-19; follows 0082): the other personal fields an erasure clears are
-- recorded in the audit log only as changed, like names: on tenant its occupation, notes, a company
-- tenant's registration number and business type; on tenant_contact the relationship,
-- organisation, position and notes. An update records "[redacted]" on both sides and lists the
-- column under `redacted_changed`; an insert or delete records "[redacted]". Events written before
-- keep what they hold (the hash chain); staff are shown them redacted (REDACTED_SINCE in
-- audit.service.ts).
--
-- A migration of its own rather than an edit to 0082, so a database that already applied 0082 (a
-- developer's, or the e2e stack's) gets these columns too.

DROP TRIGGER audit_row ON tenant;--> statement-breakpoint
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON tenant
  FOR EACH ROW EXECUTE FUNCTION audit.capture_row_change('company_id', 'phone', 'whatsapp_phone', 'email',
    'id_number_encrypted', 'id_number_index', 'id_number_masked', 'tin_encrypted', 'tin_index', 'tin_masked',
    'person_id', 'display_name', 'legal_name', 'occupation', 'notes', 'registration_number', 'business_type');--> statement-breakpoint

DROP TRIGGER audit_row ON tenant_contact;--> statement-breakpoint
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON tenant_contact
  FOR EACH ROW EXECUTE FUNCTION audit.capture_row_change('company_id', 'phone', 'email', 'name',
    'relationship', 'organisation', 'position', 'notes');
