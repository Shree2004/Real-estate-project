import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import limits from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { demand, Refusal, who, type Tools } from './core';
import { alertRoutes } from './routes/alerts';
import { copyRoutes } from './routes/copies';
import { enquiryRoutes } from './routes/enquiries';
import { homeRoutes } from './routes/homes';
import { COOKIE, loginRoutes, session } from './routes/login';
import { publicRoutes } from './routes/public';
import { settingsRoutes } from './routes/settings';

export interface Options extends Tools {
  /** Behind a host's proxy: take the visitor's address from it. */
  proxy?: boolean;
  /** The site's address, where it isn't the API's own. */
  site?: string;
  /** Off for the tests, which send hundreds of requests at once. */
  limit?: boolean;
  /** Told of each route as it is added. */
  onRoute?: (method: string, url: string, open: boolean) => void;
}

export async function buildApp(o: Options): Promise<FastifyInstance> {
  const app = Fastify({
    // The host's own proxy is the first hop back; anything further is only what the visitor claims.
    trustProxy: o.proxy ? (_address: string, hop: number) => hop < 1 : false,
    bodyLimit: 1024 * 1024,
    logger: false,
  });
  app.decorateRequest('me', null);
  if (o.onRoute) app.addHook('onRoute', (r) => [r.method].flat().forEach((m) => o.onRoute!(m, r.url, !!r.config?.open)));
  await app.register(helmet);
  await app.register(cookie);
  // Only JSON: a form on another site can't send that.
  app.removeContentTypeParser('text/plain');
  if (o.limit !== false)
    await app.register(limits, { max: 600, timeWindow: '1 minute', errorResponseBuilder: () => new Refusal(429, 'Too many tries. Please wait a few minutes', 'slow') });

  app.setErrorHandler((e: Error & { statusCode?: number; code?: string }, req, reply) => {
    if (e instanceof Refusal) return reply.status(e.status).send({ error: e.message, code: e.code, ...e.extra });
    if (e.statusCode && e.statusCode < 500) return reply.status(e.statusCode).send({ error: 'That request could not be read' });
    // Postgres can't keep it: a character that isn't one, as some copied text has.
    if (/^22[0-9A-Z]{3}$/.test(e.code ?? '')) return reply.status(400).send({ error: 'Something in there can’t be saved. If you pasted it, please type it instead', code: 'invalid' });
    // The address without its query, and no body: nothing personal goes into the logs.
    console.error(`${req.method} ${req.routeOptions.url ?? 'unknown'} failed:`, e.message, e.stack?.split('\n')[1]?.trim() ?? '');
    return reply.status(500).send({ error: 'Something went wrong on our side. Please try again' });
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: 'Not found' }));

  const site = o.site && URL.parse(o.site)?.host;
  app.addHook('onRequest', async (req) => {
    // A change may only come from the site itself, not from a page elsewhere.
    const from = req.headers.origin;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && from && ![req.host, site].includes(URL.parse(from)?.host)) throw new Refusal(403, 'This request came from another site');
  });

  await app.register(async (site) => publicRoutes(site, o), { prefix: '/api/public' });
  await app.register(
    async (admin) => {
      admin.addHook('onRequest', async (req, reply) => {
        reply.header('cache-control', 'no-store');
        const token = req.cookies[COOKIE];
        req.me = token ? await session(o.db, token, o.now()) : null;
        const { open, early, may } = req.routeOptions.config;
        if (open) return;
        const me = who(req);
        if (!early && me.role === 'owner' && !me.code) throw new Refusal(403, 'Please set up the code app first', 'setup-code');
        if (may) demand(me, may);
      });
      // Before the person hears that it is saved, so that the next look at the site shows it.
      admin.addHook('onSend', async (req, reply) => {
        if (req.routeOptions.config.shown && reply.statusCode < 300) await o.changed?.();
      });
      loginRoutes(admin, o);
      homeRoutes(admin, o);
      enquiryRoutes(admin, o);
      settingsRoutes(admin, o);
      alertRoutes(admin, o);
      copyRoutes(admin, o);
    },
    { prefix: '/api/admin' },
  );
  return app;
}
