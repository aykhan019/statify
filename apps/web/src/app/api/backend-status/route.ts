import { NextResponse } from 'next/server';
import { getApiBaseUrl } from '@/lib/config';

export const dynamic = 'force-dynamic';

/** Per-probe timeout so a hung backend never blocks the response. */
const PROBE_TIMEOUT_MS = 8000;

/**
 * Same-origin probe for the backend's health endpoint. The browser cannot
 * reliably hit the API's /healthz directly (cross-origin requests depend on
 * CORS allow-listing), so the banner asks this route instead and we forward
 * the check server-side where CORS does not apply.
 */
export async function GET(): Promise<NextResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);

  try {
    const response = await fetch(new URL('/healthz', getApiBaseUrl()), {
      cache: 'no-store',
      signal: controller.signal,
    });
    return NextResponse.json({ awake: response.ok });
  } catch {
    return NextResponse.json({ awake: false });
  } finally {
    clearTimeout(timer);
  }
}
