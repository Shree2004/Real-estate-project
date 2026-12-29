import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Sign } from '../../components/PageBar';
import { useProject, useSite } from '../../data/useProject';

function Part({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 border-t border-white/15 pt-6">
      <h2 className="font-display text-[24px] leading-8 text-white">{title}</h2>
      <div className="mt-3 space-y-3 text-[16px] leading-7 text-white/80 [&_li]:pl-1 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">{children}</div>
    </section>
  );
}

/** Disclaimer, RERA registration and the privacy notice, in plain words. */
export function LegalPage() {
  const project = useProject();
  const saves = useSite((s) => s.source !== 'none');
  const { hash } = useLocation();
  const dev = project.branding.wordmark;
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return (
    <div className="h-full overflow-y-auto bg-ink-950 text-white">
      <div className="mx-auto max-w-[760px] px-5 pt-6 pb-16 md:pt-10">
        <Link to="/" className="-ml-3 inline-flex h-10 items-center gap-2 rounded-[10px] px-3 text-[15px] text-white/85 transition-colors duration-150 hover:bg-white/8 hover:text-white">
          <Sign name="back" /> {project.name}
        </Link>
        <h1 className="mt-8 font-display text-[34px] leading-tight md:text-[42px]">Disclaimer &amp; privacy</h1>

        <div className="mt-6 space-y-10">
          {project.demo && (
            <section className="text-[16px] leading-7 text-white/80">
              <strong className="font-semibold text-white">This is a showcase, and {project.name} is imaginary.</strong> The building, its address, the map and the places round it,
              the homes, prices and availability are all made up to show how a site like this works. Any likeness to a real project or place is by chance. Nothing here is for sale. {saves ? 'What you enter on the Book a visit form is saved, as the privacy notice below explains.' : 'Nothing you enter is sent or saved.'}
            </section>
          )}

          <Part id="rera" title="RERA registration">
            {project.demo ? (
              <p>{project.name} doesn&rsquo;t exist, so it has no RERA registration and can&rsquo;t be booked or bought.</p>
            ) : (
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
            )}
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
                Nothing on this site is an offer, a contract or a promise.{!project.demo && <> Please check every detail with {dev} and on the RERA website before you decide.</>}
              </li>
            </ul>
          </Part>

          <Part id="privacy" title="Privacy notice">
            <p>
              This notice explains how {dev} uses the details you give when you ask to visit {project.name}, under the Digital Personal Data Protection Act, 2023.
            </p>
            <ul>
              <li>
                <span className="text-white">What we ask for:</span> your name, phone number and the day you&rsquo;d like to visit. With them we keep the page and the
                home you were looking at, if any, and what you agreed to and when. Nothing else.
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
                <span className="text-white">Cookies:</span> this site sets no cookies for visitors and uses no advertising or tracking tools. Your browser keeps a copy of the
                homes and prices, so that pages open quickly; it says nothing about you.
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
              <li>Typefaces: Newsreader and Albert Sans (SIL Open Font License).</li>
              <li>3D: three.js (MIT licence).</li>
            </ul>
          </Part>
        </div>

        <p className="mt-12 text-[13px] text-white/60">
          © {new Date().getFullYear()} {dev}. All rights reserved.
        </p>
      </div>
    </div>
  );
}
