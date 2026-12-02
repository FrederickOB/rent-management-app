import { createHash } from 'node:crypto';

/**
 * What the job sheet remembers between posts in this server's memory (M8 review LT 6): **forms
 * already being handled,** by the form's own id, so a second tap on the same form waits for the
 * first and gets the same answer, instead of uploading and sending again.
 *
 * The photos kept after a refused completion are no longer here: the API keeps them against the
 * link, so any links server finds them (M12 plan 4.3; lib/job-sheet-kept.ts).
 *
 * Keys hold a hash of the token, never the token. Kept on `globalThis`, so the routes share it
 * whichever bundle loads them. With several servers, a second tap that reaches another one is not
 * caught here; the API's own state still records the step once.
 */
const FORM_MS = 10 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Snapshot {
  readonly status: number;
  readonly headers: readonly [string, string][];
  readonly body: string | null;
}
interface Store {
  readonly forms: Map<string, { readonly at: number; readonly answer: Promise<Snapshot> }>;
}

const holder = globalThis as typeof globalThis & { __rentJobSheetForms?: Store };
const store: Store = (holder.__rentJobSheetForms ??= { forms: new Map() });

const keyOf = (token: string) => createHash('sha256').update(token).digest('base64url');

function prune(now = Date.now()): void {
  for (const [key, entry] of store.forms) if (now - entry.at > FORM_MS) store.forms.delete(key);
}

/** A fresh id for one rendering of a form, sent back with it. */
export const newFormId = (): string => crypto.randomUUID();

async function snapshot(response: Response): Promise<Snapshot> {
  return {
    status: response.status,
    headers: [...response.headers.entries()],
    body: response.body ? await response.text() : null,
  };
}

/**
 * Runs a form's action once per form id: a second post of the same form, while the first runs or
 * after it answered, gets the first one's answer. A post without a well-formed id simply runs.
 */
export async function onlyOnce(
  token: string,
  formId: string,
  run: () => Promise<Response>,
): Promise<Response> {
  if (!UUID.test(formId)) return run();
  prune();
  const key = `${keyOf(token)}:${formId.toLowerCase()}`;
  const earlier = store.forms.get(key);
  if (earlier) {
    const answer = await earlier.answer;
    return new Response(answer.body, { status: answer.status, headers: [...answer.headers] });
  }
  const first = (async () => {
    const response = await run();
    return { response, copy: await snapshot(response.clone()) };
  })();
  const answer = first.then((done) => done.copy);
  store.forms.set(key, { at: Date.now(), answer });
  answer.catch(() => store.forms.delete(key));
  return (await first).response;
}
