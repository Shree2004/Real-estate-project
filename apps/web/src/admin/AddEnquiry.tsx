import { useState } from 'react';
import { consentSaid, SOURCES, type Enquiry, type Source } from '@re/shared';
import { ApiError, post, wordsOf } from './api';
import { today } from './format';
import { say, useDesk } from './store';
import { Button, Check, Dialog, Field, Input, Select, TextArea, Wrong } from './ui';

const HOW = SOURCES.filter((s) => s.id !== 'site');

/** Someone who rang, walked in or was sent by a broker: written in by hand. */
export function AddEnquiry({ onClose }: { onClose: (added?: Enquiry) => void }) {
  const { details, me, homes } = useDesk();
  const [source, setSource] = useState<Source>('walkin');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ field?: string; text: string } | null>(null);
  const at = (field: string) => (wrong?.field === field ? wrong.text : undefined);
  const save = async (form: HTMLFormElement) => {
    const f = new FormData(form);
    const text = (k: string) => String(f.get(k) ?? '').trim();
    setBusy(true);
    setWrong(null);
    try {
      const e = await post<Enquiry>('/enquiries', {
        source,
        name: text('name'),
        phone: text('phone'),
        unitId: text('unitId').toUpperCase() || null,
        visitDay: text('visitDay') || null,
        note: text('note'),
        agreed: f.get('agreed') === 'on',
      });
      say(e.times > 1 ? `Added. This number has asked ${e.times} times` : 'Added, and with you');
      onClose(e);
    } catch (x) {
      setWrong({ text: wordsOf(x), field: x instanceof ApiError ? x.field : undefined });
      setBusy(false);
    }
  };
  return (
    <Dialog title="Add an enquiry" onClose={() => onClose()} wide>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save(e.currentTarget);
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" wrong={at('name')}>
            {(id) => <Input id={id} name="name" autoFocus maxLength={100} autoComplete="off" aria-invalid={!!at('name')} />}
          </Field>
          <Field label="Phone" wrong={at('phone')}>
            {(id) => <Input id={id} name="phone" type="tel" maxLength={20} autoComplete="off" aria-invalid={!!at('phone')} />}
          </Field>
          <Field label="How they came" wrong={at('source')}>
            {(id) => (
              <Select id={id} value={source} onChange={(e) => setSource(e.target.value as Source)}>
                {HOW.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Home they asked about" wrong={at('unitId')}>
            {(id) => (
              <>
                <Input id={id} name="unitId" placeholder="None in particular" list="add-homes" autoComplete="off" aria-invalid={!!at('unitId')} />
                <datalist id="add-homes">
                  {homes
                    .filter((h) => h.status === 'available')
                    .map((h) => (
                      <option key={h.id} value={h.id} />
                    ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label={source === 'walkin' ? 'Coming again on' : 'Visit booked for'} hint="Leave it empty if there is no day yet" wrong={at('visitDay')}>
            {(id) => <Input id={id} name="visitDay" type="date" min={today()} aria-invalid={!!at('visitDay')} />}
          </Field>
          <Field label="Note" wrong={at('note')}>
            {(id) => <TextArea id={id} name="note" rows={2} maxLength={4000} placeholder="What was said, what they are looking for" />}
          </Field>
        </div>
        <div className="mt-5 rounded-[12px] bg-(--s-raise) p-4">
          <Check name="agreed">They said yes to calls, texts and WhatsApp about {details!.name}</Check>
          <p className="mt-2 pl-7 text-[13px] leading-5 text-(--s-mute)">Kept with the enquiry: “{consentSaid(details!, me!.name)}”</p>
          {at('agreed') && (
            <div className="mt-2 pl-7">
              <Wrong>{at('agreed')}</Wrong>
            </div>
          )}
        </div>
        <div className="mt-3 empty:hidden">
          <Wrong>{wrong && !wrong.field ? wrong.text : ''}</Wrong>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button kind="bare" onClick={() => onClose()}>
            Cancel
          </Button>
          <Button type="submit" kind="act" busy={busy}>
            {busy ? 'Adding' : 'Add'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
