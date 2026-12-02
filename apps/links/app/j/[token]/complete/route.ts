import {
  declaredOver,
  JOB_SHEET_FORM_LIMITS,
  JOB_SHEET_MAX_BODY_BYTES,
} from '../../../../lib/body-limit';
import {
  codeDetails,
  errorOf,
  liveSheet,
  photosFrom,
  textOf,
  uploadPhotos,
} from '../../../../lib/job-sheet';
import { forgetUploads, keepUploads, keptUploads } from '../../../../lib/job-sheet-kept';
import { onlyOnce } from '../../../../lib/job-sheet-store';
import { clientFrom, completeJobSheet, isToken } from '../../../../lib/links-api';
import { readMultipart } from '../../../../lib/multipart';
import { backToJobSheet, notFoundResponse } from '../../../../lib/redirect';
import { secured } from '../../../../lib/security-headers';
import { admitUpload } from '../../../../lib/upload-gate';

/**
 * "Send the finished work" (MI-06; decisions 6 and 7): at least one after photo, a completion
 * note and the one-time code. The photos are checked here and posted to storage first; the API
 * then records Work done.
 *
 * - **A refused completion keeps its photos** (M8 review LT 6): after a wrong or expired code the
 *   artisan sends the code again without choosing the photos again, and nothing is uploaded twice.
 *   New photos replace the kept ones. The API keeps the list against the link, so the retry may
 *   reach any links server (M12 plan 4.3, lib/job-sheet-kept.ts).
 * - **A second tap** on the same form gets the first one's answer.
 * - **The proxy never sees this post** (proxy.ts), so this route guards it before reading it: a
 *   body declared over the job sheet's limit is refused, the sheet must be live (liveSheet), and
 *   only then does the form count toward its address's few at once and 30 in 10 minutes
 *   (lib/upload-gate.ts), so unknown or dead links use up nothing (M11 review). The form is then
 *   read part by part, each photo to disk, within a deadline (lib/multipart.ts), and the answer
 *   carries the security headers itself.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;
  if (!isToken(token)) return secured(notFoundResponse());
  return secured(await handle(request, token));
}

/** The API refused the files themselves: keeping them would only fail again. */
const refusesFiles = (code: string) => /MEDIA|UPLOAD/i.test(code);

async function handle(request: Request, token: string): Promise<Response> {
  if (declaredOver(request, JOB_SHEET_MAX_BODY_BYTES))
    return backToJobSheet(token, { error: 'BODY_TOO_LARGE' }, '#act');
  const client = clientFrom(request.headers);
  // An unknown or dead link is refused before its form is counted or read (F2; M11 review).
  const refused = await liveSheet(token, client);
  if (refused) return refused;
  const admitted = admitUpload(client.ip);
  if (!admitted.ok) return backToJobSheet(token, { error: 'RATE_LIMITED' }, '#act');
  try {
    const read = await readMultipart(request, JOB_SHEET_FORM_LIMITS);
    if (!read.ok)
      return backToJobSheet(
        token,
        { error: read.error === 'FORM_UNREADABLE' ? 'PHOTO_REQUIRED' : read.error },
        '#act',
      );
    try {
      return await completed(request, token, read.form);
    } finally {
      await read.cleanup();
    }
  } finally {
    admitted.release();
  }
}

async function completed(request: Request, token: string, form: FormData): Promise<Response> {
  return onlyOnce(token, textOf(form, 'form'), async () => {
    const checked = photosFrom(form, 'photos');
    if (!checked.ok) return backToJobSheet(token, { error: checked.error }, '#act');
    const client = clientFrom(request.headers);
    // The API is asked for kept photos only when the page said there were some (its `kept`
    // field) and none are sent now: a form without photos otherwise sends nothing anywhere.
    const kept =
      checked.photos.length === 0 && textOf(form, 'kept') === '1'
        ? await keptUploads(token, client)
        : [];
    if (checked.photos.length === 0 && kept.length === 0)
      return backToJobSheet(token, { error: 'PHOTO_REQUIRED' }, '#act');
    const completionNote = textOf(form, 'completionNote');
    if (completionNote.length < 3) return backToJobSheet(token, { error: 'NOTE_REQUIRED' }, '#act');
    const code = textOf(form, 'code').replace(/\s+/g, '');

    let uploadIds = kept;
    if (checked.photos.length > 0) {
      const uploaded = await uploadPhotos(token, client, checked.photos);
      if (!uploaded.ok) {
        if (uploaded.status === 404) return notFoundResponse();
        return backToJobSheet(token, { error: uploaded.error }, '#act');
      }
      uploadIds = uploaded.uploadIds;
      await forgetUploads(token, client);
    }
    const result = await completeJobSheet(token, client, { code, uploadIds, completionNote });
    if (result.ok) {
      await forgetUploads(token, client);
      return backToJobSheet(token, { done: 'completed' });
    }
    // A dead link's kept photos go with it in the API.
    if (result.status === 404) return notFoundResponse();
    const error = errorOf(result);
    if (refusesFiles(error)) await forgetUploads(token, client);
    else await keepUploads(token, client, uploadIds);
    return backToJobSheet(token, { error, ...codeDetails(result) }, '#act');
  });
}
