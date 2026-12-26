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

export async function apiRequest(path, options = {}) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      ...headers,
      ...(options.headers || {}),
    },
  });
  if (res.status === 401) {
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
    if (params.recordsOnly) qs.set('recordsOnly', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest(`/api/jobs/${encodeURIComponent(jobId)}/results${suffix}`);
  },
  invalidateJobResultsCache: (jobId) => {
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

    const pageSize = 1000;
    const firstData = await api.getJobResults(jobId, { page: 1, limit: pageSize });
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
    if (allResults.length > 0) {
      jobResultsCache.set(jobId, payload);
    }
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
