import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AccessRequestDto, ApproveAccessInput } from '@org/shared';
import { api, useApiMutation } from '../api';
import { chatDayLabel, clockTime, roleHint, roleLabel } from '../he';
import { ErrorText } from './common';

type Role = ApproveAccessInput['role'];
const ROLES: Role[] = ['member', 'guest', 'manager'];

/** Pending access requests – shared by the people page and the side menu's counter. */
export const useAccessRequests = (enabled = true) =>
  useQuery({
    queryKey: ['access-requests'],
    queryFn: () => api<AccessRequestDto[]>('GET', '/api/access-requests'),
    enabled,
    refetchInterval: 60_000,
  });

const KEYS = [['access-requests'], ['people']];

/** People who tried to sign in without being on the list: approve with an access level, or reject. */
export function AccessRequests() {
  const list = useAccessRequests();
  const approve = useApiMutation(({ id, ...body }: { id: string } & ApproveAccessInput) => api('POST', `/api/access-requests/${id}/approve`, body), KEYS);
  const reject = useApiMutation((id: string) => api('POST', `/api/access-requests/${id}/reject`), KEYS);
  const items = list.data ?? [];
  if (items.length === 0) return null;
  return (
    <div className="card access-requests" id="requests">
      <h2>
        בקשות גישה <span className="side-badge">{items.length}</span>
      </h2>
      <p className="muted small">האנשים האלה ניסו להיכנס לאתר עם Google ועוד לא ברשימה. אשרו ובחרו סוג גישה, או דחו.</p>
      <ul className="plain">
        {items.map((r) => (
          <RequestRow
            key={r.id}
            r={r}
            busy={approve.isPending || reject.isPending}
            onApprove={(role, displayName) => approve.mutate({ id: r.id, role, displayName })}
            onReject={() => window.confirm(`לדחות את הבקשה של ${r.name}? הוא לא יוכל להיכנס, וגם לא יוכל לבקש שוב.`) && reject.mutate(r.id)}
          />
        ))}
      </ul>
      <ErrorText error={approve.error ?? reject.error} />
    </div>
  );
}

function RequestRow({
  r,
  busy,
  onApprove,
  onReject,
}: {
  r: AccessRequestDto;
  busy: boolean;
  onApprove: (role: Role, displayName: string) => void;
  onReject: () => void;
}) {
  const [role, setRole] = useState<Role>('member');
  const [name, setName] = useState(r.name);
  return (
    <li className="access-row">
      <div className="access-who">
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="שם" maxLength={100} className="access-name" />
        <span dir="ltr" className="muted small">
          {r.email}
        </span>
        <span className="muted small">
          ביקש/ה {chatDayLabel(r.lastAttemptAt)} ב-{clockTime(r.lastAttemptAt)}
          {r.attempts > 1 && ` · ניסה/תה ${r.attempts} פעמים`}
        </span>
      </div>
      <label className="access-role">
        סוג גישה
        <select value={role} onChange={(e) => setRole(e.target.value as Role)} title={roleHint(role)}>
          {ROLES.map((x) => (
            <option key={x} value={x}>
              {roleLabel(x)}
            </option>
          ))}
        </select>
      </label>
      <div className="access-actions">
        <button type="button" disabled={busy || !name.trim()} onClick={() => onApprove(role, name.trim())}>
          אישור
        </button>
        <button type="button" className="secondary danger-text" disabled={busy} onClick={onReject}>
          דחייה
        </button>
      </div>
    </li>
  );
}
