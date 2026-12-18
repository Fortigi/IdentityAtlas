// State behind the access-routes card on an Indirect matrix cell.
//
// Hovering an Indirect badge (it carries data-explain-key, MatrixBadges.jsx)
// opens the card after a short delay; leaving it closes it again, unless the
// pointer moved into the card. A click / Enter on the badge pins the card, so
// it also works from the keyboard. Each cell's answer is fetched once and kept
// for the lifetime of the matrix view, so the matrix payload itself is unchanged.

import { useCallback, useEffect, useRef, useState } from 'react';
import { routeTargetOf, routesUrl } from './accessRoutes.helpers';

export const OPEN_DELAY_MS = 350;
export const CLOSE_DELAY_MS = 150;

// `skip(cellKey)` leaves a cell to another explainer (the scope-inheritance modal).
// Routes are per account, so a matrix whose columns are people (rowType
// 'identity') has none to show.
export default function useAccessRoutes(authFetch, { rowType = 'principal', skip = null } = {}) {
  const enabled = rowType !== 'identity';
  const [card, setCardState] = useState(null); // { cellKey, rect, pinned, loading, error, data }
  // Mirrors `card` so the pointer handlers read it without a side effect in a state updater.
  const cardRef = useRef(null);
  const setCard = useCallback((next) => {
    const value = typeof next === 'function' ? next(cardRef.current) : next;
    cardRef.current = value;
    setCardState(value);
  }, []);
  const cache = useRef(new Map());
  const openTimer = useRef(null);
  const closeTimer = useRef(null);

  const clearTimers = () => {
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
  };
  useEffect(() => clearTimers, []);

  const load = useCallback(async (cellKey) => {
    if (cache.current.has(cellKey)) return cache.current.get(cellKey);
    const target = routeTargetOf(cellKey);
    if (!target) return { error: 'Unknown cell' };
    try {
      const res = await authFetch(routesUrl(target));
      if (!res.ok) return { error: `Could not load the routes (${res.status})` };
      const data = await res.json();
      cache.current.set(cellKey, { data });
      return { data };
    } catch (e) {
      return { error: e.message || 'Could not load the routes' };
    }
  }, [authFetch]);

  const open = useCallback(async (cellKey, rect, pinned) => {
    clearTimers();
    setCard({ cellKey, rect, pinned, loading: true });
    const result = await load(cellKey);
    // A later hover may have replaced the card while this one loaded.
    setCard((cur) => (cur && cur.cellKey === cellKey ? { ...cur, loading: false, ...result } : cur));
  }, [load, setCard]);

  const close = useCallback(() => {
    clearTimers();
    setCard(null);
  }, [setCard]);

  // Delegated pointer handlers for the grid's scroll container.
  const onMouseOver = useCallback((e) => {
    if (!enabled) return;
    const el = e.target?.closest?.('[data-explain-key]');
    if (!el) return;
    clearTimeout(closeTimer.current);
    const cellKey = el.getAttribute('data-explain-key');
    if (skip?.(cellKey)) return;
    const cur = cardRef.current;
    if (cur?.pinned || cur?.cellKey === cellKey) return;
    clearTimeout(openTimer.current);
    openTimer.current = setTimeout(() => open(cellKey, el.getBoundingClientRect(), false), OPEN_DELAY_MS);
  }, [enabled, skip, open]);

  const onMouseOut = useCallback((e) => {
    if (!e.target?.closest?.('[data-explain-key]')) return;
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setCard((cur) => (cur?.pinned ? cur : null)), CLOSE_DELAY_MS);
  }, [setCard]);

  // The card itself keeps a hover card open while the pointer is on it.
  const onCardEnter = useCallback(() => clearTimeout(closeTimer.current), []);
  const onCardLeave = useCallback(() => {
    closeTimer.current = setTimeout(() => setCard((cur) => (cur?.pinned ? cur : null)), CLOSE_DELAY_MS);
  }, [setCard]);

  // Click / Enter on a badge: pin the card for that cell.
  const pin = useCallback((cellKey, el) => {
    if (!enabled) return;
    open(cellKey, el?.getBoundingClientRect?.() ?? null, true);
  }, [enabled, open]);

  // Scrolling the grid moves the badge away from a hover card; a pinned one stays.
  const onScroll = useCallback(() => {
    if (cardRef.current && !cardRef.current.pinned) close();
  }, [close]);

  return { enabled, card, close, pin, onMouseOver, onMouseOut, onScroll, onCardEnter, onCardLeave };
}
