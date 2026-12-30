import { useCallback, useEffect, useRef, useState } from 'react';
import type { CopyEffect, CopyInfo } from '@re/shared';
import { get, post, wordsOf } from './api';
import { fieldName, mid, plural, stamp } from './format';
import { load as loadDesk, say } from './store';
import { Button, Card, Dialog, Empty, H2, Icon, linkButton, Page, rowButton, Wrong } from './ui';

export interface Kept {
  copies: CopyInfo[];
  /** When everything was last downloaded. */
  file: string | null;
}
/** One of the copies kept here, or a file of one's own, in letters. */
type Which = { id: number } | { file: string };

/** The copies of everything: to undo a mistake, or to begin again elsewhere. */
export function Backups() {
  const [kept, setKept] = useState<Kept | null>(null);
  const [wrong, setWrong] = useState('');
  const [which, setWhich] = useState<Which | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(() => get<Kept>('/copies').then((k) => (setKept(k), setWrong('')), (e) => setWrong(wordsOf(e))), []);
  useEffect(() => void load(), [load]);

  const read = (f?: File) => {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => setWhich({ file: String(r.result).split(',')[1] ?? '' });
    r.onerror = () => setWrong('That file could not be read');
    r.readAsDataURL(f);
  };

  return (
    <Page title="Backups" note="A copy of everything is made each night and kept for 30 days">
      <Wrong>{wrong}</Wrong>
      <div className="grid items-start gap-4 xl:grid-cols-[1fr_400px]">
        <Card className="overflow-hidden xl:order-none">
          {kept?.copies.length ? (
            <ul>
              {kept.copies.map((c) => (
                <li key={c.id} className="flex items-center gap-4 border-b border-[#edeff2] px-5 py-3.5 last:border-0 md:px-6">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] leading-6 font-medium tabular-nums">{stamp(c.at)}</p>
                    <p className="text-[13px] leading-5 text-(--s-ink2) tabular-nums">
                      {plural(c.homes, 'home')}, {plural(c.enquiries, 'enquiry', 'enquiries')}
                      {c.why === 'before' && ', made before an older copy was put back'}
                    </p>
                  </div>
                  <button type="button" onClick={() => setWhich({ id: c.id })} className={rowButton}>
                    Put back
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            kept && <Empty title="No copies yet">The first one is made tonight</Empty>
          )}
        </Card>
        <Card className="p-6 max-xl:order-first">
          <H2>On your own computer</H2>
          <p className="mt-2 text-[15px] leading-6 text-(--s-ink2)">The nightly copies undo a mistake, but they are in the same database as everything else. A file on your own computer is safe even if that database is lost. Download one each month.</p>
          <p className="mt-2 text-[15px] leading-6 text-(--s-ink2)">It holds buyers’ names and phone numbers, so keep it private. Logins and the activity log are not in it.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {/* (The list says when it was, once the download has begun.) */}
            <a href="/api/admin/copies/file" className={linkButton('act')} onClick={() => setTimeout(() => void load(), 3000)}>
              <Icon name="save" /> Download everything
            </a>
            <Button icon="load" onClick={() => file.current!.click()}>
              Put back a file
            </Button>
            <input
              ref={file}
              type="file"
              accept=".gz,.json,application/gzip,application/json"
              className="hidden"
              aria-label="A copy from this computer"
              onChange={(e) => {
                read(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
          <p className="mt-3 text-[13px] leading-5 text-(--s-mute)">{kept && (kept.file ? `Last downloaded ${mid(stamp(kept.file))}` : 'Not downloaded yet')}</p>
        </Card>
      </div>
      {which && (
        <PutBack
          which={which}
          onClose={(done) => {
            setWhich(null);
            if (done) void load();
          }}
        />
      )}
    </Page>
  );
}

const SOME = 8;
/** First what would change, then the question. */
function PutBack({ which, onClose }: { which: Which; onClose: (done: boolean) => void }) {
  const [effect, setEffect] = useState<CopyEffect | null>(null);
  const [wrong, setWrong] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    post<CopyEffect>('/copies/look', which).then(setEffect, (e) => setWrong(wordsOf(e)));
  }, [which]);
  const go = async () => {
    setBusy(true);
    setWrong('');
    try {
      const done = await post<CopyEffect>('/copies/put-back', which);
      await loadDesk().catch(() => {});
      say(`Put back as it was ${mid(stamp(done.made))}`);
      onClose(true);
    } catch (e) {
      setWrong(wordsOf(e));
      setBusy(false);
    }
  };
  const nothing = effect && !effect.homes.length && !effect.types.length && !effect.settings.length && !effect.enquiries;
  const names = (fields: string[]) => fields.map(fieldName).join(', ');
  return (
    <Dialog title={effect ? `Copy from ${mid(stamp(effect.made))}` : wrong ? 'That didn’t work' : 'One moment'} onClose={() => onClose(false)}>
      {effect && nothing && <p className="text-[15px] leading-6 text-(--s-ink2)">Everything is still as it was then. There is nothing to put back.</p>}
      {effect && !nothing && (
        <div className="space-y-4 text-[15px] leading-6 text-(--s-ink2)">
          <p>These go back to what they were then:</p>
          <dl className="space-y-3 rounded-[12px] bg-(--s-raise) p-4 text-[14px] leading-5">
            {effect.homes.length > 0 && (
              <div>
                <dt className="font-medium text-(--s-ink)">{plural(effect.homes.length, 'home')}</dt>
                {effect.homes.slice(0, SOME).map((h) => (
                  <dd key={h.id} className="mt-1 tabular-nums">
                    {h.id}: {names(h.fields)}
                  </dd>
                ))}
                {effect.homes.length > SOME && <dd className="mt-1">and {effect.homes.length - SOME} more</dd>}
              </div>
            )}
            {effect.types.length > 0 && (
              <div>
                <dt className="font-medium text-(--s-ink)">Home types</dt>
                <dd className="mt-1">{effect.types.join(', ')}</dd>
              </div>
            )}
            {effect.settings.length > 0 && (
              <div>
                <dt className="font-medium text-(--s-ink)">Settings</dt>
                <dd className="mt-1">{names(effect.settings)}</dd>
              </div>
            )}
            {effect.enquiries > 0 && (
              <div>
                <dt className="font-medium text-(--s-ink)">{plural(effect.enquiries, 'enquiry', 'enquiries')}</dt>
                <dd className="mt-1">{effect.enquiries === 1 ? 'It is no longer here, and comes back' : 'They are no longer here, and come back'}</dd>
              </div>
            )}
          </dl>
          <p>Enquiries that are here stay as they are. A copy of how things stand now is made first, so this can be undone too.</p>
        </div>
      )}
      <div className="mt-3 empty:hidden">
        <Wrong>{wrong}</Wrong>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button kind={nothing || wrong ? 'plain' : 'bare'} onClick={() => onClose(false)}>
          {nothing || wrong ? 'Close' : 'Cancel'}
        </Button>
        {effect && !nothing && (
          <Button kind="act" busy={busy} onClick={() => void go()}>
            {busy ? 'Putting back' : 'Put back'}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
