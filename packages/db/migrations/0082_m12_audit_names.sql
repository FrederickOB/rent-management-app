-- M12 (M11 founder decision 13; plan section 4.9): names are recorded in the audit log only as
-- changed. The row-change triggers on tenant and tenant_contact add their name columns to the
-- columns they redact: a tenant's display and legal names, and a contact's name. An update records
-- "[redacted]" on both sides and lists the column under `redacted_changed`, as the triggers already
-- do for phones, emails, ID numbers and the person link; an insert or delete records "[redacted]".
-- So an erasure's anonymising update no longer keeps the name in its before-image.
--
-- Events written before this migration keep the names they hold: rewriting them would break the
-- hash chain. Staff are shown them redacted all the same (REDACTED_SINCE in audit.service.ts), and
-- counsel confirms under OQ-65 whether the stored ones may stay. Other personal fields erasure
-- clears (occupation, notes, a company tenant's registration number and business type; a contact's
-- relationship, organisation, position and notes) are still recorded by value: founder's question.

DROP TRIGGER audit_row ON tenant;--> statement-breakpoint
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON tenant
  FOR EACH ROW EXECUTE FUNCTION audit.capture_row_change('company_id', 'phone', 'whatsapp_phone', 'email',
    'id_number_encrypted', 'id_number_index', 'id_number_masked', 'tin_encrypted', 'tin_index', 'tin_masked',
    'person_id', 'display_name', 'legal_name');--> statement-breakpoint

DROP TRIGGER audit_row ON tenant_contact;--> statement-breakpoint
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON tenant_contact
  FOR EACH ROW EXECUTE FUNCTION audit.capture_row_change('company_id', 'phone', 'email', 'name');
