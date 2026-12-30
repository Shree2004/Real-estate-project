import { Link } from 'react-router-dom';
import { useProject } from '../data/useProject';

const host = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/**
 * The line on the tower and floor pages (a home and its walkthrough go without, as asked): that the
 * project is imaginary or, once a real one is in, its RERA registration and the regulator's website
 * (RERA Act 2016, s. 11(2) asks for both on every advertisement); that the pictures are artist's
 * impressions; and a link to the full disclaimer and privacy notice.
 */
export function LegalLine({ className = 'text-(--s-mute)' }: { className?: string }) {
  const link = 'pointer-events-auto underline-offset-2 hover:text-white';
  const project = useProject();
  return (
    <p className={`flex flex-wrap gap-x-3 text-[12px] leading-4 ${className}`}>
      <span>{project.demo ? 'Imaginary project, for show only' : `RERA ${project.reraNo}`}</span>
      {!project.demo && project.reraUrl && (
        <a href={project.reraUrl} target="_blank" rel="noreferrer" className={`${link} hover:underline`}>
          {host(project.reraUrl)}
        </a>
      )}
      <span>Artist&rsquo;s impressions</span>
      <Link to="/legal" className={`${link} underline`}>
        Disclaimer &amp; privacy
      </Link>
    </p>
  );
}
