import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { can, STAGES, type Change, type Enquiry, type EnquiryNote, type Stage } from '@re/shared';
import { useMedia } from '../features/unit/hooks';
import { AddEnquiry } from './AddEnquiry';
import { get, inTurn, patch, post, saveOver, wordsOf } from './api';
import { ago, changeWords, count, dayName, groups, plural, sourceName, stageName, STAGE_TONE, STATUS, today, mid } from './format';
import { say, saveHome, useDesk } from './store';
import { Button, Card, Dialog, Empty, Field, H2, Icon, IconAct, Input, linkButton, Page, Choice, rowButton, Dot, Search, Select, Tag, TextArea, Wrong } from './ui';

interface Full {
  enquiry: Enquiry;
  consent: { text: string; at: string };
  notes: EnquiryNote[];
  others: Enquiry[];
  history: Change[];
}
type Changes = Partial<Pick<Enquiry, 'stage' | 'assignedTo' | 'visitDay' | 'visitTime' | 'followUp' | 'unitId'>>;

const nameOf = (e: Enquiry) => e.name ?? 'Details erased';
const followWords = (e: Enquiry) => (e.followUp === today() ? 'Follow up today' : `Follow-up was due ${mid(dayName(e.followUp!))}`);

export function Enquiries() {
  const { id } = useParams();
  const { me, team, fresh, looked } = useDesk();
  const go = useNavigate();
  const [q, setQ] = useSearchParams();
  const [all, setAll] = useState<Enquiry[] | null>(null);
  const [wrong, setWrong] = useState('');
  const [adding, setAdding] = useState(false);
  const [view, stage, whose, find] = [q.get('view') ?? 'list', q.get('stage') ?? '', q.get('with') ?? '', q.get('find') ?? ''];
  const put = (k: string, v: string) =>
    setQ(
      (p) => {
        if (v) p.set(k, v);
        else p.delete(k);
        return p;
      },
      { replace: true },
    );
  const load = useCallback(() => get<Enquiry[]>('/enquiries').then((l) => (setAll(l), setWrong('')), (e) => setWrong(wordsOf(e))), []);
  // Again whenever the panel looks for news: others work on the same list.
  useEffect(() => void load(), [load, looked]);

  const digits = find.replace(/\D/g, '');
  const rows = useMemo(
    () =>
      (all ?? []).filter(
        (e) =>
          (!stage || e.stage === stage) &&
          (!whose || (whose === 'nobody' ? !e.assignedTo : e.assignedTo === whose)) &&
          (!find.trim() || e.name?.toLowerCase().includes(find.trim().toLowerCase()) || e.unitId?.toLowerCase() === find.trim().toLowerCase() || (digits.length > 2 && !!e.phone?.replace(/\D/g, '').includes(digits))),
      ),
    [all, stage, whose, find, digits],
  );
  const open = (e: Enquiry) => go({ pathname: `/admin/enquiries/${e.id}`, search: q.toString() });
  const changed = (e: Enquiry) => {
    setAll((list) => list && list.map((x) => (x.id === e.id ? e : x)));
    void get<{ count: number }>('/enquiries/new').then((n) => useDesk.setState({ fresh: n.count }), () => {});
  };

  return (
    <Page
      full={view !== 'visits' || !!id}
      title="Enquiries"
      note={all ? (all.length ? `${plural(all.length, 'enquiry', 'enquiries')}, ${fresh ? `${count(fresh)} new` : 'none new'}` : undefined) : undefined}
      actions={
        <>
          {can(me!.role, 'export') && (
            <a href="/api/admin/enquiries.csv" className={linkButton()}>
              <Icon name="save" /> Download for Excel
            </a>
          )}
          <Button kind="act" icon="plus" onClick={() => setAdding(true)}>
            Add an enquiry
          </Button>
        </>
      }
    >
      <Wrong>{wrong}</Wrong>
      {adding && (
        <AddEnquiry
          onClose={(e) => {
            setAdding(false);
            if (!e) return;
            setAll((list) => list && [e, ...list]);
            go(`/admin/enquiries/${e.id}`);
          }}
        />
      )}
      {all && !all.length ? (
        <Card>
          <Empty title="No enquiries yet">When someone fills in Book a visit on the site, their name, phone number and day appear here. Someone who rings or walks in, you add yourself</Empty>
        </Card>
      ) : (
        <>
          <Card className={`min-h-0 flex-col overflow-hidden ${id ? 'flex max-xl:overflow-y-auto' : 'flex'}`}>
            <div className={`shrink-0 flex-wrap items-center gap-3 p-3 md:p-4 ${id ? 'hidden xl:flex' : 'flex'}`}>
              {view === 'list' && <Choice label="Stage" value={stage} onPick={(v) => put('stage', v)} options={[{ value: '', label: 'All', count: all?.length ?? 0 }, ...STAGES.map((s) => ({ value: s.id as string, label: s.name, count: all?.filter((e) => e.stage === s.id).length ?? 0 }))]} />}
              <div className={`lg:ml-auto ${view === 'visits' ? 'order-last' : 'min-[1800px]:order-last'}`}>
                <Choice label="View" value={view} onPick={(v) => put('view', v === 'list' ? '' : v)} options={[{ value: 'list', label: 'List' }, { value: 'visits', label: 'Visits by day' }]} />
              </div>
              <div className={`flex flex-wrap gap-3 max-sm:w-full ${view === 'list' ? 'basis-full min-[1800px]:basis-auto' : ''}`}>
                <Search aria-label="Find an enquiry" placeholder="Name, phone or home" value={find} onChange={(e) => put('find', e.target.value)} />
                {can(me!.role, 'enquiries.all') && (
                  <Select aria-label="With whom" value={whose} onChange={(e) => put('with', e.target.value)} className="!w-auto">
                    <option value="">With anyone</option>
                    <option value="nobody">With nobody yet</option>
                    {team.map((t) => (
                      <option key={t.id} value={t.id}>
                        With {t.id === me!.id ? 'me' : t.name}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            </div>
            <div className={`xl:min-h-0 ${id ? 'grid max-xl:shrink-0 border-(--s-line) xl:grid-cols-[minmax(320px,400px)_minmax(0,1fr)] xl:grid-rows-[minmax(0,1fr)] xl:border-t' : 'flex min-h-0 flex-col'}`}>
              <div className={`min-h-0 min-w-0 ${id ? 'scroll-sheet hidden overflow-y-auto xl:block' : 'flex flex-col'}`}>{view === 'visits' ? <Visits rows={rows} at={id} onOpen={open} narrow={!!id} /> : <List rows={rows} at={id} onOpen={open} narrow={!!id} />}</div>
              {id && <Detail key={id} id={id} version={all?.find((e) => String(e.id) === id)?.version} onClose={() => go({ pathname: '/admin/enquiries', search: q.toString() })} onChanged={changed} onErased={() => void load()} />}
            </div>
          </Card>
        </>
      )}
    </Page>
  );
}

function List({ rows, at, onOpen, narrow }: { rows: Enquiry[]; at?: string; onOpen: (e: Enquiry) => void; narrow: boolean }) {
  const { team, me } = useDesk();
  const withWhom = (e: Enquiry) => (e.assignedTo ? (e.assignedTo === me!.id ? 'You' : (team.find((t) => t.id === e.assignedTo)?.name ?? '')) : 'Nobody yet');
  const phone = useMedia('(max-width: 767px)');
  if (!rows.length) return <Empty title="None fit">Try another name, or take a filter away</Empty>;
  const isNew = (e: Enquiry) => e.stage === 'new' && !e.erasedAt;
  const late = (e: Enquiry) => !!e.followUp && e.followUp <= today() && !e.erasedAt && !['booked', 'lost'].includes(e.stage);

  // Beside an open one, and on a phone: a line or two each.
  if (narrow || phone)
    return (
      <ul className={narrow ? '' : 'border-t border-(--s-line)'}>
        {rows.map((e) => (
          <li key={e.id} className="border-b border-[#edeff2] last:border-0">
            <button
              type="button"
              onClick={() => onOpen(e)}
              aria-current={String(e.id) === at || undefined}
              className={`grid w-full cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 px-4 py-3 text-left transition-colors duration-100 ${String(e.id) === at ? 'bg-(--s-pick)' : late(e) ? 'bg-[#fef5f3] shadow-[inset_3px_0_0_#d92d20]' : 'hover:bg-[#f8f9fa]'}`}
            >
              <span className="min-w-0">
                <span className={`block truncate text-[15px] leading-6 ${isNew(e) ? 'font-semibold' : 'font-medium'} ${e.erasedAt ? 'text-(--s-mute)' : ''}`}>{nameOf(e)}</span>
                <span className="block truncate text-[13px] leading-5 text-(--s-ink2) tabular-nums">{late(e) ? followWords(e) : (e.phone ?? '')}</span>
              </span>
              <span className="text-right">
                <Tag tone={STAGE_TONE[e.stage]}>{stageName(e.stage)}</Tag>
                <span className="mt-0.5 block text-[13px] leading-5 whitespace-nowrap text-(--s-mute) tabular-nums">{ago(e.createdAt)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    );
  return (
    <div className="flex min-h-0 flex-col px-3 pb-2 md:px-4">
      <div className="scroll-sheet min-h-0 overflow-auto">
        <table className="w-full text-[14px] tabular-nums">
          <thead>
            <tr className="text-left text-[13px] whitespace-nowrap [&_th]:h-10 [&_th]:px-3">
              <th scope="col">Name</th>
              <th scope="col">Phone</th>
              <th scope="col">Home</th>
              <th scope="col">Visit</th>
              <th scope="col">Stage</th>
              <th scope="col">With</th>
              <th scope="col">Asked</th>
              <th scope="col">
                <span className="sr-only">Open the enquiry</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} onClick={() => onOpen(e)} className={`cursor-pointer transition-colors duration-100 ${late(e) ? 'bg-[#fef5f3] shadow-[inset_3px_0_0_#d92d20]' : 'hover:bg-[#f8f9fa]'}`}>
                <td className="h-[52px] max-w-[280px] px-3">
                  <span className={`block truncate text-[15px] ${isNew(e) ? 'font-semibold' : 'font-medium'} ${e.erasedAt ? 'text-(--s-mute)' : ''}`}>
                    {nameOf(e)}
                    {e.times > 1 && <span className="ml-2 text-[13px] font-normal text-(--s-mute)">asked {e.times} times</span>}
                    {e.source !== 'site' && <span className="ml-2 text-[13px] font-normal text-(--s-mute)">{mid(sourceName(e.source))}</span>}
                  </span>
                  {late(e) && <span className="-mt-0.5 block text-[13px] leading-4 text-(--s-bad)">{followWords(e)}</span>}
                </td>
                <td className="px-3 whitespace-nowrap text-(--s-ink2)">{e.phone ?? '–'}</td>
                <td className="px-3 whitespace-nowrap">{e.unitId ? <span className="font-medium">{e.unitId}</span> : <span className="text-(--s-mute)">None yet</span>}</td>
                <td className="px-3 whitespace-nowrap text-(--s-ink2)">{e.visitDay ? `${dayName(e.visitDay)}${e.visitTime ? `, ${e.visitTime}` : ''}` : '–'}</td>
                <td className="px-3">
                  <Tag tone={STAGE_TONE[e.stage]}>{stageName(e.stage)}</Tag>
                </td>
                <td className={`px-3 whitespace-nowrap ${e.assignedTo ? 'text-(--s-ink2)' : 'text-(--s-mute)'}`}>{withWhom(e)}</td>
                <td className="px-3 text-[13px] whitespace-nowrap text-(--s-mute)">{ago(e.createdAt)}</td>
                <td className="pr-2 pl-3 text-right">
                  <button type="button" aria-label={`Open ${nameOf(e)}`} onClick={(x) => (x.stopPropagation(), onOpen(e))} className={rowButton}>
                    Open
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Who comes on which day: from today on, then what is behind us. */
function Visits({ rows, at, onOpen, narrow }: { rows: Enquiry[]; at?: string; onOpen: (e: Enquiry) => void; narrow: boolean }) {
  const day = today();
  const coming = rows.filter((e) => e.visitDay && !e.erasedAt && !['lost', 'booked'].includes(e.stage));
  const days = (list: Enquiry[], back: boolean) => groups(list, (e) => e.visitDay!).sort(([a], [b]) => (a < b ? -1 : 1) * (back ? -1 : 1));
  const Part = ({ title, list, back }: { title: string; list: Enquiry[]; back?: boolean }) =>
    list.length ? (
      <section className={`border-(--s-line) p-4 md:p-6 ${narrow ? 'not-first:border-t' : 'border-t'}`}>
        <H2 note={list.length}>{title}</H2>
        <div className="mt-4 space-y-5">
          {days(list, !!back).map(([d, es]) => (
            <div key={d} className={`grid grid-cols-1 gap-x-6 gap-y-2 ${narrow ? '' : 'sm:grid-cols-[120px_minmax(0,1fr)]'}`}>
              <p className="pt-2 text-[14px] leading-5 text-(--s-ink2)">{dayName(d)}</p>
              <ul>
                {es
                  .sort((a, b) => (a.visitTime ?? '99').localeCompare(b.visitTime ?? '99'))
                  .map((e) => (
                    <li key={e.id}>
                      <button type="button" onClick={() => onOpen(e)} className={`flex w-full cursor-pointer items-baseline gap-4 rounded-[10px] px-3 py-2 text-left transition-colors duration-100 ${String(e.id) === at ? 'bg-(--s-pick)' : 'hover:bg-(--s-raise)'}`}>
                        <span className="w-12 shrink-0 text-[14px] text-(--s-ink2) tabular-nums">{e.visitTime ?? '–'}</span>
                        <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{nameOf(e)}</span>
                        <span className="text-[14px] text-(--s-mute) tabular-nums">{e.unitId ?? ''}</span>
                        <span className="w-28 shrink-0 text-right max-sm:hidden">
                          <Tag tone={STAGE_TONE[e.stage]}>{stageName(e.stage)}</Tag>
                        </span>
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    ) : null;
  const [next, past] = [coming.filter((e) => e.visitDay! >= day), coming.filter((e) => e.visitDay! < day && e.stage !== 'visited' && e.stage !== 'negotiating')];
  if (!next.length && !past.length)
    return <Empty title="No visits ahead" />;
  return (
    <div>
      <Part title="Coming" list={next} />
      <Part title="The day has passed" list={past} back />
    </div>
  );
}

function Detail({ id, version, onClose, onChanged, onErased }: { id: string; /** As the list has it: a newer one means that someone else changed it. */ version?: number; onClose: () => void; onChanged: (e: Enquiry) => void; onErased: () => void }) {
  const { me, team, homes, types } = useDesk();
  const go = useNavigate();
  const [full, setFull] = useState<Full | null>(null);
  const [wrong, setWrong] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [erasing, setErasing] = useState(false);
  // The newest there is, for the next change to start from: an answer that comes late doesn't take it back.
  const newest = useRef<Enquiry | null>(null);
  const [refused, setRefused] = useState(0);
  const take = (e: Enquiry) => {
    if (newest.current && e.version < newest.current.version) return false;
    newest.current = e;
    setFull((f) => f && { ...f, enquiry: e });
    return true;
  };
  const load = useCallback(() => get<Full>(`/enquiries/${id}`).then((f) => take(f.enquiry) && setFull(f), (e) => setWrong(wordsOf(e))), [id]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (version && newest.current && version > newest.current.version) void load();
  }, [version, load]);

  if (!full)
    return (
      <section className="border-(--s-line) xl:border-l">
        <Empty title={wrong || 'One moment'} />
      </section>
    );
  const e = full.enquiry;
  const home = homes.find((h) => h.id === e.unitId);
  const all = can(me!.role, 'enquiries.all');

  const change = async (changes: Changes) => {
    setWrong('');
    try {
      onChanged(
        await saveOver<Enquiry>(changes, {
          newest: () => newest.current!,
          send: (version) => patch(`/enquiries/${e.id}`, { version, changes }),
          theirs: (d) => d.enquiry,
          take,
        }),
      );
      void load();
    } catch (x) {
      setWrong(wordsOf(x));
      // The fields go back to what is stored.
      setRefused((n) => n + 1);
    }
  };
  const write = async (kind: 'note' | 'call') => {
    setBusy(true);
    setWrong('');
    try {
      const r = await inTurn(() => post<{ note: EnquiryNote; enquiry: Enquiry }>(`/enquiries/${e.id}/notes`, { kind, body: note }));
      setNote('');
      setFull((f) => f && { ...f, notes: [r.note, ...f.notes] });
      take(r.enquiry);
      onChanged(r.enquiry);
      void load();
    } catch (x) {
      setWrong(wordsOf(x));
    } finally {
      setBusy(false);
    }
  };
  const sell = async () => {
    try {
      await saveHome(home!.id, { status: 'sold', statusNote: e.name });
      say(`Home ${home!.id} is sold`);
    } catch (x) {
      say(wordsOf(x), { bad: true });
    }
  };
  // With the country's number in front, as WhatsApp wants it.
  const wa = e.phone && e.phone.replace(/\D/g, '').replace(/^0+/, '').replace(/^(\d{10})$/, '91$1');
  const facts = full.history.filter((c) => c.action !== 'called');
  const story = [
    ...full.notes.map((n) => ({ at: n.at, by: n.by, title: n.kind === 'call' ? 'Called' : '', body: n.body })),
    ...facts.map((c) => ({ at: c.at, by: c.by, title: changeWords(c).join(', ') || c.action[0].toUpperCase() + c.action.slice(1), body: '' })),
    // (Someone written in by hand: the log has it.)
    ...(e.source === 'site' ? [{ at: e.createdAt, by: '', title: 'Asked for a visit on the site', body: '' }] : []),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));

  return (
    <section className="scroll-sheet min-w-0 border-(--s-line) p-4 md:p-6 xl:overflow-y-auto xl:border-l">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="truncate text-[24px] leading-9 font-semibold tracking-[-0.02em]">{nameOf(e)}</h2>
          <p className="text-[15px] leading-6 text-(--s-ink2) tabular-nums">{e.phone ?? `Erased ${mid(ago(e.erasedAt!))}`}</p>
        </div>
        <IconAct icon="close" label="Close" onClick={onClose} className="-mt-1 -mr-2" />
      </div>
      {e.phone && (
        <div className="mt-4 flex flex-wrap gap-2">
          <a href={`tel:${e.phone.replace(/[^\d+]/g, '')}`} className={linkButton('act')}>
            <Icon name="phone" /> Call
          </a>
          <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className={linkButton()}>
            <Icon name="chat" /> WhatsApp
          </a>
          {e.assignedTo !== me!.id && (
            <Button icon="check" onClick={() => void change({ assignedTo: me!.id })}>
              I’ll take this one
            </Button>
          )}
        </div>
      )}
      <div className="mt-3 empty:hidden">
        <Wrong>{wrong}</Wrong>
      </div>

      {e.stage === 'booked' && home && home.status !== 'sold' && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#b4e8cf] bg-[#ecfbf4] px-4 py-3">
          <p className="text-[14px] leading-5">
            Home {home.id} is still {STATUS[home.status].name.toLowerCase()} on the site
          </p>
          <Button kind="act" onClick={() => void sell()}>
            Mark it sold
          </Button>
        </div>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
        <Field label="Stage">
          {(f) => (
            <Select id={f} value={e.stage} onChange={(x) => void change({ stage: x.target.value as Stage })}>
              {STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="With">
          {(f) => (
            <Select id={f} value={e.assignedTo ?? ''} onChange={(x) => void change({ assignedTo: x.target.value || null })}>
              <option value="">Nobody yet</option>
              {team
                .filter((t) => (t.active && (all || t.id === me!.id)) || t.id === e.assignedTo)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.id === me!.id ? ' (you)' : ''}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <Field label="Follow up on">{(f) => <Input id={f} type="date" key={`${e.followUp} ${refused}`} defaultValue={e.followUp ?? ''} onBlur={(x) => x.target.value !== (e.followUp ?? '') && void change({ followUp: x.target.value || null })} />}</Field>
        <Field label="Visit on">{(f) => <Input id={f} type="date" key={`${e.visitDay} ${refused}`} defaultValue={e.visitDay ?? ''} onBlur={(x) => x.target.value !== (e.visitDay ?? '') && void change({ visitDay: x.target.value || null })} />}</Field>
        <Field label="At">{(f) => <Input id={f} type="time" key={`${e.visitTime} ${refused}`} defaultValue={e.visitTime ?? ''} onBlur={(x) => x.target.value !== (e.visitTime ?? '') && void change({ visitTime: x.target.value || null })} />}</Field>
        <Field label="Home">
          {(f) => (
            <span className="flex gap-1">
              <Input
                id={f}
                key={`${e.unitId} ${refused}`}
                defaultValue={e.unitId ?? ''}
                placeholder="None in particular"
                list="desk-homes"
                onKeyDown={(x) => x.key === 'Enter' && x.currentTarget.blur()}
                onBlur={(x) => x.target.value.trim() !== (e.unitId ?? '') && void change({ unitId: x.target.value.trim().toUpperCase() || null })}
              />
              <datalist id="desk-homes">
                {homes
                  .filter((h) => h.status === 'available')
                  .map((h) => (
                    <option key={h.id} value={h.id} />
                  ))}
              </datalist>
              {home && <IconAct icon="right" label={`Open home ${home.id}`} onClick={() => go(`/admin/homes/${home.id}`)} />}
            </span>
          )}
        </Field>
      </div>
      {home && (
        <p className="mt-3 flex items-center gap-2 text-[14px] text-(--s-ink2) tabular-nums">
          <Dot status={home.status} /> Home {home.id} is {STATUS[home.status].name.toLowerCase()}: {types.find((t) => t.id === home.unitTypeId)?.name}, floor {home.floorNumber}
        </p>
      )}

      <div className="mt-7">
        <H2>Notes and calls</H2>
        {!e.erasedAt && (
          <div className="mt-3">
            <TextArea aria-label="Note" placeholder="What was said, what they are looking for" value={note} maxLength={4000} onChange={(x) => setNote(x.target.value)} />
            <div className="mt-2 flex gap-2">
              <Button icon="phone" busy={busy} onClick={() => void write('call')}>
                Log a call
              </Button>
              <Button busy={busy} disabled={!note.trim()} onClick={() => void write('note')}>
                Save note
              </Button>
            </div>
          </div>
        )}
        <ol className="mt-5 space-y-4 border-l border-(--s-line) pl-5">
          {story.map((s, i) => (
            <li key={i} className="relative">
              <span className="absolute top-[7px] -left-[24px] size-[7px] rounded-full bg-(--s-bar) ring-4 ring-white" aria-hidden />
              {s.title && <p className="text-[14px] leading-5">{s.title}</p>}
              {s.body && <p className="text-[15px] leading-6 whitespace-pre-wrap">{s.body}</p>}
              <p className="text-[13px] leading-5 text-(--s-mute)">
                {s.by ? `${s.by}, ${mid(ago(s.at))}` : ago(s.at)}
              </p>
            </li>
          ))}
        </ol>
      </div>

      {full.others.length > 0 && (
        <div className="mt-7">
          <H2>The same phone number also asked</H2>
          <ul className="mt-2">
            {full.others.map((o) => (
              <li key={o.id}>
                <Link to={`/admin/enquiries/${o.id}`} className="-mx-3 flex justify-between gap-4 rounded-[10px] px-3 py-2 text-[14px] hover:bg-(--s-raise)">
                  <span>
                    {nameOf(o)}
                    {o.unitId ? `, home ${o.unitId}` : ''}
                  </span>
                  <span className="text-(--s-mute)">
                    {stageName(o.stage)}, {mid(ago(o.createdAt))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-7 border-t border-(--s-line) pt-5 text-[13px] leading-5 text-(--s-mute)">
        <p>
          Agreed {mid(ago(full.consent.at))}: “{full.consent.text}”
        </p>
        {!e.erasedAt && can(me!.role, 'enquiries.erase') && (
          <button type="button" onClick={() => setErasing(true)} className="mt-2 cursor-pointer text-(--s-ink2) underline underline-offset-2 hover:text-(--s-ink)">
            Erase this person’s details
          </button>
        )}
      </div>
      {erasing && (
        <Erase
          e={e}
          onClose={(done) => {
            setErasing(false);
            if (done) {
              void load();
              onErased();
            }
          }}
        />
      )}
    </section>
  );
}

function Erase({ e, onClose }: { e: Enquiry; onClose: (done: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const go = async () => {
    setBusy(true);
    try {
      const { erased } = await post<{ erased: number }>(`/enquiries/${e.id}/erase`);
      say(`Details erased from ${plural(erased, 'enquiry', 'enquiries')}`);
      onClose(true);
    } catch (x) {
      setWrong(wordsOf(x));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Erase ${e.name}’s details`} onClose={() => onClose(false)}>
      <div className="space-y-4 text-[15px] leading-6 text-(--s-ink2)">
        <p>
          Their name, phone number and every note go for good{e.times > 1 ? `, from all ${e.times} enquiries with this number` : ''}. They go from the nightly backups too, but not from a copy or Excel file someone has downloaded. What stays is that someone asked, and how it ended. This cannot be undone.
        </p>
        <p>If you wrote their name on a home, as the buyer or the one it is held for, clear it there too.</p>
        <Wrong>{wrong}</Wrong>
        <div className="flex justify-end gap-2">
          <Button kind="bare" onClick={() => onClose(false)}>
            Keep them
          </Button>
          <Button kind="bad" busy={busy} onClick={() => void go()}>
            Erase for good
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
