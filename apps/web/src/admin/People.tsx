import { useCallback, useEffect, useState } from 'react';
import { ROLES, type Person, type Role } from '@re/shared';
import { ApiError, get, patch, post, wordsOf } from './api';
import { ago, ROLE_NAME, mid } from './format';
import { say, useDesk } from './store';
import { Button, Card, Dialog, Face, Field, Input, Page, Select, Wrong } from './ui';

const WHAT: Record<Role, string> = {
  owner: 'Everything, with the settings, the people and the activity log. Also logs in with a code from a phone app',
  manager: 'Homes, prices, home types and every enquiry, and downloads for Excel',
  sales: 'Enquiries of their own and those nobody has taken, and whether a home is open, on hold or sold. No prices',
};
const linkOf = (token: string) => `${window.location.origin}/admin/join#${token}`;

export function People() {
  const me = useDesk((s) => s.me)!;
  const [people, setPeople] = useState<Person[] | null>(null);
  const [wrong, setWrong] = useState('');
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<{ person: Person; link: string } | null>(null);
  const [asking, setAsking] = useState<{ title: string; text: string; act: string; bad?: boolean; said?: string; go: () => Promise<unknown> } | null>(null);
  const load = useCallback(() => get<Person[]>('/people').then(setPeople, (e) => setWrong(wordsOf(e))), []);
  useEffect(() => void load(), [load]);
  const after = async (work: Promise<unknown>, said?: string) => {
    try {
      await work;
      if (said) say(said);
    } catch (e) {
      say(wordsOf(e), { bad: true });
    }
    await load();
    // The names that enquiries can go to.
    void get<{ team: { id: string; name: string; active: boolean }[] }>('/base').then((b) => useDesk.setState({ team: b.team }), () => {});
  };

  return (
    <Page
      title="People"
      note="Who has a login, and what they may do"
      actions={
        <Button kind="act" icon="plus" onClick={() => setInviting(true)}>
          Invite someone
        </Button>
      }
    >
      <Wrong>{wrong}</Wrong>
      <div className="grid items-start gap-4 xl:grid-cols-[1fr_360px]">
        <Card>
          <ul>
            {people?.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-[#edeff2] px-6 py-4 last:border-0">
                <Face name={p.name} className="size-10 max-sm:hidden" />
                <div className={`min-w-[200px] flex-1 ${p.active ? '' : 'opacity-60'}`}>
                  <p className="text-[15px] leading-6 font-medium">
                    {p.name}
                    {p.id === me.id && <span className="font-normal text-(--s-mute)"> (you)</span>}
                  </p>
                  <p className="text-[14px] leading-5 text-(--s-ink2)">{p.email}</p>
                  <p className="mt-0.5 text-[13px] leading-5 text-(--s-mute)">
                    {!p.active ? 'Switched off' : !p.joined ? 'Invited, has not chosen a password yet' : `${p.lastLogin ? `Last here ${mid(ago(p.lastLogin))}` : 'Not here yet'}${p.code ? ', with phone code' : ''}`}
                  </p>
                </div>
                <Select aria-label={`Role of ${p.name}`} className="!w-[130px]" value={p.role} disabled={p.id === me.id || !p.active} onChange={(e) => {
                    const role = e.target.value as Role;
                    setAsking({ title: `${p.name} as ${ROLE_NAME[role]}?`, text: `${WHAT[role]}. If they are logged in, they have to log in again.`, act: `Make them ${ROLE_NAME[role]}`, said: `${p.name} is now ${ROLE_NAME[role]}`, go: () => patch(`/people/${p.id}`, { role }) });
                  }}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_NAME[r]}
                    </option>
                  ))}
                </Select>
                {p.id !== me.id && (
                  <div className="flex flex-wrap gap-1">
                    {p.active && (
                      <Button
                        kind="bare"
                        className="px-3"
                        onClick={() =>
                          p.joined
                            ? setAsking({
                                title: `A new password for ${p.name}`,
                                text: 'You get a link to send them, with which they choose a new password. Their old one works until they do.',
                                act: 'Make the link',
                                go: async () => setLink(await post(`/people/${p.id}/link`)),
                              })
                            : void after(post<{ person: Person; link: string }>(`/people/${p.id}/link`).then(setLink))
                        }
                      >
                        {p.joined ? 'New password' : 'New link'}
                      </Button>
                    )}
                    {p.active && p.code && (
                      <Button
                        kind="bare"
                        className="px-3"
                        onClick={() => setAsking({ title: `Has ${p.name} lost their phone?`, text: 'Their code app is removed and they are logged out. Until they set it up again, their password alone lets them in. Make sure that it is really them asking.', act: 'Remove the code app', bad: true, go: () => post(`/people/${p.id}/code-off`) })}
                      >
                        Lost phone
                      </Button>
                    )}
                    <Button
                      kind="bare"
                      className="px-3"
                      onClick={() =>
                        p.active
                          ? setAsking({ title: `Switch off ${p.name}’s login`, text: 'They are logged out at once and can’t come back in. Enquiries they had open go back to nobody, for others to take. You can switch the login on again.', act: 'Switch off', bad: true, go: () => patch(`/people/${p.id}`, { active: false }) })
                          : void after(patch(`/people/${p.id}`, { active: true }), `${p.name} can log in again`)
                      }
                    >
                      {p.active ? 'Switch off' : 'Switch on'}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="p-6">
          <dl className="space-y-4">
            {ROLES.map((r) => (
              <div key={r}>
                <dt className="text-[15px] leading-6 font-medium">{ROLE_NAME[r]}</dt>
                <dd className="text-[14px] leading-5 text-(--s-ink2)">{WHAT[r]}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
      {inviting && (
        <Invite
          onClose={(r) => {
            setInviting(false);
            if (r) {
              setLink(r);
              void after(Promise.resolve());
            }
          }}
        />
      )}
      {link && <PasswordLink {...link} onClose={() => setLink(null)} />}
      {asking && (
        <Dialog title={asking.title} onClose={() => setAsking(null)}>
          <p className="text-[15px] leading-6 text-(--s-ink2)">{asking.text}</p>
          <div className="mt-6 flex justify-end gap-2">
            <Button kind="bare" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button
              kind={asking.bad ? 'bad' : 'act'}
              onClick={() => {
                setAsking(null);
                void after(asking.go(), asking.said);
              }}
            >
              {asking.act}
            </Button>
          </div>
        </Dialog>
      )}
    </Page>
  );
}

function Invite({ onClose }: { onClose: (r?: { person: Person; link: string }) => void }) {
  const [role, setRole] = useState<Role>('sales');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ field?: string; text: string } | null>(null);
  return (
    <Dialog title="Invite someone" onClose={() => onClose()}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setBusy(true);
          setWrong(null);
          try {
            onClose(await post('/people', { name: f.get('name'), email: f.get('email'), role }));
          } catch (x) {
            setWrong({ text: wordsOf(x), field: x instanceof ApiError ? x.field : undefined });
            setBusy(false);
          }
        }}
      >
        <Field label="Name" wrong={wrong?.field === 'name' ? wrong.text : undefined}>
          {(id) => <Input id={id} name="name" required maxLength={80} autoFocus autoComplete="off" />}
        </Field>
        <Field label="Email" hint="They log in with it. No email is sent" wrong={wrong?.field === 'email' ? wrong.text : undefined}>
          {(id) => <Input id={id} name="email" type="email" required autoComplete="off" />}
        </Field>
        <Field label="Role" hint={WHAT[role]}>
          {(id) => (
            <Select id={id} value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {[...ROLES].reverse().map((r) => (
                <option key={r} value={r}>
                  {ROLE_NAME[r]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Wrong>{wrong && !wrong.field ? wrong.text : ''}</Wrong>
        <div className="flex justify-end">
          <Button type="submit" kind="act" busy={busy}>
            Make their link
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function PasswordLink({ person, link, onClose }: { person: Person; link: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = linkOf(link);
  const here = /^(localhost|127\.|\[::1\])/.test(window.location.hostname);
  return (
    <Dialog title={`A link for ${person.name}`} onClose={onClose}>
      <div className="space-y-4 text-[15px] leading-6 text-(--s-ink2)">
        <p>Send it to them yourself, by WhatsApp or email. With it they choose their password. It works once, for 7 days, and is shown only now.</p>
        <Input readOnly aria-label="The link" value={url} onFocus={(e) => e.target.select()} className="text-[14px]" />
        {here && <p className="text-[14px] leading-5">The panel runs on this computer for now, so the link opens only here. Once the panel is online, links work anywhere</p>}
        <div className="flex justify-end gap-2">
          <Button kind="bare" onClick={onClose}>
            Done
          </Button>
          <Button kind="act" icon={copied ? 'check' : 'copy'} onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}>
            {copied ? 'Copied' : 'Copy the link'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
