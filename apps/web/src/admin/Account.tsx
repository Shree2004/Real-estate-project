import { useState } from 'react';
import { ApiError, post, wordsOf } from './api';
import { ROLE_NAME } from './format';
import { CodeSteps, usePasswordRule } from './Gate';
import { logout, say, start, useDesk } from './store';
import { Button, Card, Dialog, Field, H2, Input, Page, Wrong } from './ui';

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
      {pairing && (
        <Dialog title="Add your phone" onClose={() => setPairing(false)}>
          <CodeSteps onDone={() => (setPairing(false), void start())} />
        </Dialog>
      )}
    </Page>
  );
}
