/**
 * A local back office against the deployed API, for development only.
 *
 * The API accepts browser calls from the sites in its `CORS_ALLOWED_ORIGINS`,
 * which a laptop's `localhost:4320` is not. With `API_PROXY_TARGET` set, this
 * dev server relays `/api-proxy/*` to that API itself, so the browser only
 * ever talks to `localhost`:
 *
 *   API_PROXY_TARGET=https://sougouba-api.onrender.com \
 *   NEXT_PUBLIC_API_URL=http://localhost:4320/api-proxy npm run dev
 *
 * Unset — always, on Vercel — there is no relay at all.
 */
const proxyTarget = process.env.API_PROXY_TARGET?.replace(/\/+$/, '');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  ...(proxyTarget
    ? {
        async rewrites() {
          return [{ source: '/api-proxy/:path*', destination: `${proxyTarget}/:path*` }];
        },
      }
    : {}),
};
export default nextConfig;
