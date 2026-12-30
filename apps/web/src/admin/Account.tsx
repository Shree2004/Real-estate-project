import { useState } from 'react';
import { alertsOff, alertsOn, useAlerts } from './alerts';
import { ApiError, post, wordsOf } from './api';
import { ROLE_NAME } from './format';
import { CodeSteps, usePasswordRule } from './Gate';
import { logout, say, start, useDesk } from './store';
import { Button, Card, Dialog, Field, H2, Input, Page, Wrong } from './ui';

const ALERTS = {
  asking: '',
  on: 'On. This device shows an alert for each new enquiry, also when the panel is closed. It names the home and the day, never the person',
  off: 'Off. Turned on, this device shows an alert for each new enquiry, also when the panel is closed',
  blocked: 'Your browser blocks notifications from this site. Allow them in the browser’s settings for this site, then load this page again',
  install: 'On an iPhone or iPad, alerts work from the home screen only: tap Share, then Add to Home Screen. Open the panel from there, log in, and turn them on here',
  none: 'This browser can’t show alerts. Chrome, Edge, Firefox and Safari can',
};

function Alerts() {
  const state = useAlerts((s) => s.state);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setWrong('');
    try {
      await work();
    } catch (e) {
      setWrong(e instanceof ApiError ? wordsOf(e) : 'The browser could not set this up. Please check that notifications are allowed for it on this device');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="p-6">
      <H2>Alerts on this device</H2>
      <p className="mt-2 text-[15px] leading-6 text-(--s-ink2)">{ALERTS[state]}</p>
      <div className="mt-2 empty:hidden">
        <Wrong>{wrong}</Wrong>
      </div>
      {(state === 'on' || state === 'off') && (
        <div className="mt-4 flex flex-wrap gap-2">
          {state === 'off' ? (
            <Button kind="act" busy={busy} onClick={() => void act(alertsOn)}>
              Turn on alerts
            </Button>
          ) : (
            <>
              <Button busy={busy} onClick={() => void act(() => post('/alerts/test'))}>
                Send a test
              </Button>
              <Button kind="bare" busy={busy} onClick={() => void act(alertsOff)}>
                Turn off
              </Button>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

/** One's own login. */
export function Account() {
  const me = useDesk((s) => s.me)!;
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ field?: string; text: string } | null>(null);
  const [pairing, setPairing] = useState(false);
  const rule = usePasswordRule();
  return (
    <Page title={me.name} note={`${ROLE_NAME[me.role]}, ${me.email}`}>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card className="p-6">
          <H2>Password</H2>
          <form
            className="mt-4 space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const f = new FormData(form);
              setBusy(true);
              setWrong(null);
              try {
                await post('/password', { current: f.get('current'), next: f.get('next') });
                form.reset();
                say('New password saved. Your other devices are logged out');
              } catch (x) {
                setWrong({ text: wordsOf(x), field: x instanceof ApiError ? x.field : undefined });
              } finally {
                setBusy(false);
              }
            }}
          >
            <input type="hidden" autoComplete="username" value={me.email} readOnly />
            <Field label="Current password" wrong={wrong?.field === 'current' ? wrong.text : undefined}>
              {(id) => <Input id={id} name="current" type="password" required autoComplete="current-password" />}
            </Field>
            <Field label="New password" hint={rule.hint} wrong={wrong?.field === 'next' ? wrong.text : undefined}>
              {(id) => <Input id={id} name="next" type="password" required minLength={rule.least} autoComplete="new-password" />}
            </Field>
            <Wrong>{wrong && !wrong.field ? wrong.text : ''}</Wrong>
            <Button type="submit" busy={busy}>
              Change password
            </Button>
          </form>
        </Card>
        <div className="grid gap-4">
        <Alerts />
        <Card className="p-6">
          <H2>Phone code</H2>
          <p className="mt-2 text-[15px] leading-6 text-(--s-ink2)">
            {me.code ? 'On. Your login asks for a code from your phone app. If you lose the phone, use a spare code, or ask another Owner' : 'Off. With a code app on your phone, a stolen password is not enough to get in'}
          </p>
          {!me.code && (
            <Button className="mt-4" onClick={() => setPairing(true)}>
              Set it up
            </Button>
          )}
          <div className="mt-6 border-t border-(--s-line) pt-5">
            <Button icon="out" onClick={() => void logout()}>
              Log out
            </Button>
          </div>
        </Card>
        </div>
      </div>
      {pairing && (
        <Dialog title="Add your phone" onClose={() => setPairing(false)}>
          <CodeSteps onDone={() => (setPairing(false), void start())} />
        </Dialog>
      )}
    </Page>
  );
}
