import { keepJobSheetUploads, readJobSheetUploads, type ApiResult, type Client } from './links-api';

/**
 * The photos kept between an artisan's completion tries (M8 review LT 6): after a refused
 * completion (a wrong or expired code, a lock, a busy API) the photos are already in storage, so
 * the retry sends the code alone and nothing is uploaded twice.
 *
 * M12 plan 4.3 (M8 open item 2): the list lives in the API, against the link, never in this
 * server's memory, so any links server finds what another kept. The API keeps it for 30 minutes
 * at most, never past the link's own end or the uploads' own expiry, and gives back only uploads
 * that can still be used.
 *
 * Keeping is a convenience: when the API cannot keep or read the list, the artisan is simply asked
 * for the photos again, as before. Nothing here logs (the calls carry the link's token).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** At most what one completion can carry (MEDIA_MAX_FILES_PER_REQUEST). */
const MOST = 10;

/** Upload ids from the API's answer; anything malformed counts as none. */
function idsOf(result: ApiResult<{ uploadIds: string[] }>): readonly string[] {
  if (!result.ok) return [];
  const ids: unknown = result.value?.uploadIds;
  if (!Array.isArray(ids) || ids.length > MOST) return [];
  return ids.every((id) => typeof id === 'string' && UUID.test(id)) ? (ids as string[]) : [];
}

/** The photos kept from the last refused completion on this link, or none. */
export async function keptUploads(token: string, client: Client): Promise<readonly string[]> {
  return idsOf(await readJobSheetUploads(token, client));
}

/** Keeps these photos for the next try, replacing any kept before. */
export async function keepUploads(
  token: string,
  client: Client,
  uploadIds: readonly string[],
): Promise<void> {
  if (uploadIds.length === 0) return;
  await keepJobSheetUploads(token, client, uploadIds.slice(0, MOST));
}

/** Forgets the kept photos: sent, replaced, or refused by the API. */
export async function forgetUploads(token: string, client: Client): Promise<void> {
  await keepJobSheetUploads(token, client, []);
}
