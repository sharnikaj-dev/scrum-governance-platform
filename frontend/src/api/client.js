const BASE = import.meta.env.VITE_API_URL || '/api';
const TOKEN_KEY = 'scrum_governance_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  const authToken = token ?? getStoredToken();
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (networkError) {
    const error = new Error(
      'Cannot reach the API. Confirm the Flask/FastAPI backend is running on port 5001.',
    );
    error.code = 'NETWORK_ERROR';
    throw error;
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const detail = data?.detail ?? data;
    const error = new Error(
      typeof detail === 'string'
        ? detail
        : detail?.message || `Request failed with status ${response.status}.`,
    );
    error.status = response.status;
    error.detail = detail;
    error.code = detail?.code;
    error.missing = detail?.missing;
    throw error;
  }

  return data;
}

export const api = {
  get: (path, token) => request(path, { token }),
  post: (path, body, token) => request(path, { method: 'POST', body, token }),
  patch: (path, body, token) => request(path, { method: 'PATCH', body, token }),
  del: (path, token) => request(path, { method: 'DELETE', token }),
};

export { BASE };
