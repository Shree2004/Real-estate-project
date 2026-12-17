import { Link } from 'react-router-dom';

/** Placeholder until Step 7 (admin panel). Loaded lazily at /admin. */
export default function AdminApp() {
  return (
    <div className="grid min-h-full place-items-center bg-ink-950 p-8">
      <div className="glass max-w-md p-9">
        <p className="eyebrow">Admin</p>
        <h1 className="mt-3 font-display text-3xl font-light">Admin panel</h1>
        <p className="mt-3 text-sm text-mist-300">
          Customers, projects, tower setup, floor plates, unit types, inventory and leads will live
          here (Step 7).
        </p>
        <Link to="/" className="link-rule mt-8 flex-row-reverse">
          Back to the site
        </Link>
      </div>
    </div>
  );
}
