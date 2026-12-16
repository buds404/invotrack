// Small fetch wrapper: sends the session's CSRF token on writes and turns API errors
// into ApiError with a readable message and per-field errors.

let csrfToken = "";
let onUnauthorized: (() => void) | null = null;

export function setCsrfToken(token: string | null): void {
  csrfToken = token ?? "";
}

/** Called when the session has ended, so the app can show the sign-in screen. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

export class ApiError extends Error {
  status: number;
  errors: Record<string, string>;

  constructor(status: number, message: string, errors: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

async function parseError(response: Response): Promise<ApiError> {
  let message = `Something went wrong (${response.status})`;
  let errors: Record<string, string> = {};
  try {
    const body = await response.json();
    if (typeof body.detail === "string") message = body.detail;
    if (body.errors && typeof body.errors === "object") errors = body.errors;
  } catch {
    // not JSON: keep the generic message
  }
  return new ApiError(response.status, message, errors);
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const method = (init.method ?? "GET").toUpperCase();
  if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;
  if (init.body && !(init.body instanceof FormData)) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, "Could not reach InvoTrack. Is it running?");
  }
  if (!response.ok) {
    const error = await parseError(response);
    if (response.status === 401 && !path.startsWith("/api/auth/")) onUnauthorized?.();
    throw error;
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const get = <T>(path: string) => api<T>(path);
export const send = <T>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown) =>
  api<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export function query(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}
