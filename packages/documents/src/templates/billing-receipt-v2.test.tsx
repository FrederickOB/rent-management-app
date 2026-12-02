import { describe, expect, it } from 'vitest';
import { periodName, receiptV1, receiptV2 } from './billing';
import { templates } from './catalog';
import { renderHtml } from './render';
import { sampleBranding } from './test-fixtures';

const receipt = {
  number: 'RC-000053',
  kind: 'receipt' as const,
  issuedAt: '2027-03-01T10:15:00Z',
  timeZone: 'Africa/Accra',
  receivedOn: '2027-03-01',
  method: 'Mobile money',
  receivedFrom: 'Kofi Boateng',
  tenant: { name: 'Kofi Boateng', tin: null },
  billedFrom: { name: 'Akosua Mensah', tin: null },
  unit: { code: 'ACC-LEG-B1-04', propertyName: 'Legon Compound House' },
  paymentReference: 'K7QM2XA',
  amountMinor: 150_000,
  allocations: [
    {
      label: 'Rent',
      invoiceNumber: 'INV-000053',
      amountMinor: 100_000,
      periodStart: '2027-03-01',
      periodEnd: '2027-03-31',
    },
    {
      label: 'Security deposit',
      invoiceNumber: 'INV-000052',
      amountMinor: 50_000,
      periodStart: null,
      periodEnd: null,
    },
  ],
  creditMinor: 0,
  vatMinor: null,
  paidUntil: '2027-03-31',
  partial: null,
  receivedBy: null,
  reverses: null,
};

describe('M12 decision 15 receipts name the month each line covers', () => {
  it('prints "Rent, March 2027 (invoice INV-000053)", and lines without a period as before', () => {
    const html = renderHtml(receiptV2, receipt, sampleBranding);
    expect(html).toContain('Rent, March 2027 (invoice INV-000053)');
    expect(html).toContain('Security deposit (invoice INV-000052)');
  });

  it('names periods anchored on the lease start, short final periods and periods across a year end', () => {
    expect(periodName('2027-03-01', '2027-03-31')).toBe('March 2027');
    expect(periodName('2028-02-01', '2028-02-29')).toBe('February 2028');
    expect(periodName('2027-02-01', '2027-02-27')).toBe('1 to 27 February 2027');
    expect(periodName('2027-03-15', '2027-04-14')).toBe('15 March to 14 April 2027');
    expect(periodName('2026-12-15', '2027-01-14')).toBe('15 December 2026 to 14 January 2027');
  });

  it('is version 2 of billing.receipt; version 1 stays registered and renders as it did', () => {
    expect(templates.get('billing.receipt', 2)).toBe(receiptV2);
    expect(templates.get('billing.receipt', 1)).toBe(receiptV1);
    const v1 = {
      ...receipt,
      allocations: receipt.allocations.map(({ periodStart: _s, periodEnd: _e, ...rest }) => rest),
    };
    const html = renderHtml(receiptV1, v1, sampleBranding);
    expect(html).toContain('Rent (invoice INV-000053)');
    expect(html).not.toContain('March 2027 (invoice');
    // Each version takes only its own data.
    expect(() => renderHtml(receiptV1, receipt, sampleBranding)).toThrow();
    expect(() => renderHtml(receiptV2, v1, sampleBranding)).toThrow();
  });
});
