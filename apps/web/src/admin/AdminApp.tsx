import { Link } from 'react-router-dom';

/** Placeholder until Step 7 (admin panel). Loaded lazily at /admin. */
export default function AdminApp() {
  return (
    <div className="grid min-h-full place-items-center bg-ink-950 p-8">
      <div className="glass max-w-md rounded-2xl p-8">
        <p className="eyebrow">Admin</p>
        <h1 className="mt-2 font-display text-3xl">Admin panel</h1>
        <p className="mt-3 text-sm text-mist-300">
          Customers, projects, tower setup, floor plates, unit types, inventory and leads will live
          here (Step 7).
        </p>
        <Link to="/" className="mt-6 inline-block text-sm text-brass-400 hover:text-brass-300">
          ← Back to the site
        </Link>
      </div>
    </div>
  );
}
