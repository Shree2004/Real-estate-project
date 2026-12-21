import { Link } from 'react-router-dom';
import { useProject } from '../data/useProject';

const host = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/**
 * The line every page carries: the RERA registration and the regulator's website (RERA Act 2016,
 * s. 11(2) asks for both on every advertisement), that the pictures are artist's impressions,
 * and a link to the full disclaimer and privacy notice.
 */
export function LegalLine({ className = '' }: { className?: string }) {
  const project = useProject();
  return (
    <p className={`text-[9.5px] leading-relaxed text-white/50 ${className}`}>
      RERA {project.reraNo}
      {project.reraUrl && (
        <>
          {' · '}
          <a href={project.reraUrl} target="_blank" rel="noreferrer" className="pointer-events-auto underline-offset-2 hover:text-white hover:underline">
            {host(project.reraUrl)}
          </a>
        </>
      )}
      {" · Artist's impressions · "}
      <Link to="/legal" className="pointer-events-auto underline underline-offset-2 hover:text-white">
        Disclaimer &amp; privacy
      </Link>
    </p>
  );
}

/** Under the furnished views: what the pictures show is not what is sold. */
export function IllustrationNote({ className = '' }: { className?: string }) {
  return (
    <p className={`text-[10px] leading-relaxed text-white/50 ${className}`}>
      Computer-generated views. Furniture, décor and the view outside are for illustration only and are not part of the offer. Room sizes are approximate.
    </p>
  );
}
