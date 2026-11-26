/**
 * KRAUSE Gallery — permalink redirector.
 *
 * Purpose: give out gallery share links on an address that never has to
 * change, even if the app's hosting provider or domain changes later.
 * This Worker only knows ONE thing — "where does the app currently live"
 * (the CURRENT_BASE_URL variable) — and redirects every permalink request
 * there. Moving hosts/domains later means updating that one variable in
 * the Cloudflare dashboard; every permalink already handed out keeps
 * working unchanged.
 *
 * URL shape:  https://<your-worker>.workers.dev/g/<token>
 *   -> 302 redirect to  <CURRENT_BASE_URL>/g/<token>
 *   (the app's own share-link path, which also serves that gallery's
 *   link-preview tags -- older app versions only understood
 *   /#gallery/<token>, which still works there too)
 *
 * Setup: see public/docs/permalink-setup.html in the main repo (also
 * reachable at /docs/permalink-setup.html on the running app) for the
 * click-by-click Cloudflare dashboard steps.
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/g\/([A-Za-z0-9-]+)\/?$/);

    if (!match) {
      return new Response(
        'KRAUSE Gallery Permalink-Dienst.\n\nNutzung: /g/<token>\n\nSiehe public/docs/permalink-setup.html im Repo für die Einrichtung.',
        { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
      );
    }

    const base = (env.CURRENT_BASE_URL || '').trim().replace(/\/+$/, '');
    if (!base) {
      return new Response(
        'CURRENT_BASE_URL ist nicht konfiguriert. Im Cloudflare-Dashboard unter\n' +
          'Workers & Pages -> dieser Worker -> Settings -> Variables setzen\n' +
          '(z. B. https://deine-domain.de).',
        { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
      );
    }

    const token = match[1];
    const target = `${base}/g/${token}`;

    // 302 (temporary), not 301: the target changes whenever the app moves,
    // and a 301 risks being cached by browsers past the point it's stale.
    return Response.redirect(target, 302);
  },
};
