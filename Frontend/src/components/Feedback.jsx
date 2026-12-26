import { useEffect, useId, useRef } from 'react';

export function Skeleton({ label = 'Loading scans' }) {
  return <div className="dl-loading" role="status" aria-label={label}>
    <span className="dl-sr">{label}</span>
    <i /><i /><i />
  </div>;
}

export function Notice({ children, retry }) {
  return <div className="dl-notice" role="alert">
    <span>{children}</span>
    {retry && <button type="button" className="dl-b2" onClick={retry}>Retry</button>}
  </div>;
}

export function Dialog({ title, children, close, confirm, action, busy = false, danger = false }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return <dialog className="dl-dialog" ref={ref} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <form onSubmit={event => { event.preventDefault(); if (!busy) confirm(); }}>
      <h2 id={id}>{title}</h2>
      {children}
      <footer className="dl-acts">
        <button type="button" className="dl-b2" disabled={busy} onClick={close}>Cancel</button>
        <button className={danger ? 'dl-b1 danger' : 'dl-b1'} disabled={busy}>{busy ? 'Working…' : action}</button>
      </footer>
    </form>
  </dialog>;
}
