export function formatUsd(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  if (n === 0) return '$0.00';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n >= 0.01) return `$${n.toFixed(4)}`;
  if (n >= 0.0001) return `$${n.toFixed(6)}`;
  return `$${n.toExponential(2)}`;
}

export function formatPrice(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  if (n >= 100) return `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (n >= 1) return `$${n.toFixed(4)}`;
  if (n >= 0.001) return `$${n.toFixed(6)}`;
  if (n >= 0.000001) return `$${n.toFixed(8)}`;
  return `$${n.toExponential(3)}`;
}

export function formatPct(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(2)}%`;
}

export function shortAddr(addr, head = 6, tail = 4) {
  if (!addr || typeof addr !== 'string') return '—';
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

export function formatRelativeAge(iso) {
  if (!iso) return '—';
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return 'just now';
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function verdictStyles(verdict) {
  switch (verdict) {
    case 'SAFE':
      return {
        label: 'SAFE',
        badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        lightBadge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
        ring: '#10b981',
      };
    case 'CAUTION':
      return {
        label: 'CAUTION',
        badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        lightBadge: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
        ring: '#f59e0b',
      };
    case 'HIGH_RISK':
      return {
        label: 'HIGH RISK',
        badge: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
        lightBadge: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30',
        ring: '#f97316',
      };
    case 'CRITICAL_RUG':
    default:
      return {
        label: 'CRITICAL RUG',
        badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
        lightBadge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
        ring: '#f43f5e',
      };
  }
}

export function severityStyles(severity) {
  switch (severity) {
    case 'CRITICAL':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    case 'HIGH':
      return 'bg-orange-500/15 text-orange-300 border-orange-500/30';
    case 'MEDIUM':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'PASS':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    default:
      return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
  }
}
