// The "how does this person have it" card on an Indirect matrix cell: every
// route from the person to the resource, each as the chain of groups from the
// one they are in up to the one that holds the resource. State lives in
// useAccessRoutes; this only draws it. Renders nothing without a card.

import { useLayoutEffect, useRef, useState } from 'react';
import EntityLink from '@ui/components/EntityLink';
import { cardPosition, routeTags, routesHeading } from './accessRoutes.helpers';

const CARD_WIDTH = 320;

function RouteTags({ route }) {
  const tags = routeTags(route);
  if (tags.length === 0) return null;
  return (
    <span className="ml-1 text-3xs text-text-muted">({tags.join(', ')})</span>
  );
}

function Route({ route, index, onOpenDetail }) {
  if (route.kind === 'direct') {
    return (
      <li className="text-sm text-text">
        {index + 1}. Assigned to this person <RouteTags route={route} />
      </li>
    );
  }
  const last = route.groups.length - 1;
  return (
    <li className="text-sm">
      <div className="text-text-muted text-2xs">
        {index + 1}. <RouteTags route={route} />
      </div>
      <ol className="mt-0.5 space-y-0.5">
        {route.groups.map((g, i) => (
          <li key={g.id} className="flex items-baseline gap-1" style={{ paddingLeft: `${i * 14}px` }}>
            <span className="text-text-muted" aria-hidden="true">{i === 0 ? '•' : '└'}</span>
            <EntityLink
              kind="resource"
              id={g.id}
              label={g.displayName || g.id}
              accessible={g.accessible}
              onOpenDetail={onOpenDetail}
              className="text-left text-sm font-medium text-info hover:underline"
            />
            <span className="text-3xs text-text-muted">
              {i === 0 ? 'member' : 'nested'}
              {g.assignmentType === 'Eligible' ? ', eligible' : ''}
              {i === last ? ' · holds the access' : ''}
            </span>
          </li>
        ))}
      </ol>
    </li>
  );
}

function CardBody({ card, onOpenDetail }) {
  if (card.loading) return <p className="text-sm text-text-muted">Finding the routes…</p>;
  if (card.error) return <p className="text-sm text-danger">{card.error}</p>;
  const routes = card.data?.routes || [];
  return (
    <>
      <p className="text-xs font-semibold text-text mb-1.5">{routesHeading(routes)}</p>
      {routes.length === 0 ? (
        <p className="text-sm text-text-muted">
          No group or direct assignment explains this access. It may come from a scope higher up, or the source stored it without saying how.
        </p>
      ) : (
        <ol className="space-y-2">
          {routes.map((r, i) => <Route key={i} route={r} index={i} onOpenDetail={onOpenDetail} />)}
        </ol>
      )}
      {card.data?.truncated && (
        <p className="mt-2 text-2xs text-warning">This person is in very many groups; not every route may be listed.</p>
      )}
    </>
  );
}

export default function AccessRoutesCard({ card, onClose, onOpenDetail, onMouseEnter, onMouseLeave }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    if (!card?.rect || !ref.current) { setPos(null); return; }
    const { offsetHeight } = ref.current;
    setPos(cardPosition(card.rect, { width: CARD_WIDTH, height: offsetHeight }, { width: window.innerWidth, height: window.innerHeight }));
  }, [card]);

  if (!card) return null;
  const style = { width: CARD_WIDTH, ...(pos ?? { left: card.rect?.left ?? 16, top: card.rect?.bottom ?? 16 }) };
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="How this person has this access"
      data-testid="access-routes-card"
      className="fixed z-50 rounded-lg border border-border bg-surface shadow-lg p-3"
      style={style}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
    >
      {card.pinned && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-2 top-1 text-lg leading-none text-text-muted hover:text-text"
        >×</button>
      )}
      <CardBody card={card} onOpenDetail={onOpenDetail} />
    </div>
  );
}
