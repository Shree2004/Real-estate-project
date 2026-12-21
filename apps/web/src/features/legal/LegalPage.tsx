import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useProject } from '../../data/useProject';

function Part({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 rounded-2xl border border-white/10 bg-white/[0.04] p-5 md:p-6">
      <h2 className="font-display text-[22px] leading-tight text-white">{title}</h2>
      <div className="mt-3 space-y-3 text-[13.5px] leading-relaxed text-white/75 [&_li]:pl-1 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">{children}</div>
    </section>
  );
}

/** Disclaimer, RERA registration and the privacy notice, in plain words. */
export function LegalPage() {
  const project = useProject();
  const { hash } = useLocation();
  const dev = project.branding.wordmark;
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return (
    <div className="h-full overflow-y-auto bg-ink-950 text-white">
      <div className="mx-auto max-w-[760px] px-5 pt-6 pb-16 md:pt-10">
        <Link to="/" className="inline-flex h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] pr-4 pl-3 text-[12.5px] text-white/85 transition-colors hover:text-brass-300">
          <span>←</span> Back to {project.name}
        </Link>
        <p className="mt-8 text-[10px] font-semibold tracking-[0.28em] text-brass-300 uppercase">Legal</p>
        <h1 className="mt-2 font-display text-[34px] leading-tight md:text-[42px]">Disclaimer &amp; privacy</h1>

        <div className="mt-8 space-y-4">
          {project.demo && (
            <section className="rounded-2xl border border-brass-300/30 bg-brass-400/[0.08] p-5 text-[13.5px] leading-relaxed text-white/85">
              <strong className="font-semibold text-white">This is a demonstration.</strong> {project.name}, its homes, prices, availability and RERA number are sample data
              made up to show how this site works. Nothing here is an offer for sale, and nothing you enter is sent or saved.
            </section>
          )}

          <Part id="rera" title="RERA registration">
            <p>
              {project.name} is registered
              {project.reraAuthority ? <> with the {project.reraAuthority}</> : null} under the Real Estate (Regulation and Development) Act, 2016, registration no.{' '}
              <span className="text-white">{project.reraNo}</span>.
              {project.reraUrl && (
                <>
                  {' '}
                  You can check the registration and the approved plans at{' '}
                  <a href={project.reraUrl} target="_blank" rel="noreferrer" className="text-brass-300 underline underline-offset-2">
                    {project.reraUrl.replace(/^https?:\/\//, '')}
                  </a>
                  .
                </>
              )}
            </p>
          </Part>

          <Part id="disclaimer" title="Disclaimer">
            <ul>
              <li>
                The tower images, floor plans, 3D homes and room walkthroughs are computer-generated artist&rsquo;s impressions. Furniture, décor, appliances, light
                fittings, landscaping and the views from the windows are shown for illustration and are not part of the offer unless the agreement for sale says so.
              </li>
              <li>
                Areas are carpet areas as defined in the RERA Act, 2016. Room sizes are approximate, measured wall to wall before finishes, and may vary slightly on site.
              </li>
              <li>
                Prices are indicative and may change without notice. GST, stamp duty, registration and other charges are extra unless stated. The agreement for sale
                is final.
              </li>
              <li>Availability is shown for guidance and is confirmed only at booking.</li>
              <li>Drive times are typical and depend on traffic.</li>
              <li>
                Nothing on this site is an offer, a contract or a promise. Please check every detail with {dev} and on the RERA website before you decide.
              </li>
            </ul>
          </Part>

          <Part id="privacy" title="Privacy notice">
            <p>
              This notice explains how {dev} uses the details you give when you ask to visit {project.name}, under the Digital Personal Data Protection Act, 2023.
            </p>
            <ul>
              <li>
                <span className="text-white">What we ask for:</span> your name, phone number and the day you&rsquo;d like to visit, and the home you were looking at, if
                any. Nothing else.
              </li>
              <li>
                <span className="text-white">Why:</span> only to call or message you to arrange your visit and to tell you about {project.name}. We use them only with your
                consent, which you give by ticking the box on the form.
              </li>
              <li>
                <span className="text-white">Calls and messages:</span> by consenting you agree we may call, text or WhatsApp you about your enquiry even if your number
                is on the Do Not Disturb (NCPR) register.
              </li>
              <li>
                <span className="text-white">Sharing:</span> we don&rsquo;t sell your details. We share them only with people who help us contact you (such as our
                sales team&rsquo;s phone and messaging providers), and only for that.
              </li>
              <li>
                <span className="text-white">How long:</span> only as long as your enquiry needs, after which we delete them, unless the law requires us to keep them
                longer.
              </li>
              <li>
                <span className="text-white">Your rights:</span> you can ask to see, correct or delete your details, withdraw your consent at any time (as easily as you
                gave it), or name someone to act for you. Contact us on{' '}
                <a href={`tel:${project.contact.phone.replace(/\s/g, '')}`} className="text-brass-300 underline underline-offset-2">
                  {project.contact.phone}
                </a>
                . If we don&rsquo;t resolve a complaint, you can approach the Data Protection Board of India.
              </li>
              <li>
                <span className="text-white">Cookies:</span> this site sets no cookies and uses no advertising or tracking tools.
              </li>
            </ul>
          </Part>

          <Part id="credits" title="Credits">
            <ul>
              <li>
                Textures, plants, the garden and the sky in the room views are from{' '}
                <a href="https://polyhaven.com" target="_blank" rel="noreferrer" className="text-brass-300 underline underline-offset-2">
                  Poly Haven
                </a>{' '}
                (CC0).
              </li>
              <li>Typefaces: Prata and Karla (SIL Open Font License).</li>
              <li>3D: three.js (MIT licence).</li>
            </ul>
          </Part>
        </div>

        <p className="mt-10 text-[11px] text-white/40">
          © {new Date().getFullYear()} {dev}. All rights reserved.
        </p>
      </div>
    </div>
  );
}
