import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BUSINESS_STATUSES, type BusinessDto, type BusinessInput, type BusinessStatus } from '@org/shared';
import { api, useApiMutation } from '../api';
import { ErrorText } from '../components/common';
import { Icon } from '../components/Sidebar';

type Field = 'name' | 'ownerName' | 'phone' | 'email' | 'notesBefore' | 'notesAfter';
type Filter = 'all' | BusinessStatus;

export const BUSINESS_STATUS_LABELS: Record<BusinessStatus, string> = {
  new: 'חדש',
  talked: 'דיברו',
  not_talked: 'לא דיברו',
  not_interested: 'לא מעוניינים',
  call_back: 'לחזור',
};
/** Order of the filter buttons and of the status list. */
const STATUS_ORDER: BusinessStatus[] = ['new', 'talked', 'not_talked', 'call_back', 'not_interested'];
if (STATUS_ORDER.length !== BUSINESS_STATUSES.length) throw new Error('business statuses');
const KEYS = [['businesses']];

/**
 * Businesses, written straight into a table: status, name, owner, phone, e-mail, notes before the talk
 * and what came out of it. Every cell saves when you leave it.
 */
export function BusinessesPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['businesses'], queryFn: () => api<BusinessDto[]>('GET', '/api/businesses') });
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [focusId, setFocusId] = useState<string | null>(null);

  const setRow = (b: BusinessDto) => qc.setQueryData<BusinessDto[]>(['businesses'], (old) => (old ?? []).map((x) => (x.id === b.id ? b : x)));
  const add = useApiMutation(() => api<BusinessDto>('POST', '/api/businesses', {}), KEYS);
  const save = useApiMutation(({ id, patch }: { id: string; patch: Partial<BusinessInput> }) => api<BusinessDto>('PATCH', `/api/businesses/${id}`, patch), []);
  const remove = useApiMutation((id: string) => api('DELETE', `/api/businesses/${id}`), KEYS);

  const update = (b: BusinessDto, patch: Partial<BusinessInput>) => {
    setRow({ ...b, ...patch }); // show it at once
    save.mutate({ id: b.id, patch }, { onSuccess: setRow, onError: () => qc.invalidateQueries({ queryKey: ['businesses'] }) });
  };
  const addNew = () => {
    setFilter('all');
    setQ('');
    add.mutate(undefined, { onSuccess: (b) => setFocusId(b.id) });
  };

  const all = list.data ?? [];
  const count = (s: BusinessStatus) => all.filter((b) => b.status === s).length;
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    const digits = term.replace(/\D/g, '');
    return all.filter(
      (b) =>
        (filter === 'all' || b.status === filter) &&
        (!term ||
          [b.name, b.ownerName, b.email, b.notesBefore, b.notesAfter].some((v) => v.toLowerCase().includes(term)) ||
          (digits !== '' && b.phone.replace(/\D/g, '').includes(digits))),
    );
  }, [all, filter, q]);

  return (
    <section className="biz-page">
      <div className="inst-bar">
        <button type="button" className="calls-new" onClick={addNew} disabled={add.isPending}>
          <Icon name="add" size={20} /> עסק חדש
        </button>
        <div className="segmented biz-filters" role="tablist" aria-label="סינון לפי סטטוס">
          {(['all', ...STATUS_ORDER] as Filter[]).map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
              {f !== 'all' && <span className={`biz-dot st-${f}`} aria-hidden="true" />}
              {f === 'all' ? 'הכול' : BUSINESS_STATUS_LABELS[f]} ({f === 'all' ? all.length : count(f)})
            </button>
          ))}
        </div>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="חיפוש לפי שם, בעל העסק, טלפון, מייל או הערה" aria-label="חיפוש" />
      </div>

      <ErrorText error={list.error ?? add.error ?? save.error ?? remove.error} />
      {list.isLoading && <p className="muted">טוען…</p>}
      {list.data && all.length === 0 && (
        <div className="empty-hint">
          <p>עוד אין עסקים ברשימה.</p>
          <p className="muted small">לחצו "עסק חדש" וכתבו ישר בטבלה. כל שינוי נשמר לבד.</p>
        </div>
      )}
      {all.length > 0 && shown.length === 0 && <p className="muted">אין עסקים שמתאימים לחיפוש.</p>}

      {shown.length > 0 && (
        <div className="pt-wrap">
          <table className="pt-table biz-table">
            <thead>
              <tr>
                <th className="biz-status-h">סטטוס</th>
                <th>שם העסק</th>
                <th>שם בעל העסק</th>
                <th>טלפון</th>
                <th>מייל</th>
                <th>הערות לפני</th>
                <th>מה יצא?</th>
                <th aria-label="מחיקה" />
              </tr>
            </thead>
            <tbody>
              {shown.map((b) => (
                <tr key={b.id} className={`row-st-${b.status}`}>
                  <td className="biz-status">
                    <select
                      className={`biz-status-select st-${b.status}`}
                      value={b.status}
                      onChange={(e) => update(b, { status: e.target.value as BusinessStatus })}
                      aria-label={`סטטוס של ${b.name || 'העסק'}`}
                    >
                      {STATUS_ORDER.map((s) => (
                        <option key={s} value={s}>
                          {BUSINESS_STATUS_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <Cell b={b} field="name" placeholder="שם העסק" onSave={update} autoFocus={focusId === b.id} />
                  <Cell b={b} field="ownerName" placeholder="שם בעל העסק" onSave={update} />
                  <Cell b={b} field="phone" placeholder="טלפון" onSave={update} ltr type="tel" />
                  <Cell b={b} field="email" placeholder="מייל" onSave={update} ltr type="email" />
                  <Cell b={b} field="notesBefore" placeholder="מה לדעת לפני" onSave={update} multiline />
                  <Cell b={b} field="notesAfter" placeholder="מה יצא?" onSave={update} multiline />
                  <td className="biz-del">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`מחיקת ${b.name || 'העסק'}`}
                      title="מחיקה"
                      onClick={() => window.confirm(`למחוק את "${b.name || 'העסק'}" מהרשימה?`) && remove.mutate(b.id)}
                    >
                      <Icon name="trash" size={18} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {all.length > 0 && <p className="muted small biz-hint">כותבים ישר בטבלה. כל תא נשמר כשיוצאים ממנו.</p>}
    </section>
  );
}

/** One editable cell: keeps what you type and saves it when you leave the cell. */
function Cell({
  b,
  field,
  placeholder,
  onSave,
  multiline,
  ltr,
  type = 'text',
  autoFocus,
}: {
  b: BusinessDto;
  field: Field;
  placeholder: string;
  onSave: (b: BusinessDto, patch: Partial<BusinessInput>) => void;
  multiline?: boolean;
  ltr?: boolean;
  type?: string;
  autoFocus?: boolean;
}) {
  const value = b[field];
  const [draft, setDraft] = useState(value);
  const editing = useRef(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!editing.current) setDraft(value);
  }, [value]);
  // Notes grow with their text.
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [draft]);
  const commit = () => {
    editing.current = false;
    const next = field === 'notesBefore' || field === 'notesAfter' ? draft : draft.trim();
    if (next !== value) onSave(b, { [field]: next });
  };
  const common = {
    value: draft,
    placeholder,
    'aria-label': placeholder,
    dir: ltr ? 'ltr' : undefined,
    autoFocus,
    onFocus: () => (editing.current = true),
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: commit,
  };
  return (
    <td className={`biz-cell biz-${field}`}>
      {multiline ? (
        <textarea ref={ref} rows={1} {...common} />
      ) : (
        <input type={type} {...common} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      )}
    </td>
  );
}
