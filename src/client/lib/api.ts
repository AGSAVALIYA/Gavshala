import type { ApiErrorBody } from "../../shared/types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly body: ApiErrorBody,
  ) {
    super(code);
  }
}

async function request<T>(method: string, path: string, data?: unknown): Promise<T> {
  // A file goes up as it is; everything else travels as JSON.
  const file = data instanceof Blob ? data : null;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: data === undefined ? undefined : { "content-type": file ? file.type : "application/json" },
      body: data === undefined ? undefined : (file ?? JSON.stringify(data)),
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, "no_network", { error: "no_network" });
  }
  const body = (await res.json().catch(() => ({ error: "server_error" }))) as unknown;
  if (!res.ok) {
    const err = body as ApiErrorBody;
    throw new ApiError(res.status, err.error ?? "server_error", err);
  }
  return body as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T = { ok: true }>(path: string, data?: unknown) => request<T>("POST", path, data ?? {}),
  patch: <T = { ok: true }>(path: string, data: unknown) => request<T>("PATCH", path, data),
  put: <T = { ok: true }>(path: string, data: unknown) => request<T>("PUT", path, data),
  upload: <T>(path: string, file: Blob) => request<T>("POST", path, file),
};
