import { useEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from '../theme/Icon';

/**
 * Material-3-Dialog (Basic dialog) auf Basis von <dialog>: Fokus bleibt im Dialog, Escape schließt.
 * Für Rückfragen, die eine laufende Sendung betreffen.
 */
export function Dialog({
  open,
  icon,
  headline,
  children,
  confirmLabel,
  cancelLabel = 'Abbrechen',
  tone = 'primary',
  onConfirm,
  onClose,
}: {
  open: boolean;
  icon?: IconName;
  headline: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="m3-dialog"
      onClose={onClose}
      onClick={(e) => {
        // Klick auf den abgedunkelten Hintergrund schließt
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="m3-dialog-body">
        {icon && <Icon name={icon} className="m3-dialog-icon" />}
        <h2 className={`m3-dialog-headline ${icon ? 'centered' : ''}`}>{headline}</h2>
        <div className="m3-dialog-text">{children}</div>
        <div className="m3-dialog-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${tone === 'danger' ? 'danger' : 'primary'}`}
            onClick={() => {
              onConfirm();
              onClose();
            }}
            autoFocus
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
