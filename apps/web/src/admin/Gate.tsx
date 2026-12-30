import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { encode } from 'uqr';
import { useProject } from '../data/useProject';
import { ApiError, post, wordsOf } from './api';
import { logout, start, useDesk, type Me } from './store';
import { Button, Check, Field, Icon, Input, linkButton, Wrong } from './ui';

/** What a new password must be: on this computer anything will do, online the server asks for more. */
export function usePasswordRule() {
  const strict = useDesk((s) => s.strict);
  return { least: strict ? 10 : 1, hint: strict ? 'At least 10 characters. Three or four unrelated words work well' : undefined };
}

/** One card in the middle of the page, with the one thing to do. */
export function Front({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  const project = useProject();
  return (
    <div className="desk h-full overflow-y-auto !bg-[#f6f7f9]">
      <div className="flex min-h-full flex-col items-center justify-center p-4 py-10">
        <p className="mb-5 text-center">
          <span className="block text-[17px] leading-6 font-semibold">{project.name}</span>
          <span className="block text-[13px] leading-5 text-(--s-mute)">Admin panel</span>
        </p>
        <main className="desk-card w-full max-w-[420px] rounded-[20px] p-6 shadow-[0_12px_32px_-16px_rgb(16_24_40/0.16)] sm:p-8">
          <h1 className="text-[26px] leading-8 tracking-[-0.02em]">{title}</h1>
          {note && <p className="mt-2 text-[15px] leading-6 text-(--s-ink2)">{note}</p>}
          <div className="mt-6">{children}</div>
        </main>
      </div>
    </div>
  );
}

/** A form that sends itself, with what went wrong beside the field it is about. */
function useSend(send: (f: FormData) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ field?: string; text: string; code?: string } | null>(null);
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setWrong(null);
    try {
      await send(new FormData(e.currentTarget));
    } catch (x) {
      setWrong({ text: wordsOf(x), field: x instanceof ApiError ? x.field : undefined, code: x instanceof ApiError ? x.code : undefined });
    } finally {
      setBusy(false);
    }
  };
  return { busy, onSubmit, at: (field: string) => (wrong?.field === field ? wrong.text : undefined), rest: (...fields: string[]) => (wrong && !fields.includes(wrong.field ?? '') ? wrong.text : ''), setWrong };
}
const text = (f: FormData, k: string) => String(f.get(k) ?? '');
const enter = (r: { me: Me | null }) => useDesk.setState({ me: r.me, setup: false, notice: '' });

export function Setup() {
  const rule = usePasswordRule();
  const key = useDesk((s) => s.key);
  const s = useSend(async (f) => enter(await post('/setup', { name: text(f, 'name'), email: text(f, 'email'), password: text(f, 'password'), key: text(f, 'key') || undefined })));
  return (
    <Front title="Make the Owner’s login" note="The Owner can change everything, and invites the others. This page works once.">
      <form onSubmit={s.onSubmit} className="space-y-4">
        <Field label="Your name" wrong={s.at('name')}>
          {(id) => <Input id={id} name="name" required autoFocus autoComplete="name" />}
        </Field>
        <Field label="Email" wrong={s.at('email')}>
          {(id) => <Input id={id} name="email" type="email" required autoComplete="username" />}
        </Field>
        <Field label="Password" hint={rule.hint} wrong={s.at('password')}>
          {(id) => <Input id={id} name="password" type="password" required minLength={rule.least} autoComplete="new-password" />}
        </Field>
        {key && (
          <Field label="Set-up key" hint="The SETUP_KEY given to the server" wrong={s.at('key')}>
            {(id) => <Input id={id} name="key" type="password" required autoComplete="off" />}
          </Field>
        )}
        <Wrong>{s.rest('name', 'email', 'password', 'key')}</Wrong>
        <Button type="submit" kind="act" busy={s.busy} className="h-11 w-full">
          Continue
        </Button>
      </form>
    </Front>
  );
}

export function Login() {
  const notice = useDesk((s) => s.notice);
  /** The email and password, once they are right and only the code is missing. */
  const [half, setHalf] = useState<{ email: string; password: string; shared: boolean } | null>(null);
  const s = useSend(async (f) => {
    const who = half ?? { email: text(f, 'email'), password: text(f, 'password'), shared: f.get('shared') === 'on' };
    try {
      const r = await post<{ needs?: 'code'; me: Me }>('/login', { ...who, code: half ? text(f, 'code') : undefined });
      if (r.needs) setHalf(who);
      else enter(r);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'locked') setHalf(null);
      throw e;
    }
  });
  if (half)
    return (
      <Front key="code" title="Your code" note="Open the authenticator app on your phone and type the 6 digits it shows now">
        <form onSubmit={s.onSubmit} className="space-y-4">
          <Field label="Code" hint="Without your phone, use one of your spare codes" wrong={s.at('code')}>
            {(id) => <Input id={id} name="code" required autoFocus autoComplete="one-time-code" maxLength={12} className="h-12 text-[20px] tabular-nums" />}
          </Field>
          <Wrong>{s.rest('code')}</Wrong>
          <Button type="submit" kind="act" busy={s.busy} className="h-11 w-full">
            Log in
          </Button>
          <Button kind="bare" className="w-full" onClick={() => setHalf(null)}>
            Use another login
          </Button>
        </form>
      </Front>
    );
  return (
    <Front key="login" title="Log in" note={notice}>
      <form onSubmit={s.onSubmit} className="space-y-4">
        <Field label="Email" wrong={s.at('email')}>
          {(id) => <Input id={id} name="email" type="email" required autoFocus autoComplete="username" />}
        </Field>
        <Field label="Password" wrong={s.at('password')}>
          {(id) => <Input id={id} name="password" type="password" required autoComplete="current-password" />}
        </Field>
        <Check name="shared">Others use this computer: log me out after 30 minutes without use</Check>
        <Wrong>{s.rest('email', 'password')}</Wrong>
        <Button type="submit" kind="act" busy={s.busy} className="h-11 w-full">
          Log in
        </Button>
        <p className="text-[13px] leading-5 text-(--s-mute)">Forgotten your password? The Owner can send you a link to choose a new one</p>
      </form>
    </Front>
  );
}

/** A link from the Owner: /admin/join#…  (After the #, so that it never reaches a server's logs.) */
export function Join() {
  const rule = usePasswordRule();
  const { hash } = useLocation();
  const go = useNavigate();
  const token = useRef(hash.slice(1)).current;
  const [who, setWho] = useState<{ name: string; email: string } | null>(null);
  const [gone, setGone] = useState('');
  useEffect(() => {
    post<{ name: string; email: string }>('/join/check', { token }).then(setWho, (e) => setGone(wordsOf(e)));
  }, [token]);
  const s = useSend(async (f) => {
    const r = await post<{ me: Me | null }>('/join', { token, password: text(f, 'password') });
    if (r.me) enter(r);
    else useDesk.setState({ me: null, notice: 'Your new password is saved. Please log in with it' });
    go('/admin', { replace: true });
  });
  if (gone)
    return (
      <Front title="This link doesn’t work" note={gone.startsWith('That request') || gone.startsWith('Invalid') || gone.startsWith('Too small') ? 'Please check that you copied all of it' : gone}>
        <Link to="/admin" className={`${linkButton()} w-full`}>
          Go to the login
        </Link>
      </Front>
    );
  if (!who) return <Front title="One moment" />;
  return (
    <Front title={`Hello, ${who.name.split(' ')[0]}`} note={`Choose the password you will log in with, together with ${who.email}`}>
      <form onSubmit={s.onSubmit} className="space-y-4">
        <input type="hidden" name="username" autoComplete="username" value={who.email} readOnly />
        <Field label="Password" hint={rule.hint} wrong={s.at('password')}>
          {(id) => <Input id={id} name="password" type="password" required autoFocus minLength={rule.least} autoComplete="new-password" />}
        </Field>
        <Wrong>{s.rest('password')}</Wrong>
        <Button type="submit" kind="act" busy={s.busy} className="h-11 w-full">
          Save and log in
        </Button>
      </form>
    </Front>
  );
}

/** The square to point the phone at. */
function Square({ of }: { of: string }) {
  const { d, size } = useMemo(() => {
    const q = encode(of, { ecc: 'M', border: 2 });
    return { size: q.size, d: q.data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('') };
  }, [of]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="block w-full rounded-[10px] border border-(--s-line) bg-white" shapeRendering="crispEdges" role="img" aria-label="QR code for the authenticator app">
      <path d={d} fill="#10141d" />
    </svg>
  );
}

/** Pairing with the authenticator app, then the spare codes. `onDone` once they have been seen. */
export function CodeSteps({ onDone }: { onDone: () => void }) {
  const [made, setMade] = useState<{ secret: string; uri: string } | null>(null);
  const [spares, setSpares] = useState<string[] | null>(null);
  const [failed, setFailed] = useState('');
  const [copied, setCopied] = useState(false);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    post<{ secret: string; uri: string }>('/code/start').then(setMade, (e) => setFailed(wordsOf(e)));
  }, []);
  const s = useSend(async (f) => setSpares((await post<{ spares: string[] }>('/code/confirm', { code: text(f, 'code') })).spares));

  if (spares)
    return (
      <div className="space-y-4">
        <p className="text-[15px] leading-6 text-(--s-ink2)">Your phone is set up. Keep these spare codes somewhere safe, not on the phone: each lets you in once if the phone is lost. They are shown only now.</p>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-[12px] border border-(--s-line) bg-[#f8f9fa] p-4 font-mono text-[15px] leading-6">
          {spares.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <Button icon={copied ? 'check' : 'copy'} className="w-full" onClick={() => void navigator.clipboard.writeText(spares.join('\n')).then(() => setCopied(true))}>
          {copied ? 'Copied' : 'Copy the codes'}
        </Button>
        <Button kind="act" className="h-11 w-full" onClick={onDone}>
          I have kept them
        </Button>
      </div>
    );
  if (!made) return <Wrong>{failed}</Wrong>;
  return (
    <form onSubmit={s.onSubmit} className="space-y-4">
      <div className="grid grid-cols-[148px_1fr] items-center gap-5">
        <Square of={made.uri} />
        <ol className="space-y-3 text-[14px] leading-5 text-(--s-ink2)">
          <li>Open an authenticator app on your phone, such as Google Authenticator</li>
          <li>Add an account by scanning this square</li>
          <li>Type the 6 digits it shows</li>
        </ol>
      </div>
      <details className="text-[13px] leading-5 text-(--s-mute)">
        <summary className="cursor-pointer">Can’t scan it? Type this key into the app</summary>
        <code className="mt-2 block text-[14px] break-all text-(--s-ink)">{made.secret.match(/.{1,4}/g)!.join(' ')}</code>
      </details>
      <Field label="Code" wrong={s.at('code')}>
        {(id) => <Input id={id} name="code" required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={7} className="h-12 text-[20px] tabular-nums" />}
      </Field>
      <Wrong>{s.rest('code')}</Wrong>
      <Button type="submit" kind="act" busy={s.busy} className="h-11 w-full">
        Continue
      </Button>
    </form>
  );
}

export function CodeSetup() {
  return (
    <Front title="Add your phone" note="An Owner’s login also asks for a code from a phone app, so that a stolen password is not enough">
      <CodeSteps onDone={() => void start()} />
      <Button kind="bare" icon="out" className="mt-3 w-full" onClick={() => void logout()}>
        Log out
      </Button>
    </Front>
  );
}

export function Unreachable({ retry, missing }: { retry: () => void; /** What the host still has to be told, when that is why. */ missing?: string }) {
  return (
    <Front
      title={missing ? 'The database isn’t connected yet' : 'The panel can’t be reached'}
      note={missing ?? 'The server that keeps the homes and enquiries is not answering. On your own computer it starts together with the site, by npm run dev'}
    >
      <div className="grid gap-2">
        <Button kind="act" onClick={retry}>
          Try again
        </Button>
        <Link to="/" className={linkButton()}>
          <Icon name="site" /> Go to the site
        </Link>
      </div>
    </Front>
  );
}
