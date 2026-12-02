export { brandingSchema, type Branding } from './branding';
export { templates } from './catalog';
export { DocumentError, type DocumentErrorCode } from './errors';
export { DOCUMENT_FONT_FAMILY } from './fonts';
export { Letterhead } from './letterhead';
export {
  defineTemplate,
  TemplateRegistry,
  type Template,
  type TemplateDefinition,
  type TemplateProps,
} from './registry';
export { renderHtml, renderTemplateContent, renderTemplateHtml } from './render';
export {
  invoiceV1,
  periodName,
  receiptV1,
  receiptV2,
  type InvoiceDocumentData,
  type ReceiptDocumentData,
  type ReceiptV1DocumentData,
} from './billing';
export { leaseV1, type LeaseDocumentData } from './lease';
export { noticeV1, servicePackV1, type NoticeDocumentData, type ServicePackData } from './notice';
export {
  signingCertificateV1,
  signingCertificateV2,
  type SigningCertificateData,
  type SigningCertificateV2Data,
} from './signing-certificate';
export { systemSampleV1, type SystemSampleData } from './system-sample';
export {
  rentTaxReportV1,
  rentTaxReportV2,
  type RentTaxReportData,
  type RentTaxReportV2Data,
} from './tax';
export {
  finalStatementV1,
  moveInReportV1,
  type FinalStatementDocumentData,
  type MoveInReportDocumentData,
} from './moveout';
export { dashboardV1, type DashboardDocumentData } from './reporting-dashboard';
export {
  dashboardV2,
  DASHBOARD_LIVE_FIGURES,
  DASHBOARD_SNAPSHOT_FIGURES,
  type DashboardDocumentDataV2,
} from './reporting-dashboard';
export { ownerStatementV1, type OwnerStatementDocumentData } from './reporting-statement';
export {
  subscriptionCreditNoteV1,
  subscriptionInvoiceV1,
  subscriptionReceiptV1,
  type SubscriptionCreditNoteDocumentData,
  type SubscriptionInvoiceDocumentData,
  type SubscriptionReceiptDocumentData,
} from './subscription';
