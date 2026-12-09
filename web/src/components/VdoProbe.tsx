import { useEffect, useRef } from 'react';
import { probeUrl } from '../../../shared/vdoNinja';

/** Ein unsichtbarer VDO.Ninja-Empfänger, der über die IFRAME-API meldet, ob der Stream ankommt. */
export function VdoProbe({ viewId, onChange }: { viewId: string; onChange: (id: string, c: boolean | null) => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    onChange(viewId, null);
    let connected = false;
    const set = (c: boolean) => {
      connected = c;
      onChange(viewId, c);
    };
    const onMessage = (e: MessageEvent) => {
      if (!ref.current || e.source !== ref.current.contentWindow) return;
      const d = e.data as Record<string, unknown> | null;
      if (!d || typeof d !== 'object') return;
      if (d.action === 'view-connection') set(!!d.value);
      else if (d.action === 'new-view-connection') set(true);
      else if (d.action === 'end-view-connection') set(false);
      else if ('stats' in d && !connected && d.stats && typeof d.stats === 'object') {
        // Antwort auf getStats: Statistik für den Stream heißt, die Verbindung steht
        if (Object.keys(d.stats as object).length > 0) set(true);
      }
    };
    window.addEventListener('message', onMessage);
    const poll = setInterval(() => {
      ref.current?.contentWindow?.postMessage({ getStats: true, streamID: viewId }, '*');
    }, 5000);
    return () => {
      window.removeEventListener('message', onMessage);
      clearInterval(poll);
    };
  }, [viewId, onChange]);
  return <iframe ref={ref} className="vdo-probe" src={probeUrl(viewId)} title={`Prüfung ${viewId}`} tabIndex={-1} />;
}
