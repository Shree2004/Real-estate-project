import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { can } from '@re/shared';
import { useAlerts } from './alerts';
import { get } from './api';
import type { Kept } from './Backups';
import { ago, mid } from './format';
import { useDesk } from './store';
import { Button, Card, linkButton } from './ui';

const MONTH = 30 * 864e5;
const put = (k: string) => localStorage.setItem(k, String(Date.now()));
const since = (k: string) => Date.now() - Number(localStorage.getItem(k) ?? 0);
const ALERTS = 're:later-alerts';
const COPY = 're:later-copy';

/** One thing worth setting up, at most: alerts on this device; then, for an Owner, a copy of their own each month. */
export function Nudge() {
  const me = useDesk((s) => s.me)!;
  const alerts = useAlerts((s) => s.state);
  const [file, setFile] = useState<string | null | undefined>();
  const [, again] = useState(0);
  const owner = can(me.role, 'backups');
  useEffect(() => {
    if (owner) get<Kept>('/copies').then((k) => setFile(k.file), () => {});
  }, [owner]);
  const later = (k: string) => (put(k), again((n) => n + 1));

  const row = 'flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 md:px-6';
  if ((alerts === 'off' || alerts === 'install') && since(ALERTS) > 3 * MONTH)
    return (
      <Card className={row}>
        <p className="min-w-[240px] flex-1 text-[14px] leading-5">Get an alert on this device for each new enquiry, also when the panel is closed</p>
        <div className="flex gap-2">
          <Button kind="bare" onClick={() => later(ALERTS)}>
            Not now
          </Button>
          <Link to="/admin/account" className={linkButton()}>
            Set up alerts
          </Link>
        </div>
      </Card>
    );
  if (alerts !== 'asking' && file !== undefined && (!file || Date.now() - new Date(file).getTime() > MONTH) && since(COPY) > MONTH)
    return (
      <Card className={row}>
        <p className="min-w-[240px] flex-1 text-[14px] leading-5">
          {file ? `You last saved a copy of everything on your own computer ${mid(ago(file))}` : 'Save a copy of everything on your own computer, in case the database is ever lost'}
        </p>
        <div className="flex gap-2">
          <Button kind="bare" onClick={() => later(COPY)}>
            Not now
          </Button>
          <Link to="/admin/backups" className={linkButton()}>
            Open backups
          </Link>
        </div>
      </Card>
    );
  return null;
}
