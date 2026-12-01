import { http, type PagedResponse } from "./http"
import { env } from "../../config/env"
import { beAuthApi, beBranchesApi, beUsersApi } from "./be/identity"
import { tokenStore, type StoredSession } from "./tokenStore"

/** Role names issued by the backend (AicosRoles). */
/**
 * Roles as the backend sends them today (legacy names) plus the proposal-v2 names the backend
 * will adopt (SuperAdmin, BrandAdmin, BranchManager, Barista). The web app only reasons about
 * the v2 roles - see `normalizeRole` in `router/roles.ts`.
 */
export type ApiRole =
  | "SystemAdmin"
  | "Manager"
  | "Cashier"
  | "WarehouseStaff"
  | "AiBusinessAssistant"
  | "Customer"
  | "Guest"
  | "SuperAdmin"
  | "BrandAdmin"
  | "BranchManager"
  | "Barista"
export type UserStatus = "Active" | "Locked"
export type BranchStatus = "Active" | "Suspended"

export interface UserDto {
  id: string
  fullName: string
  email: string
  username: string | null
  phone: string | null
  role: ApiRole
  branchId: string | null
  /** The brand of a staff account (null for platform admins and for a customer before choosing a brand). */
  tenantId?: string | null
  status: UserStatus
  mustChangePassword: boolean
  lockoutEndUtc: string | null
  lastLoginAtUtc: string | null
  createdAtUtc: string
  updatedAtUtc: string | null
}

export interface BranchDto {
  id: string
  name: string
  address: string | null
  phone: string | null
  /** "HH:mm:ss" */
  openingTime: string | null
  closingTime: string | null
  status: BranchStatus
  createdAtUtc: string
  updatedAtUtc: string | null
}

export interface BranchInput {
  name: string
  address?: string
  phone?: string
  /** "HH:mm" - openingTime and closingTime must be sent together. */
  openingTime?: string
  closingTime?: string
}

/**
 * A branch the signed-in staff member may work at (BR-05 / BR-12).
 * The branch of the account is the home one; the other ones count only while a shift is scheduled there.
 */
export interface MyBranchDto {
  id: string
  name: string
  address: string | null
  isHomeBranch: boolean
  /** "yyyy-MM-dd" of the next shift at this branch (null when there is none left). */
  nextWorkDate: string | null
  nextShiftName: string | null
  /** "HH:mm:ss" */
  nextStartTime: string | null
  /** "HH:mm:ss" */
  nextEndTime: string | null
  upcomingShifts: number
}

export interface UserInput {
  fullName: string
  email: string
  username?: string
  phone?: string
  role: ApiRole
  branchId?: string | null
}

/** The answer to a sign-up step that mails a code: where it went and how long before another code can be asked for. */
export interface SignUpPending {
  email: string
  expiresInSeconds: number
  resendAfterSeconds: number
}

export interface SignUpInput {
  fullName: string
  email: string
  password: string
  confirmPassword: string
}

const BASE = "/identity"

export type LoginOpts = {
  /** Path slug for `POST /api/v1/{slug}/auth/login` (staff). */
  tenantSlug?: string | null
  /** Super Admin portal — `POST /api/v1/admin/auth/login`. */
  admin?: boolean
}

const mockAuthApi = {
  async login(login: string, password: string, opts: LoginOpts = {}): Promise<StoredSession> {
    const path = opts.admin
      ? "/admin/auth/login"
      : opts.tenantSlug
        ? `/${opts.tenantSlug}/auth/login`
        : `${BASE}/auth/login`
    const session = await http.post<StoredSession>(path, { login, password }, { anonymous: true })
    tokenStore.set(session)
    return session
  },
  /** Creates the customer account and signs them in at once (no email code). */
  async register(body: SignUpInput): Promise<StoredSession> {
    const session = await http.post<StoredSession>(`${BASE}/auth/register`, body, { anonymous: true })
    tokenStore.set(session)
    return session
  },
  /** Only for an account still pending from the time sign-up needed an emailed code. */
  async verifyRegistration(email: string, code: string): Promise<StoredSession> {
    const session = await http.post<StoredSession>(`${BASE}/auth/register/verify`, { email, code }, { anonymous: true })
    tokenStore.set(session)
    return session
  },
  resendRegistration: (email: string) => http.post<SignUpPending>(`${BASE}/auth/register/resend`, { email }, { anonymous: true }),
  /** A signed-in customer picks the brand to order from, by code or (from a table QR) by id. */
  async selectBrand(target: { code?: string; tenantId?: string }): Promise<StoredSession> {
    const current = tokenStore.get()
    const session = await http.post<StoredSession>(`${BASE}/auth/select-brand`, { refreshToken: current?.refreshToken, tenantCode: target.code, tenantId: target.tenantId })
    tokenStore.set(session)
    return session
  },
  /** Signs in with a Google credential (ID token); creates the customer account the first time. */
  async loginWithGoogle(idToken: string): Promise<StoredSession> {
    const session = await http.post<StoredSession>(`${BASE}/auth/google`, { idToken }, { anonymous: true })
    tokenStore.set(session)
    return session
  },
  async logout(): Promise<void> {
    const session = tokenStore.get()
    tokenStore.clear()
    if (session) await http.post<void>(`${BASE}/auth/logout`, { refreshToken: session.refreshToken }, { anonymous: true }).catch(() => undefined)
  },
  me: () => http.get<UserDto>(`${BASE}/auth/me`),
  updateProfile: (body: { fullName: string; phone: string | null; username: string | null }) => http.put<UserDto>(`${BASE}/auth/me`, body),
  deleteMyData: (password: string) => http.post<void>(`${BASE}/auth/me/delete`, { password }),
  changePassword: (body: { currentPassword: string; newPassword: string; confirmNewPassword: string }) =>
    http.post<void>(`${BASE}/auth/change-password`, body),
  forgotPassword: (email: string) => http.post<{ message: string; devToken?: string }>(`${BASE}/auth/forgot-password`, { email }, { anonymous: true }),
  /** Link flow (featureFlags.resetMethod = "link"). For the OTP flow send `code` instead of `token`. */
  resetPassword: (body: { token: string; code?: string; newPassword: string; confirmNewPassword: string }) =>
    http.post<{ message: string }>(`${BASE}/auth/reset-password`, body, { anonymous: true }),
  /** Checks the emailed code before the new password is asked for; the code is not used up. */
  verifyResetCode: (email: string, code: string) => http.post<void>(`${BASE}/auth/reset-password/verify`, { email, code }, { anonymous: true }),
  /** The branches this account may work at (sign-in step 2): the home branch plus the scheduled ones. */
  myBranches: () => http.get<MyBranchDto[]>(`${BASE}/auth/my-branches`),
  /** Activates the branch of this device and answers with a fresh token that carries it. */
  activateBranch: async (branchId: string): Promise<StoredSession> => {
    const session = await http.post<StoredSession>(`${BASE}/auth/active-branch`, { branchId })
    tokenStore.set(session)
    return session
  },
}

const mockBranchesApi = {
  list: (q: { search?: string; status?: BranchStatus; page?: number; pageSize?: number } = {}) =>
    http.get<PagedResponse<BranchDto>>(`${BASE}/branches`, { query: q }),
  /** Staff: JWT + X-Tenant. Not anonymous — mock denies unauthenticated staff reads. */
  listActive: () => http.get<BranchDto[]>(`${BASE}/branches/active`),
  /** Active branches of a named brand — public brand page and customer takeaway. */
  listActiveOf: (brandSlug: string) =>
    http.get<BranchDto[]>(`${BASE}/branches/active`, { anonymous: true, query: { tenantCode: brandSlug } }),
  get: (id: string) => http.get<BranchDto>(`${BASE}/branches/${id}`),
  create: (body: BranchInput) => http.post<BranchDto>(`${BASE}/branches`, body),
  update: (id: string, body: BranchInput) => http.put<BranchDto>(`${BASE}/branches/${id}`, body),
  changeStatus: (id: string, status: BranchStatus) => http.patch<BranchDto>(`${BASE}/branches/${id}/status`, { status }),
}

const mockUsersApi = {
  list: (q: { search?: string; role?: string; status?: UserStatus; branchId?: string; page?: number; pageSize?: number } = {}) =>
    http.get<PagedResponse<UserDto>>(`${BASE}/users`, { query: q }),
  get: (id: string) => http.get<UserDto>(`${BASE}/users/${id}`),
  create: (body: UserInput & { password: string }) => http.post<UserDto>(`${BASE}/users`, body),
  update: (id: string, body: UserInput) => http.put<UserDto>(`${BASE}/users/${id}`, body),
  changeStatus: (id: string, status: UserStatus) => http.patch<UserDto>(`${BASE}/users/${id}/status`, { status }),
  remove: (id: string) => http.delete<void>(`${BASE}/users/${id}`),
}

/** Mock data in demo mode (VITE_USE_MOCK=true), the real gateway otherwise. */
export const authApi: typeof mockAuthApi = env.useMock ? mockAuthApi : beAuthApi
export const branchesApi: typeof mockBranchesApi = env.useMock ? mockBranchesApi : beBranchesApi
export const usersApi: typeof mockUsersApi = env.useMock ? mockUsersApi : beUsersApi
