/**
 * Local seating groups for counter “Ghép chỗ”.
 * Used by mock always, and as FE fallback when Backend TableSeatingLink is off (503).
 * Combined bill is a cashier preference: payments stay per-session; SessionBill can sum dues.
 */

export type SeatingBillMode = "separate" | "combined"

export interface SeatingMemberLocal {
  sessionId: string
  tableId: string
  tableCode: string
}

export interface SeatingGroupLocal {
  groupId: string
  billMode: SeatingBillMode
  members: SeatingMemberLocal[]
  updatedAtUtc: string
}

const GROUPS_STORAGE = "aicos.seating.groups.v1"
const HELD_STORAGE = "aicos.seating.held.v1"
const listeners = new Set<() => void>()
let groupsSnapshot: SeatingGroupLocal[] = []
let groupsRaw = ""

function notify() {
  groupsRaw = ""
  for (const fn of listeners) fn()
}

function groupsCached(): SeatingGroupLocal[] {
  const raw = typeof sessionStorage !== "undefined" ? (sessionStorage.getItem(GROUPS_STORAGE) ?? "") : ""
  if (raw === groupsRaw) return groupsSnapshot
  groupsRaw = raw
  groupsSnapshot = readGroups().filter((g) => g.members.length >= 2)
  return groupsSnapshot
}

function readGroups(): SeatingGroupLocal[] {
  try {
    const raw = sessionStorage.getItem(GROUPS_STORAGE)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SeatingGroupLocal[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeGroups(rows: SeatingGroupLocal[]) {
  sessionStorage.setItem(GROUPS_STORAGE, JSON.stringify(rows))
  notify()
}

function readHeld(): string[] {
  try {
    const raw = sessionStorage.getItem(HELD_STORAGE)
    if (!raw) return []
    const parsed = JSON.parse(raw) as string[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeHeld(codes: string[]) {
  sessionStorage.setItem(HELD_STORAGE, JSON.stringify([...new Set(codes)]))
  notify()
}

export const seatingStore = {
  subscribe(fn: () => void) {
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  },

  listGroups(): SeatingGroupLocal[] {
    return groupsCached()
  },

  heldTableCodes(): string[] {
    return readHeld()
  },

  holdTable(tableCode: string) {
    writeHeld([...readHeld(), tableCode])
  },

  releaseTable(tableCode: string) {
    writeHeld(readHeld().filter((c) => c !== tableCode))
  },

  groupOf(tableCode: string): SeatingGroupLocal | null {
    return readGroups().find((g) => g.members.some((m) => m.tableCode === tableCode)) ?? null
  },

  groupBySession(sessionId: string): SeatingGroupLocal | null {
    return readGroups().find((g) => g.members.some((m) => m.sessionId === sessionId)) ?? null
  },

  viewFor(sessionId: string, tableCode: string): {
    sessionId: string
    groupId: string | null
    members: SeatingMemberLocal[]
    billMode: SeatingBillMode | null
    unavailable: boolean
  } {
    const g = this.groupOf(tableCode) ?? this.groupBySession(sessionId)
    if (!g || g.members.length < 2) {
      return { sessionId, groupId: null, members: [], billMode: null, unavailable: false }
    }
    return {
      sessionId,
      groupId: g.groupId,
      members: g.members,
      billMode: g.billMode,
      unavailable: false,
    }
  },

  /** Link host + targets into one group (max 6). Keeps host’s current peers; pulls targets out of other groups. */
  link(opts: {
    host: SeatingMemberLocal
    targets: SeatingMemberLocal[]
    billMode: SeatingBillMode
  }): SeatingGroupLocal {
    const want = [opts.host, ...opts.targets]
    const codes = new Set(want.map((m) => m.tableCode))
    if (codes.size < 2) throw new Error("Chọn ít nhất một bàn khác để ghép.")

    const all = readGroups()
    const existing = all.find((g) => g.members.some((m) => m.tableCode === opts.host.tableCode))
    const groupId = existing?.groupId ?? crypto.randomUUID()

    // Drop target/host from every other group so a table is only in one seating group.
    const others = all
      .filter((g) => g.groupId !== groupId)
      .map((g) => ({ ...g, members: g.members.filter((m) => !codes.has(m.tableCode)) }))
      .filter((g) => g.members.length >= 2)

    const byCode = new Map<string, SeatingMemberLocal>()
    for (const m of existing?.members ?? []) byCode.set(m.tableCode, m)
    for (const m of want) byCode.set(m.tableCode, m)
    const members = [...byCode.values()].sort((a, b) => a.tableCode.localeCompare(b.tableCode, undefined, { numeric: true }))
    if (members.length > 6) throw new Error("Một nhóm tối đa 6 bàn.")

    const next: SeatingGroupLocal = {
      groupId,
      billMode: opts.billMode,
      members,
      updatedAtUtc: new Date().toISOString(),
    }
    writeGroups([...others, next])
    for (const m of members) this.holdTable(m.tableCode)
    return next
  },

  unlink(tableCode: string): void {
    const rows = readGroups()
    const g = rows.find((x) => x.members.some((m) => m.tableCode === tableCode))
    if (!g) {
      this.releaseTable(tableCode)
      return
    }
    const rest = g.members.filter((m) => m.tableCode !== tableCode)
    const next = rows.filter((x) => x.groupId !== g.groupId)
    if (rest.length >= 2) {
      next.push({ ...g, members: rest, updatedAtUtc: new Date().toISOString() })
    } else {
      for (const m of rest) this.releaseTable(m.tableCode)
    }
    this.releaseTable(tableCode)
    writeGroups(next)
  },

  /** Break the whole seating group (every table) — not only the current seat. */
  dissolve(tableCode: string): void {
    const g = this.groupOf(tableCode)
    if (!g) {
      this.releaseTable(tableCode)
      return
    }
    for (const m of g.members) this.releaseTable(m.tableCode)
    writeGroups(readGroups().filter((x) => x.groupId !== g.groupId))
  },

  setBillMode(tableCode: string, billMode: SeatingBillMode) {
    const rows = readGroups()
    const i = rows.findIndex((g) => g.members.some((m) => m.tableCode === tableCode))
    if (i < 0) return
    rows[i] = { ...rows[i]!, billMode, updatedAtUtc: new Date().toISOString() }
    writeGroups(rows)
  },
}
