'use client';

import { Info, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils/cn';
import { Icon } from './Icon';

/** How long the backend can stay silent before we assume it is cold-starting. */
const COLD_START_THRESHOLD_MS = 2500;
/** Delay between health probes while waiting for the backend to wake. */
const RETRY_INTERVAL_MS = 3000;

type Status = 'probing' | 'waking' | 'awake' | 'dismissed';

async function probeBackend(signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch('/api/backend-status', { cache: 'no-store', signal });
    if (!response.ok) return false;
    const body = (await response.json()) as { awake?: boolean };
    return body.awake === true;
  } catch {
    return false;
  }
}

/**
 * Free hosting tiers (e.g. Render free web services) spin the API down when
 * idle, so the first request after a cold period can take ~1 minute. This
 * banner watches the health endpoint and only surfaces while the backend is
 * actually waking, then quietly disappears once it responds (or the user
 * dismisses it).
 */
export function BackendWakeBanner() {
  const [status, setStatus] = useState<Status>('probing');
  // Polling reads the latest status synchronously so a dismiss stops it.
  const statusRef = useRef<Status>('probing');

  const setStatusBoth = (next: Status) => {
    statusRef.current = next;
    setStatus(next);
  };

  useEffect(() => {
    const controller = new AbortController();

    // If the first probe has not resolved quickly, assume a cold start and
    // show the banner so the user knows to wait rather than abandon the page.
    const coldStartTimer = setTimeout(() => {
      if (statusRef.current === 'probing') {
        setStatusBoth('waking');
      }
    }, COLD_START_THRESHOLD_MS);

    const isStopped = () => statusRef.current === 'awake' || statusRef.current === 'dismissed';

    const poll = async () => {
      while (!isStopped()) {
        const ok = await probeBackend(controller.signal);
        if (isStopped()) return;

        if (ok) {
          setStatusBoth('awake');
          return;
        }

        if (statusRef.current === 'probing') {
          setStatusBoth('waking');
        }
        await new Promise((resolve) => setTimeout(resolve, RETRY_INTERVAL_MS));
      }
    };

    void poll();

    return () => {
      controller.abort();
      clearTimeout(coldStartTimer);
    };
  }, []);

  if (status !== 'waking') {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'fixed inset-x-0 top-0 z-50 flex justify-center px-4 pt-4',
        'pointer-events-none animate-in fade-in slide-in-from-top-2 duration-300',
      )}
    >
      <div
        className={cn(
          'pointer-events-auto flex max-w-xl items-start gap-3 rounded-(--radius-sm) px-4 py-3 shadow-lg',
          'border border-state-info-border bg-state-info-bg text-state-info-fg',
        )}
      >
        <Icon as={Info} size="sm" className="mt-0.5" />
        <p className="text-sm leading-snug">
          This site runs on free hosting, so the backend may take up to a minute to wake up after
          being idle. If something looks slow or empty, please hang on a moment and it will load.
        </p>
        <button
          type="button"
          onClick={() => setStatusBoth('dismissed')}
          aria-label="Dismiss"
          className="-mr-1 rounded-(--radius-xs) p-1 transition-colors hover:bg-black/5 dark:hover:bg-white/10"
        >
          <Icon as={X} size="sm" />
        </button>
      </div>
    </div>
  );
}
