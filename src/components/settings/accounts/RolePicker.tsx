import { useRef, useState, type ReactElement } from 'react';
import { accountName } from '../../../lib/ai/accounts';
import type { AiAccount } from '../../../lib/ai/client';
import { roleNames } from '../../../lib/home/roles';
import { Plus, X } from '../../../lib/icons/ui';
import { useFeedSelector } from '../../../stores/FeedContext';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { ListPicker, type PickOption } from '../../ui/ListPicker';
import { Popover } from '../../ui/Popover';

/** As long as Rust keeps (ai_accounts.rs ROLE_MAX): a heading on the Home, not a sentence. */
const ROLE_MAX = 24;
/** ids of the rows that are not a role; a role's id is `=` and its text. */
const NEW = 'new';
const NONE = 'none';

/** What the account is for (Work, Personal, or the person's own word): the Home groups its rows by it. */
export function RolePicker({ account, onPick }: { account: AiAccount; onPick(role: string | null): void }): ReactElement {
  const roles = roleNames(useFeedSelector((s) => s.accounts));
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const anchor = useRef<HTMLSpanElement>(null);
  const close = (refocus: boolean) => {
    setPicking(false);
    setQuery('');
    if (refocus) anchor.current?.querySelector('button')?.focus();
  };
  const typed = query.trim().replace(/\s+/g, ' ').slice(0, ROLE_MAX).trimEnd();
  const has = (role: string) => role.toLowerCase().includes(typed.toLowerCase());
  const options: PickOption[] = [
    ...roles.filter(has).map((r) => ({ id: `=${r}`, content: <Badge pill>{r}</Badge>, current: r === account.role })),
    ...(typed && !roles.some((r) => r.toLowerCase() === typed.toLowerCase()) ? [{ id: NEW, separated: true, content: <><Plus size={14} aria-hidden="true" /> Use <Badge pill>{typed}</Badge></> }] : []),
    ...(account.role && !typed ? [{ id: NONE, separated: true, content: <><X size={14} aria-hidden="true" /> No role</> }] : []),
  ];
  return (
    <span className="prop-anchor" ref={anchor}>
      <Button variant="ghost" size="sm" aria-label={`Role of ${accountName(account)}: ${account.role ?? 'none'}`} aria-haspopup="dialog" aria-expanded={picking}
        onClick={() => (picking ? close(true) : setPicking(true))}>
        {account.role ? <Badge pill>{account.role}</Badge> : 'Add a role'}
      </Button>
      {picking ? (
        <Popover label="Role" align="end" onClose={close}>
          <ListPicker label="Role" placeholder="Choose or type a role…" query={query} onQuery={setQuery} options={options} empty=""
            onPick={(id) => { close(true); onPick(id === NONE ? null : id === NEW ? typed : id.slice(1)); }} />
        </Popover>
      ) : null}
    </span>
  );
}
