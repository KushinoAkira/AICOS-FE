/**
 * Thin fetch client for the AICOS API gateway.
 * - Real mode: VITE_API_BASE_URL (default: local gateway).
 * - Mock mode: same-origin `/api/v1/...` so HTTPS hosting (Firebase) is not mixed-content
 *   blocked when talking to localhost, and the MSW worker can intercept the request.
 * - Sends the Bearer token, refreshes once on 401, normalises ProblemDetails errors.
 */
import { env } from "../../config/env"
import { getActiveBranchId } from "../branch"
import { currentBrandSlug } from "../brand"
import { vietnameseError } from "./errorText"
import { tokenStore, type StoredSession } from "./tokenStore"

export const API_BASE_URL: string = env.useMock
  ? ""
  : ((import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") ?? "http://localhost:8080/api/v1")

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly fieldErrors?: Record<string, string[]>
  /** Set on 423 (account locked) / 429 (rate limited). */
  readonly retryAfterSeconds?: number

  constructor(status: number, message: string, code?: string, fieldErrors?: Record<string, string[]>, retryAfterSeconds?: number) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
    this.fieldErrors = fieldErrors
    this.retryAfterSeconds = retryAfterSeconds
  }

  get isNetwork() {
    return this.status === 0
  }
}

type Query = Record<string, string | number | boolean | undefined | null>

export interface RequestOptions {
  query?: Query
  body?: unknown
  /** Skip the Authorization header and the refresh-on-401 logic (login, register, ...). */
  anonymous?: boolean
  /** Extra request headers (for example the table-session header of the QR ordering endpoints). */
  headers?: Record<string, string>
  signal?: AbortSignal
  /** Hand back the response itself (a file to download) instead of its JSON. */
  raw?: boolean
}

function mockHref(path: string): string {
  const normalized = path.startsWith("/api/") ? path : `/api/v1${path.startsWith("/") ? path : `/${path}`}`
  return `${window.location.origin}${normalized}`
}

function buildUrl(path: string, query?: Query): string {
  // Mock helpers sometimes still pass `/api/v1/...`; the real base already ends with `/api/v1`.
  const relative =
    !env.useMock && path.startsWith("/api/v1/")
      ? path.slice("/api/v1".length)
      : !env.useMock && path === "/api/v1"
        ? "/"
        : path
  const url = new URL(env.useMock ? mockHref(relative) : `${API_BASE_URL}${relative}`)
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value))
  }
  return url.toString()
}

/** Server answers a staff member can act on, said in Vietnamese instead of the server's English. */
const CODE_MESSAGES: Record<string, string> = {
  "cashier.password_change_required": "Tài khoản này đang dùng mật khẩu do quản trị cấp, cần đổi mật khẩu trước khi thu tiền. Vào Tài khoản → Đổi mật khẩu, rồi đăng nhập lại.",
  "cashier.actor_changed": "Quyền hoặc chi nhánh của tài khoản vừa thay đổi. Hãy đăng xuất rồi đăng nhập lại để thu tiền.",
  "billing.session_required": "Đơn này phải thu theo hóa đơn cả bàn. Thử lại chuyển khoản QR hoặc thu tiền mặt.",
  "dependency_unavailable": "Cổng thanh toán tạm thời không dùng được. Thử lại hoặc thu tiền mặt.",
}

async function toApiError(res: Response): Promise<ApiError> {
  let data: Record<string, unknown> | null = null
  try {
    data = (await res.json()) as Record<string, unknown>
  } catch {
    /* non-JSON body */
  }
  // A validation answer says what is wrong in `errors`; its title only says that something is.
  const firstFieldError = Object.values((data?.errors as Record<string, string[]> | undefined) ?? {})[0]?.[0]
  const code = (data?.code as string | undefined) ?? (data?.errorCode as string | undefined)
  const message = vietnameseError(
    (code ? CODE_MESSAGES[code] : undefined) ??
      firstFieldError ??
      (data?.detail as string | undefined) ?? (data?.title as string | undefined),
    code,
    res.status,
  )
  const rawFields = data?.errors as Record<string, string[]> | undefined
  const fieldErrors = rawFields
    ? Object.fromEntries(
        Object.entries(rawFields).map(([k, v]) => [k, v.map((m) => vietnameseError(m, code, res.status))]),
      )
    : undefined
  return new ApiError(
    res.status,
    message,
    (data?.code as string | undefined) ?? (data?.errorCode as string | undefined),
    fieldErrors,
    data?.retryAfterSeconds as number | undefined,
  )
}

let refreshing: Promise<StoredSession | null> | null = null

/** Single-flight refresh so parallel 401s share one rotation of the refresh token. */
function refreshSession(): Promise<StoredSession | null> {
  refreshing ??= (async () => {
    const current = tokenStore.get()
    if (!current) return null
    try {
      const res = await fetch(buildUrl("/identity/auth/refresh"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      })
      if (!res.ok) throw await toApiError(res)
      const raw = (await res.json()) as StoredSession
      const slug = raw.tenantSlug ?? raw.activeBrandCode ?? null
      const next = slug && raw.tenantSlug !== slug ? { ...raw, tenantSlug: slug } : raw
      tokenStore.set(next)
      return next
    } catch {
      tokenStore.clear()
      return null
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

/** The access token for a long-lived connection (SignalR): renewed first when it is about to expire. Empty when signed out. */
export async function freshAccessToken(): Promise<string> {
  const current = tokenStore.get()
  if (!current) return ""
  const expires = Date.parse(current.accessTokenExpiresAtUtc)
  if (Number.isFinite(expires) && expires - Date.now() < 60_000) return (await refreshSession())?.accessToken ?? ""
  return current.accessToken
}

/**
 * Mock mode only: the API calls are answered by a service worker. If this tab lost it (hard reload, restored tab,
 * cleared site data) the request falls through to a gateway that is not running. One reload brings the worker back.
 */
function recoverMockWorker() {
  if (!("serviceWorker" in navigator) || navigator.serviceWorker.controller) return
  const last = Number(sessionStorage.getItem("aicos.mswRecover") ?? 0)
  if (Date.now() - last < 10_000) return
  sessionStorage.setItem("aicos.mswRecover", String(Date.now()))
  window.location.reload()
}

/** Mock mode: re-attach this tab to the service worker (it may have been stopped while idle) so a retry can succeed. */
async function restartMockWorker(): Promise<void> {
  const { worker } = await import("../../services/mock/browser")
  worker.stop()
  await worker.start({
    quiet: true,
    onUnhandledFrame: "bypass",
    serviceWorker: { url: "/mockServiceWorker.js", options: { scope: "/" } },
  })
}

async function send(method: string, path: string, opts: RequestOptions, token: string | null, retried = false): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json", ...opts.headers }
  if (opts.body !== undefined) headers["Content-Type"] = "application/json"
  if (token && !opts.anonymous) headers.Authorization = `Bearer ${token}`
  const brand = currentBrandSlug()
  // Mock only: tenant/branch headers. Real BE must take branch from JWT claims (BR-05).
  if (brand && env.useMock) headers["X-Tenant"] = brand
  if (env.useMock) {
    const sessionUser = tokenStore.get()?.user
    // Branch-locked staff: always send account branchId — never a tampered session pick.
    const lockedBranch =
      sessionUser?.branchId
      && (sessionUser.role === "BranchManager" || sessionUser.role === "Manager" || sessionUser.role === "Cashier"
        || sessionUser.role === "Barista" || sessionUser.role === "WarehouseStaff")
        ? sessionUser.branchId
        : null
    const branch = lockedBranch ?? getActiveBranchId()
    if (branch) headers["X-Branch"] = branch
  }
  try {
    return await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err
    if (env.useMock) {
      if (!retried) {
        try { await restartMockWorker(); return await send(method, path, opts, token, true) } catch { /* fall through to the error below */ }
      }
      recoverMockWorker()
    }
    throw new ApiError(0, env.useMock ? "Không thể kết nối dữ liệu giả lập. Hãy tải lại trang (F5)." : "Không thể kết nối máy chủ", "network")
  }
}

const mockNetMsg = () => env.useMock ? "Không thể kết nối dữ liệu giả lập. Hãy tải lại trang (F5)." : "Không thể kết nối máy chủ"

function isJsonResponse(res: Response) {
  return (res.headers.get("content-type") ?? "").includes("application/json")
}

export async function request<T>(method: string, path: string, opts: RequestOptions = {}, htmlRetried = false): Promise<T> {
  let res = await send(method, path, opts, tokenStore.get()?.accessToken ?? null)

  if (res.status === 401 && !opts.anonymous && tokenStore.get()) {
    const next = await refreshSession()
    if (next) res = await send(method, path, opts, next.accessToken)
    else window.dispatchEvent(new Event("aicos:session-expired"))
  }

  if (!res.ok) {
    const err = await toApiError(res)
    if (err.status === 403 && (err.code === "tenant_suspended" || err.code === "tenant_mismatch")) {
      window.dispatchEvent(new CustomEvent("aicos:tenant-denied", { detail: { code: err.code } }))
    }
    throw err
  }
  if (opts.raw) return res as T
  if (res.status === 204) return undefined as T

  // Hosting SPA rewrite serves index.html when MSW missed the call — restart worker once and retry.
  if (!isJsonResponse(res)) {
    if (env.useMock && !htmlRetried) {
      try {
        await restartMockWorker()
        return await request<T>(method, path, opts, true)
      } catch { /* fall through */ }
      recoverMockWorker()
    }
    throw new ApiError(0, mockNetMsg(), "network")
  }
  try {
    return (await res.json()) as T
  } catch {
    throw new ApiError(0, mockNetMsg(), "network")
  }
}

export const http = {
  get: <T>(path: string, opts?: RequestOptions) => request<T>("GET", path, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>("POST", path, { ...opts, body }),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>("PUT", path, { ...opts, body }),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>("PATCH", path, { ...opts, body }),
  delete: <T>(path: string, opts?: RequestOptions) => request<T>("DELETE", path, opts),
}

export interface PagedResponse<T> {
  items: T[]
  page: number
  pageSize: number
  totalCount: number
}

/** Saves a file the API produces (CSV, Excel). A link cannot carry the token, so it is fetched and handed to the browser. */
export async function downloadFile(path: string, query: Query, filename: string): Promise<void> {
  const res = await request<Response>("GET", path, { query, raw: true })
  const url = URL.createObjectURL(await res.blob())
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
