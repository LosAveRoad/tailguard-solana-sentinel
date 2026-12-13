async function apiRequest(url, options = {}) {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function fetchHealth() {
  return apiRequest('/api/health');
}

export function fetchPools({ feed = 'trending', duration = '24h', limit = 16, refresh = false } = {}) {
  const params = new URLSearchParams({
    feed,
    duration,
    limit: String(limit),
    ...(refresh ? { refresh: '1' } : {}),
  });
  return apiRequest(`/api/pools?${params.toString()}`);
}

export function auditToken(address, { forceRefresh = false } = {}) {
  return apiRequest('/api/audit', {
    method: 'POST',
    body: JSON.stringify({ address, forceRefresh }),
  });
}

export function verifyDigest({ report = null, evidenceDigest = null } = {}) {
  return apiRequest('/api/verify', {
    method: 'POST',
    body: JSON.stringify({
      ...(report ? { report } : {}),
      ...(evidenceDigest ? { evidenceDigest } : {}),
    }),
  });
}

export function fetchWatchlist() {
  return apiRequest('/api/sentinel/watchlist');
}

export function addWatch(payload) {
  return apiRequest('/api/sentinel/watchlist', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function removeWatch(mint) {
  return apiRequest(`/api/sentinel/watchlist/${encodeURIComponent(mint)}`, {
    method: 'DELETE',
  });
}

export function pollSentinel(mint = null) {
  return apiRequest('/api/sentinel/poll', {
    method: 'POST',
    body: JSON.stringify(mint ? { mint } : {}),
  });
}

export function fetchAlerts(limit = 20) {
  return apiRequest(`/api/sentinel/alerts?limit=${limit}`);
}

export function ackAlert(id) {
  return apiRequest(`/api/sentinel/alerts/${id}/ack`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function fetchMcpTools() {
  return apiRequest('/api/mcp/tools');
}

export function callMcpTool(name, args = {}) {
  return apiRequest('/api/mcp', {
    method: 'POST',
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
}
