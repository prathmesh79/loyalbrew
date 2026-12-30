import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState,
  type FormEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { api } from '../api/client';

export const Logo = ({ to = '/' }: { to?: string }) => (
  <Link to={to} className="logo">
    <img src="/favicon.svg" alt="" />
    LoyalBrew
  </Link>
);

/* ---------- toasts ---------- */
type Toast = { id: number; text: string; error: boolean };
const ToastContext = createContext<(text: string, error?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, error = false) => {
    const id = Date.now() + Math.random();
    setItems((list) => [...list.slice(-3), { id, text, error }]);
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 4500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div key={t.id} className={`toast ${t.error ? 'error' : ''}`} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }}>
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

/** Mutation that reports failures, optionally confirms success and refreshes queries. */
export function useAction<V = void, R = any>(
  fn: (vars: V) => Promise<R>,
  options: { success?: string; refresh?: string[]; onSuccess?: (data: R, vars: V) => void } = {},
) {
  const toast = useToast();
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data: R, vars: V) => {
      if (options.success) toast(options.success);
      for (const key of options.refresh ?? []) void client.invalidateQueries({ queryKey: [key] });
      options.onSuccess?.(data, vars);
    },
    onError: (e: Error) => toast(e.message, true),
  });
}

export const useApi = <T = any,>(key: unknown[], path: string, extra: { refetchInterval?: number; refetchIntervalInBackground?: boolean; enabled?: boolean } = {}) =>
  useQuery<T>({ queryKey: [...key, path], queryFn: () => api<T>(path), ...extra });

/* ---------- states ---------- */
export const Skeleton = ({ rows = 4, height = 44 }: { rows?: number; height?: number }) => (
  <div className="stack" aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" style={{ height }} />)}
  </div>
);
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="empty">
    <h3>{title}</h3>
    {children}
  </div>
);
export const Failed = ({ error, retry }: { error: Error; retry?: () => void }) => (
  <div className="empty" role="alert">
    <h3>Could not load this</h3>
    <p>{error.message}</p>
    {retry && <button className="btn ghost" onClick={retry}>Try again</button>}
  </div>
);
export function Load<T>({ query, children, rows }: { query: { data?: T; error: Error | null; isPending: boolean; refetch: () => unknown }; children: (data: T) => ReactNode; rows?: number }) {
  if (query.isPending) return <Skeleton rows={rows} />;
  if (query.error || query.data === undefined) return <Failed error={query.error ?? new Error('No data')} retry={() => void query.refetch()} />;
  return <>{children(query.data)}</>;
}

/* ---------- forms ---------- */
type Base = { label: string; hint?: string; className?: string };
function Wrap({ label, hint, className, id, children }: Base & { id: string; children: ReactNode }) {
  return (
    <div className={`field ${className ?? ''}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
export function Input({ label, hint, className, ...props }: Base & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return <Wrap {...{ label, hint, className, id }}><input id={id} className="input" {...props} /></Wrap>;
}
export function Select({ label, hint, className, children, ...props }: Base & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return <Wrap {...{ label, hint, className, id }}><select id={id} className="input" {...props}>{children}</select></Wrap>;
}
export function Textarea({ label, hint, className, ...props }: Base & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return <Wrap {...{ label, hint, className, id }}><textarea id={id} className="input" {...props} /></Wrap>;
}
export const Check = ({ label, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) => (
  <label className="check"><input type="checkbox" {...props} /> <span>{label}</span></label>
);

/** Reads named form controls into an object. */
export const formValues = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
};

export function ImageUpload({ label, value, onChange }: { label: string; value: string; onChange: (url: string) => void }) {
  const id = useId();
  const upload = useAction(async (file: File) => {
    const body = new FormData();
    body.append('image', file);
    return api<{ url: string }>('/cafe/uploads', { method: 'POST', body });
  }, { onSuccess: (d) => onChange(d.url) });
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="upload">
        {value ? <img src={value} alt="Current upload" /> : <span className="upload-empty">No image</span>}
        <div className="grow">
          <input id={id} type="file" accept="image/jpeg,image/png,image/webp" disabled={upload.isPending}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); }} />
          <span className="hint">{upload.isPending ? 'Uploading…' : 'JPG, PNG or WebP, up to 3 MB'}</span>
          {value && <button type="button" className="btn ghost sm" onClick={() => onChange('')}>Remove image</button>}
        </div>
      </div>
    </div>
  );
}

/* ---------- modal ---------- */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab' || !ref.current) return;
      const items = ref.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select, textarea, a[href]');
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); previous?.focus(); };
  }, []);
  return createPortal(
    <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div ref={ref} tabIndex={-1} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}
        initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.25 }}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        {children}
      </motion.div>
    </motion.div>,
    document.body,
  );
}

/** Content that appears only on paper, plus the page size for it. */
export function PrintPortal({ children, size }: { children: ReactNode; size: string }) {
  return createPortal(
    <div className="print-root">
      <style>{`@media print { @page { size: ${size}; margin: 0; } }`}</style>
      {children}
    </div>,
    document.body,
  );
}
