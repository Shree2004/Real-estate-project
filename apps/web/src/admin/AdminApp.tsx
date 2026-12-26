import { Link } from 'react-router-dom';
import { QUIET } from '../components/controls';

/** Placeholder until Step 7 (admin panel). Loaded lazily at /admin. */
export default function AdminApp() {
  return (
    <div className="grid min-h-full place-items-center bg-ink-950 p-8">
      <div className="sheet max-w-md rounded-[20px] p-8">
        <h1 className="font-display text-[28px] leading-9">Admin panel</h1>
        <p className="mt-3 text-[15px] leading-6 text-(--s-ink2)">Floors, homes, prices, availability and enquiries will be kept here</p>
        <Link to="/" className={`${QUIET} mt-6 bg-(--s-raise)`}>
          Back to the site
        </Link>
      </div>
    </div>
  );
}
