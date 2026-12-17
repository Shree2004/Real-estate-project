import { aravaliCrest, type Project } from '@re/shared';

/**
 * Returns the project for the current site.
 * Step 8 replaces this with: slug from the subdomain → GET /public/projects/:slug.
 */
export function useProject(): Project {
  return aravaliCrest;
}
