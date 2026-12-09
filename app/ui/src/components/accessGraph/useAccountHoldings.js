import { useMemo, useState } from 'react';
import { useFetch } from '@ui/hooks/useFetch';
import { holdingsUrl, holdingsSummary, cardFilter, ALL_HOLDINGS } from './accessGraphHoldings';

/**
 * What the account at the centre holds, for the side panel's summary and the
 * list under the graph. Off (on: false) for anything but an account. The
 * list's filter is the reader's choice, except while a stacked card on the
 * account itself is selected: then it is what that card stands for (fromCard).
 */
export function useAccountHoldings({ focus, authFetch, card, graphFocus }) {
  const on = focus.kind === 'principal';
  const fetched = useFetch(on ? holdingsUrl(focus.id) : null, { authFetch, enabled: on });
  // Only a real answer counts: anything without a holdings list is no list.
  const data = Array.isArray(fetched.data?.holdings) ? fetched.data : null;
  const { error } = fetched;
  const [chosen, setChosen] = useState({ id: focus.id, filter: ALL_HOLDINGS });
  const own = chosen.id === focus.id ? chosen.filter : ALL_HOLDINGS;
  const fromCardFilter = on ? cardFilter(card, graphFocus) : null;
  const summary = useMemo(() => (data ? holdingsSummary(data.holdings) : null), [data]);
  const choose = (filter) => setChosen({ id: focus.id, filter });
  return {
    on, data, error, summary,
    filter: fromCardFilter || own,
    fromCard: Boolean(fromCardFilter),
    choose,
    pick: (what) => {
      choose({ what, how: 'any' });
      document.getElementById('access-graph-holdings')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    },
  };
}
