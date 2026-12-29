import { supabase } from './supabase';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

async function getAuthHeaders() {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function apiRequest(path, options = {}, retried = false) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      ...headers,
      ...(options.headers || {}),
    },
  });
  if (res.status === 401) {
    if (!retried) {
      try {
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (refreshed?.session?.access_token) {
          return apiRequest(path, options, true);
        }
      } catch {
        // fall through to sign-out event
      }
    }
    // user session expired/revoked — let the app sign out cleanly
    window.dispatchEvent(new CustomEvent('dl:unauthorized'));
  }
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  let json;
  if (contentType.includes('application/json')) {
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
  } else {
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    throw new Error('Unexpected non-JSON response from API');
  }
  if (!res.ok) {
    const msg =
      (typeof json?.error === 'string' ? json.error : json?.error?.message) ||
      json?.message ||
      `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.code = json?.error?.code;
    throw err;
  }
  return json;
}

const jobResultsCache = new Map();

async function readDashboardPage(jobId, params) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await api.getJobResults(jobId, { ...params, dashboard: true });
    } catch (error) {
      const transient = error instanceof TypeError || [500, 502, 503, 504].includes(error.status);
      if (!transient || attempt >= 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
}

export const api = {
  async health() {
    const data = await apiRequest('/api/health');
    if (data?.status !== 'ok') throw new Error('API health check failed');
    return data;
  },
  getJobs: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest(`/api/jobs${suffix}`);
  },
  createJob: ({ deviceId, scanMode, targetPath = '', fullScanApproved = false, options }) =>
    apiRequest('/api/jobs', {
      method: 'POST',
      body: JSON.stringify({
        deviceId,
        scanMode,
        targetPath,
        fullScanApproved,
        ...(options ? { options } : {}),
      }),
    }),
  cancelJob: (jobId) =>
    apiRequest(`/api/jobs/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
    }),
  deleteJob: (jobId) =>
    apiRequest(`/api/jobs/${encodeURIComponent(jobId)}/delete`, {
      method: 'DELETE',
    }),
  getAgents: () => apiRequest('/api/agents'),
  createPairingCode: () =>
    apiRequest('/api/pairing-codes', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  getJobResults: (jobId, params = {}) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.duplicatesOnly) qs.set('duplicatesOnly', 'true');
    if (params.dashboard) qs.set('dashboard', 'true');
    if (params.cursor) qs.set('cursor', params.cursor);
    if (params.recordsOnly) qs.set('recordsOnly', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest(`/api/jobs/${encodeURIComponent(jobId)}/results${suffix}`);
  },
  invalidateJobResultsCache: (jobId) => {
    try { sessionStorage.removeItem('dl:overview'); } catch { /* Storage is optional. */ }
    if (jobId) {
      jobResultsCache.delete(jobId);
    } else {
      jobResultsCache.clear();
    }
  },
  async getAllJobResults(jobId) {
    if (!jobId) return { results: [], total: 0 };
    if (jobResultsCache.has(jobId)) {
      return jobResultsCache.get(jobId);
    }

    const pending = api.loadJobResults(jobId);
    jobResultsCache.set(jobId, pending);
    try {
      const payload = await pending;
      if (!payload.results.length && jobResultsCache.get(jobId) === pending) jobResultsCache.delete(jobId);
      return payload;
    } catch (error) {
      if (jobResultsCache.get(jobId) === pending) jobResultsCache.delete(jobId);
      throw error;
    }
  },
  async loadJobResults(jobId) {
    const pageSize = 1000;
    const firstData = await readDashboardPage(jobId, { page: 1, limit: pageSize });
    if (firstData && 'nextCursor' in firstData) {
      const results = [...firstData.results];
      let cursor = firstData.nextCursor;
      while (cursor) {
        const chunk = await readDashboardPage(jobId, { cursor });
        if (!chunk || !('nextCursor' in chunk) || chunk.nextCursor === cursor) {
          throw new Error('Scan results changed. Please retry.');
        }
        results.push(...chunk.results);
        cursor = chunk.nextCursor;
      }
      results.sort((a, b) => b.sizeBytes - a.sizeBytes || a.path.localeCompare(b.path));
      return { results, total: results.length };
    }
    const firstBatch = Array.isArray(firstData?.results) ? firstData.results : [];
    const total = Number(firstData?.total ?? firstBatch.length) || 0;
    const totalPages = Math.ceil(total / pageSize);

    const allResults = [...firstBatch];
    if (totalPages > 1 && firstBatch.length === pageSize) {
      const remainingPages = [];
      for (let p = 2; p <= totalPages; p += 1) {
        remainingPages.push(p);
      }
      // Fetch remaining pages in parallel batches of 5 for fast initial load
      for (let i = 0; i < remainingPages.length; i += 5) {
        const chunk = remainingPages.slice(i, i + 5);
        const responses = await Promise.all(
          chunk.map((p) => api.getJobResults(jobId, { page: p, limit: pageSize, recordsOnly: true })),
        );
        for (const res of responses) {
          if (Array.isArray(res?.results)) {
            allResults.push(...res.results);
          }
        }
      }
    }

    const payload = {
      ...(firstData || {}),
      results: allResults,
      total: firstData?.total ?? allResults.length,
    };
    return payload;
  },
  createTrashRequest: ({ jobId, paths }) =>
    apiRequest('/api/duplicates/trash', {
      method: 'POST',
      body: JSON.stringify({ jobId, paths }),
    }),
  getTrashRequests: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.jobId) qs.set('jobId', String(params.jobId));
    if (params.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest(`/api/duplicates/trash${suffix}`);
  },
};
