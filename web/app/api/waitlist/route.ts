import { NextResponse } from 'next/server';

/**
 * The « Me prévenir » form's way to the API (`POST /waitlist`, migration 0093).
 *
 * Relayed by the site's own server rather than called from the browser: the
 * API only answers the origins it lists (CORS), and a call from a server is
 * not a cross-origin one — so the site needs no entry there, and the API's
 * address stays out of the page. The visitor's address is passed on so the
 * API's rate limit counts people, not this server.
 */
const API_URL = (process.env.SOUGOUBA_API_URL ?? 'https://sougouba-api.onrender.com').replace(/\/+$/, '');

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: 'Requête invalide' }, { status: 400 });
  }

  const forwardedFor = request.headers.get('x-forwarded-for') ?? request.headers.get('x-real-ip') ?? '';
  try {
    const response = await fetch(`${API_URL}/waitlist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept-Language': 'fr',
        ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ message: 'Service indisponible' }, { status: 502 });
  }
}
