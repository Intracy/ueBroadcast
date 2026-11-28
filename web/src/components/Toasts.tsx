import { useStore } from '../api';
import { Icon } from '../theme/Icon';

/** Rückmeldungen als Material-3-Snackbars. */
export function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="snackbars" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`snackbar ${t.kind}`}>
          {t.kind === 'error' && <Icon name="error" size={20} />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
