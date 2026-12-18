import { deriveBaseDn } from './wizardLogic.js';

export default function Summary({ cfg }) {
  const shares = cfg.includeShares?.length ? cfg.includeShares.join(', ') : 'all disk shares';
  return (
    <div className="text-xs text-gray-500 dark:text-gray-400 space-y-0.5">
      <div>Server: <span className="font-mono">{`\\\\${cfg.host}`}</span></div>
      <div>Shares: {shares}; {cfg.maxDepth ?? 4} folder level(s)</div>
      <div>Directory: <span className="font-mono">{cfg.directoryBaseDn || deriveBaseDn(cfg.host) || '—'}</span></div>
    </div>
  );
}
