/**
 * RRMS session.
 * The access token stays in memory. The refresh token is an HttpOnly cookie
 * set by the API, so page scripts cannot read it and it cannot be reused.
 */

let accessToken = "";
let refreshFlight = null;

async function errorFrom(response) {
  let detail = "";
  try {
    const body = await response.json();
    if (typeof body.detail === "string") detail = body.detail;
    else if (Array.isArray(body.detail)) {
      detail = body.detail
        .map((item) => item.msg)
        .filter(Boolean)
        .join(" ");
    }
  } catch {
    detail = "";
  }
  const error = new Error(detail || "Request failed.");
  error.status = response.status;
  return error;
}

function applySession(data) {
  accessToken = data?.access_token || "";
  return data?.user || null;
}

async function postRefresh() {
  return fetch("/api/v1/auth/refresh", {
    method: "POST",
    credentials: "include",
  });
}

export async function refreshSession() {
  if (!refreshFlight) {
    refreshFlight = (async () => {
      let response = await postRefresh();
      if (response.status === 401) {
        await new Promise((resolve) => window.setTimeout(resolve, 400));
        response = await postRefresh();
      }
      if (!response.ok) {
        accessToken = "";
        return null;
      }
      return applySession(await response.json());
    })().finally(() => {
      refreshFlight = null;
    });
  }
  return refreshFlight;
}

export async function login(username, password) {
  const response = await fetch("/api/v1/auth/login", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!response.ok) throw await errorFrom(response);
  return applySession(await response.json());
}

export function readAccessToken() {
  return accessToken;
}

export async function logout() {
  try {
    await fetch("/api/v1/auth/logout", {
      method: "POST",
      credentials: "include",
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
  } catch {
    // The cookie clear is best-effort. The in-memory token still goes.
  }
  accessToken = "";
}

export async function changePassword(currentPassword, newPassword) {
  const response = await authFetch("/api/v1/auth/change-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  });
  if (!response.ok) throw await errorFrom(response);
  accessToken = "";
}

export async function authFetch(url, options = {}) {
  const headers = new Headers(options.headers || {});
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  const response = await fetch(url, {
    ...options,
    headers,
    credentials: "include",
  });
  if (response.status !== 401 || options._retried) return response;
  const user = await refreshSession();
  if (!user) return response;
  return authFetch(url, { ...options, _retried: true });
}

export async function apiJson(url, options) {
  const response = await authFetch(url, options);
  if (response.status === 204) return null;
  if (!response.ok) throw await errorFrom(response);
  const type = response.headers.get("content-type") || "";
  if (!type.includes("json")) return response.blob();
  return response.json();
}
