import { getActiveBranchId } from "../../branch"
import { seatingStore } from "../../seatingStore"
import { ApiError } from "../http"
import { http } from "../http"
import type { DigitalCharge, TableRow } from "../orders"
import { ordersApi } from "../orders"
import type {
  CashierCollections,
  CashierPendingBill,
  SeatingBillMode,
  SeatingLinkView,
  SessionBillView,
  SessionCloseEligibility,
  SessionDiscountView,
  SessionOpsApi,
  SplitPlanView,
  TableSessionSummary,
  TransferHistoryRow,
} from "../sessionOps"
import { bool, itemsOf, num, rec, recs, str, type Raw } from "./util"

const idemKey = () => crypto.randomUUID().replace(/-/g, "").slice(0, 24)
/** Same bill version and same request give the same key, so a retry after a lost response is recognised instead of collecting twice. */
const billKey = (kind: string, fingerprint: string, detail: string | number) => `${kind}-${fingerprint.slice(0, 32)}-${detail}`

function toSeating(sessionId: string, raw: Raw, tableCodeHint?: string): SeatingLinkView {
  const members = recs(raw.members).map((m) => ({
    sessionId: str(m.sessionId),
    tableId: str(m.tableId),
    tableCode: str(m.tableCode),
  }))
  const code = tableCodeHint || members.find((m) => m.sessionId === sessionId)?.tableCode || members[0]?.tableCode || ""
  const local = code ? seatingStore.groupOf(code) : seatingStore.groupBySession(sessionId)
  return {
    sessionId: str(raw.sessionId, sessionId),
    groupId: str(raw.groupId) || local?.groupId || null,
    members: members.length ? members : (local?.members ?? []),
    billMode: local?.billMode ?? null,
    unavailable: false,
  }
}

function toDiscount(sessionId: string, raw: Raw): SessionDiscountView {
  const mode = str(raw.mode)
  return {
    sessionId: str(raw.sessionId, sessionId),
    branchId: str(raw.branchId),
    tableCode: str(raw.tableCode),
    fingerprint: str(raw.fingerprint),
    revision: num(raw.revision),
    subtotal: num(raw.subtotal),
    discount: num(raw.discount),
    total: num(raw.total),
    canEdit: Boolean(raw.canEdit),
    reasonCode: str(raw.reasonCode) || null,
    mode: mode === "percent" || mode === "amount" ? mode : null,
    value: raw.value == null ? null : num(raw.value),
    unavailable: false,
    unavailableMessage: null,
  }
}

function toSplit(raw: Raw): SplitPlanView {
  const lines = recs(raw.lines ?? raw.currentLines).map((l) => ({
    orderItemId: str(l.orderItemId),
    orderCode: str(l.orderCode),
    name: str(l.name ?? l.productName),
    quantity: num(l.quantity, 1),
    unitPrice: num(l.unitPrice),
  }))
  const groups = recs(raw.groups).map((g) => ({
    id: str(g.id),
    name: str(g.name),
    items: recs(g.items).map((i) => ({ orderItemId: str(i.orderItemId), quantity: num(i.quantity, 1) })),
    subtotal: num(g.subtotal),
  }))
  return {
    billId: str(raw.billId),
    sessionId: str(raw.sessionId),
    version: num(raw.version),
    fingerprint: str(raw.fingerprint),
    editable: Boolean(raw.editable),
    unavailable: false,
    unavailableMessage: null,
    lines,
    groups,
    allocatedSubtotal: num(raw.allocatedSubtotal),
    unallocatedSubtotal: num(raw.unallocatedSubtotal),
    allocationComplete: Boolean(raw.allocationComplete),
    paymentBlockedReason: str(raw.paymentBlockedReason) || null,
  }
}

function branchQuery(branchId?: string): Record<string, string> {
  const id = branchId || getActiveBranchId() || ""
  return id ? { branchId: id } : {}
}

function toSession(r: Raw): TableSessionSummary {
  const method = str(r.billRequestedMethod)
  return {
    id: str(r.id),
    branchId: str(r.branchId),
    tableId: str(r.tableId),
    tableCode: str(r.tableCode),
    status: str(r.status) === "Closed" ? "Closed" : "Open",
    openedAtUtc: str(r.openedAtUtc),
    lastActivityAtUtc: str(r.lastActivityAtUtc),
    orderCount: num(r.orders ?? r.orderCount),
    due: num(r.due),
    billRequestedAtUtc: str(r.billRequestedAtUtc) || null,
    billRequestedMethod: method === "Cash" || method === "Transfer" ? method : null,
  }
}

function isUnavailable(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 501 || e.status === 503)
}

function isLegacyTable(e: unknown): boolean {
  return e instanceof ApiError && e.code === "billing.legacy_payment"
}

function fromOrderingBill(sessionId: string, branchId: string, raw: Raw): SessionBillView {
  const orders = recs(raw.orders)
  const lines = orders.flatMap((o) =>
    recs(o.items).map((i) => ({
      orderCode: str(o.orderCode),
      name: str(i.productName),
      qty: num(i.quantity),
      unitPrice: num(i.unitPrice),
      total: num(i.lineTotal, num(i.unitPrice) * num(i.quantity)),
      note: str(i.note) || undefined,
      size: str(i.size) || undefined,
      sugar: str(i.sugar) || undefined,
      ice: str(i.ice) || undefined,
      toppings: Array.isArray(i.toppings) ? i.toppings.map(String) : undefined,
    })),
  )
  const total = num(raw.total)
  const paid = num(raw.paid)
  const due = num(raw.due, total - paid)
  return {
    mode: "order-pay",
    sessionId,
    branchId,
    tableCode: str(raw.tableCode),
    billId: null,
    fingerprint: null,
    status: due <= 0 && paid > 0 ? "PAID" : "UNPAID",
    subtotal: total,
    discount: 0,
    total,
    paid,
    due,
    qrAvailable: true,
    qrProviderCode: null,
    canCollect: due > 0,
    unavailable: false,
    unavailableMessage: null,
    payment: null,
    lines,
  }
}

function fromPaymentsBill(raw: Raw): SessionBillView {
  const quote = rec(raw.quote)
  const payment = raw.payment ? rec(raw.payment) : null
  const status = str(raw.status).toUpperCase()
  const total = num(quote.total ?? raw.total)
  const discount = num(quote.discount ?? raw.discount)
  const subtotal = num(quote.subtotal, total + discount)
  const paid = status === "PAID" || status === "CLOSED" ? total : 0
  const due = Math.max(0, total - paid)
  const lines = recs(quote.lines ?? raw.lines ?? quote.items).map((l) => ({
    orderCode: str(l.orderCode),
    name: str(l.name ?? l.productName),
    qty: num(l.quantity ?? l.qty, 1),
    unitPrice: num(l.unitPrice),
    total: num(l.total, num(l.unitPrice) * num(l.quantity ?? l.qty, 1)),
  }))
  return {
    mode: "session-bill",
    sessionId: str(raw.sessionId),
    branchId: str(raw.branchId),
    tableCode: str(quote.tableCode ?? raw.tableCode),
    billId: str(raw.id),
    fingerprint: str(raw.fingerprint) || null,
    status,
    subtotal,
    discount,
    total,
    paid,
    due,
    qrAvailable: Boolean(raw.qrAvailable),
    qrProviderCode: str(raw.qrProviderCode) || null,
    canCollect: (status === "UNPAID" || status === "DRAFT") && due > 0 && !raw.needsReconciliation,
    unavailable: false,
    unavailableMessage: null,
    payment: payment
      ? {
          id: str(payment.id),
          method: str(payment.method),
          status: str(payment.status),
          amount: num(payment.amount),
          checkoutUrl: str(payment.checkoutUrl) || null,
          change: payment.change == null ? null : num(payment.change),
        }
      : null,
    lines,
  }
}

function billFromTable(sessionId: string, table: TableRow): SessionBillView {
  const unpaid = table.orders.filter((o) => o.paymentStatus === "Unpaid")
  const paidOrders = table.orders.filter((o) => o.paymentStatus === "Paid" || o.paymentStatus === "Refunded")
  const due = unpaid.reduce((s, o) => s + o.total, 0)
  const paid = paidOrders.reduce((s, o) => s + o.total, 0)
  return {
    mode: "order-pay",
    sessionId,
    branchId: table.branchId,
    tableCode: table.code,
    billId: null,
    fingerprint: null,
    status: due <= 0 && paid > 0 ? "PAID" : "UNPAID",
    subtotal: due + paid,
    discount: 0,
    total: due + paid,
    paid,
    due,
    qrAvailable: true,
    qrProviderCode: null,
    canCollect: due > 0,
    unavailable: false,
    unavailableMessage: null,
    payment: null,
    lines: table.orders.flatMap((o) =>
      o.lines.map((l) => ({
        orderCode: o.code,
        name: l.name,
        qty: l.qty,
        unitPrice: l.unitPrice,
        total: l.unitPrice * l.qty,
        size: l.size,
        sugar: l.sugar,
        ice: l.ice,
        toppings: l.toppings,
        note: l.note,
      })),
    ),
  }
}

async function loadBill(sessionId: string, table?: TableRow | null): Promise<SessionBillView> {
  // Soft-held / local seating seats have no BE bill resource yet — never surface "Không tải được dữ liệu".
  if (sessionId.startsWith("local-") || sessionId.startsWith("mock-session-")) {
    if (table) return billFromTable(sessionId, table)
    return {
      mode: "order-pay",
      sessionId,
      branchId: "",
      tableCode: sessionId.replace(/^local-|^mock-session-/, ""),
      billId: null,
      fingerprint: null,
      status: "UNPAID",
      subtotal: 0,
      discount: 0,
      total: 0,
      paid: 0,
      due: 0,
      qrAvailable: false,
      qrProviderCode: null,
      canCollect: false,
      unavailable: false,
      unavailableMessage: null,
      payment: null,
      lines: [],
    }
  }

  try {
    const raw = rec(await http.get<Raw>("/payments/bills", { query: { sessionId } }))
    if (str(raw.id)) return fromPaymentsBill(raw)
  } catch (e) {
    // Orders placed on the table outside a QR session (e.g. at the counter) cannot join a session bill:
    // collect them order by order instead of blocking the cashier.
    if (!isUnavailable(e) && !isLegacyTable(e) && !(e instanceof ApiError && (e.status === 404 || e.status === 400))) throw e
  }

  try {
    const raw = rec(await http.get<Raw>(`/orders/qr/sessions/${sessionId}/bill`))
    return fromOrderingBill(sessionId, str(raw.branchId) || table?.branchId || "", raw)
  } catch (e) {
    if (!isUnavailable(e) && !(e instanceof ApiError)) throw e
  }

  // Last resort: derive from the table row the cashier already has.
  if (table) {
    return billFromTable(sessionId, table)
  }

  return {
    mode: "order-pay",
    sessionId,
    branchId: "",
    tableCode: "",
    billId: null,
    fingerprint: null,
    status: "UNAVAILABLE",
    subtotal: 0,
    discount: 0,
    total: 0,
    paid: 0,
    due: 0,
    qrAvailable: false,
    qrProviderCode: null,
    canCollect: false,
    unavailable: true,
    unavailableMessage: "Máy chủ chưa mở thanh toán theo hóa đơn phiên bàn. Dùng thu theo đơn tại bàn.",
    payment: null,
    lines: [],
  }
}

export const beSessionOpsApi: SessionOpsApi = {
  async sessions(branchId?: string): Promise<TableSessionSummary[]> {
    try {
      const raw = await http.get<Raw[]>("/orders/qr/sessions", { query: branchQuery(branchId) })
      return recs(itemsOf(raw)).map(toSession)
    } catch (e) {
      if (isUnavailable(e)) return []
      throw e
    }
  },

  async sessionByTable(tableCode: string, branchId?: string): Promise<TableSessionSummary | null> {
    const rows = await beSessionOpsApi.sessions(branchId)
    const hit = rows.find((s) => s.tableCode === tableCode)
    if (hit) return hit
    // Local hold after “Ghép chỗ” when Backend seating-link is off / empty table not yet ordered.
    if (!seatingStore.heldTableCodes().includes(tableCode) && !seatingStore.groupOf(tableCode)) return null
    const t = (await ordersApi.tables()).find((x) => x.code === tableCode)
    if (!t) return null
    const now = new Date().toISOString()
    return {
      id: `local-${tableCode}`,
      branchId: t.branchId || branchId || "",
      tableId: t.dbId ?? t.id,
      tableCode,
      status: "Open",
      openedAtUtc: now,
      lastActivityAtUtc: now,
      orderCount: t.orders.length,
      due: t.orders.reduce((s, o) => s + (o.paymentStatus === "Unpaid" ? o.total : 0), 0),
      billRequestedAtUtc: t.billRequested ? now : null,
      billRequestedMethod: t.billMethod ?? null,
    }
  },

  bill: loadBill,

  async payCash(sessionId, b): Promise<SessionBillView> {
    if (b.billId && b.fingerprint) {
      try {
        const raw = rec(
          await http.post<Raw>(`/payments/bills/${b.billId}/payments/cash`, {
            sessionId,
            fingerprint: b.fingerprint,
            amountTendered: b.received,
            confirmReceived: true,
          }, { headers: { "Idempotency-Key": billKey("cash", b.fingerprint, b.received) } }),
        )
        return fromPaymentsBill(raw)
      } catch (e) {
        if (!isUnavailable(e)) throw e
      }
    }
    await ordersApi.payTable(b.tableCode, { method: "cash", received: b.received })
    const tables = await ordersApi.tables()
    return loadBill(sessionId, tables.find((t) => t.code === b.tableCode) ?? null)
  },

  async payQrStart(sessionId, b): Promise<DigitalCharge[]> {
    let billId = b.billId
    let fingerprint = b.fingerprint
    // Combined seating often opens QR without bill credentials; list APIs may also omit session ids.
    if ((!billId || !fingerprint) && !sessionId.startsWith("local-") && !sessionId.startsWith("mock-")) {
      try {
        const view = await loadBill(sessionId)
        billId = view.billId
        fingerprint = view.fingerprint
      } catch { /* fall through to tablePayStart */ }
    }
    if (billId && fingerprint) {
      try {
        const raw = rec(
          await http.post<Raw>(`/payments/bills/${billId}/payments/qr`, {
            sessionId,
            fingerprint,
            providerCode: b.provider,
          }, { headers: { "Idempotency-Key": billKey("qr", fingerprint, b.provider) } }),
        )
        const payment = rec(raw.payment)
        if (str(payment.id)) {
          const bankQr = str(payment.bankQrPayload || raw.bankQrPayload || payment.qrCode)
          return [
            {
              id: str(payment.id),
              orderId: sessionId,
              orderCode: str(raw.quote ? rec(raw.quote).tableCode : b.tableCode) || `Bàn ${b.tableCode}`,
              amount: num(payment.amount ?? rec(raw.quote).total),
              state: str(payment.status).toUpperCase() === "SUCCEEDED" ? "Paid" : "Pending",
              checkoutUrl: str(payment.checkoutUrl),
              reference: str(payment.transactionRef),
              bankQrPayload: bankQr || null,
              bankQrFormat: bankQr ? "VietQR-EMV" : null,
              bankName: str(payment.bankName) || null,
              accountName: str(payment.accountName) || null,
              accountNumber: str(payment.accountNumber) || null,
              billId,
            },
          ]
        }
      } catch (e) {
        // Do not fall back to per-order PayOS: that hits billing.session_required and confuses the cashier.
        if (e instanceof ApiError && (e.status === 503 || e.code === "dependency_unavailable")) {
          throw new ApiError(503, "PayOS cho hóa đơn phiên chưa sẵn sàng trên máy chủ. Thu tiền mặt, hoặc nhờ quản trị viên bật PayOS cho hóa đơn của nhân viên.", e.code ?? "dependency_unavailable")
        }
        if (!isUnavailable(e)) throw e
      }
    }
    return ordersApi.tablePayStart(b.tableCode, b.provider)
  },

  async closeEligibility(sessionId): Promise<SessionCloseEligibility> {
    try {
      const raw = rec(await http.get<Raw>(`/orders/qr/sessions/${sessionId}/close-eligibility`))
      return {
        sessionId: str(raw.sessionId, sessionId),
        canClose: Boolean(raw.canClose),
        unservedCount: num(raw.unservedCount ?? raw.unserved),
        reasons: Array.isArray(raw.reasons) ? raw.reasons.map(String) : [],
      }
    } catch (e) {
      if (isUnavailable(e)) return { sessionId, canClose: true, unservedCount: 0, reasons: [] }
      throw e
    }
  },

  async closeSession(sessionId, tableCode): Promise<void> {
    // Deliver Ready tickets + free Occupied seat first (staff confirmed hand-over).
    await ordersApi.completeTable(tableCode)
    try {
      await http.post(`/orders/qr/sessions/${sessionId}/close`, {})
    } catch (e) {
      // SessionBilling off / still unserved in domain: close returns 409; seat already freed.
      if (!isUnavailable(e) && !(e instanceof ApiError && e.status === 409)) throw e
    }
  },

  async transfer(sessionId, b): Promise<{ tableCode: string; syncStatus: string }> {
    const raw = rec(
      await http.post<Raw>(`/orders/qr/sessions/${sessionId}/transfer`, {
        expectedTableId: b.expectedTableId,
        targetQrToken: b.targetQrToken,
      }),
    )
    return { tableCode: str(raw.tableCode), syncStatus: str(raw.syncStatus, "COMPLETED") }
  },

  async collections(branchId, from, to): Promise<CashierCollections> {
    try {
      const raw = rec(await http.get<Raw>("/reporting/collections", { query: { branchId, from, to } }))
      // The receipt inbox answers `cashCollected` / `qrCollected` / `otherCollected` and the confirmed receipts themselves.
      const rows = recs(raw.rows).map((r) => ({
        eventId: str(r.eventId),
        billId: str(r.billId) || null,
        orderId: str(r.orderId) || null,
        method: str(r.method),
        amount: num(r.amount),
        paidAtUtc: str(r.paidAtUtc),
        reference: str(r.reference),
        recovered: bool(r.recovered),
      }))
      return {
        branchId: str(raw.branchId, branchId),
        from,
        to,
        total: num(raw.confirmedCollected),
        cashTotal: num(raw.cashCollected),
        qrTotal: num(raw.qrCollected),
        otherTotal: num(raw.otherCollected),
        receiptCount: num(raw.transactions),
        rows,
        hasMore: bool(raw.hasMore),
        unavailable: false,
      }
    } catch (e) {
      if (isUnavailable(e)) {
        return {
          branchId, from, to, total: 0, cashTotal: 0, qrTotal: 0, otherTotal: 0,
          receiptCount: 0, rows: [], hasMore: false, unavailable: true,
        }
      }
      throw e
    }
  },

  async pendingBills(branchId?: string): Promise<CashierPendingBill[]> {
    const sessions = await beSessionOpsApi.sessions(branchId)
    const open = sessions.filter((s) => s.status === "Open" && s.due > 0)
    return open.map((s) => ({
      sessionId: s.id,
      tableCode: s.tableCode,
      tableId: s.tableId,
      due: s.due,
      openedAtUtc: s.openedAtUtc,
      billRequested: !!s.billRequestedAtUtc,
      billMethod: s.billRequestedMethod,
    }))
  },

  async transferHistory(sessionId: string): Promise<TransferHistoryRow[]> {
    try {
      const raw = await http.get<Raw[]>(`/orders/qr/sessions/${sessionId}/transfers`)
      return recs(itemsOf(raw)).map((r) => ({
        id: str(r.id),
        sessionId: str(r.sessionId, sessionId),
        sourceCode: str(r.sourceCode),
        tableCode: str(r.tableCode),
        createdAtUtc: str(r.createdAtUtc),
        syncStatus: str(r.syncStatus, "COMPLETED"),
      }))
    } catch (e) {
      if (isUnavailable(e)) return []
      throw e
    }
  },

  async seatingLink(sessionId: string): Promise<SeatingLinkView> {
    try {
      return toSeating(sessionId, rec(await http.get<Raw>(`/orders/qr/sessions/${sessionId}/seating-link`)))
    } catch (e) {
      if (isUnavailable(e)) {
        // Backend flag off — use local seating store so counter can still ghép chỗ.
        return { ...seatingStore.viewFor(sessionId, ""), unavailable: false }
      }
      throw e
    }
  },

  async linkSeating(sessionId: string, targetSessionId: string, billMode: SeatingBillMode = "separate"): Promise<SeatingLinkView> {
    const linkLocal = async (): Promise<SeatingLinkView> => {
      const sessions = await beSessionOpsApi.sessions().catch(() => [] as TableSessionSummary[])
      const host = sessions.find((s) => s.id === sessionId)
      const target = sessions.find((s) => s.id === targetSessionId)
      const tables = await ordersApi.tables()
      const hostTable =
        tables.find((t) => t.code === host?.tableCode) ??
        tables.find((t) => t.code === sessionId.replace(/^(local-|mock-session-)/, ""))
      const targetTable =
        tables.find((t) => t.code === target?.tableCode) ??
        tables.find((t) => t.code === targetSessionId.replace(/^(local-|mock-session-)/, ""))
      if (!hostTable || !targetTable) throw new Error("Không tìm thấy bàn để ghép.")
      const hostMember = {
        sessionId: host?.id ?? (sessionId.startsWith("local-") || sessionId.startsWith("mock-session-") ? sessionId : `local-${hostTable.code}`),
        tableId: hostTable.dbId ?? hostTable.id,
        tableCode: hostTable.code,
      }
      const targetMember = {
        sessionId: target?.id ?? (targetSessionId.startsWith("local-") || targetSessionId.startsWith("mock-session-") ? targetSessionId : `local-${targetTable.code}`),
        tableId: targetTable.dbId ?? targetTable.id,
        tableCode: targetTable.code,
      }
      seatingStore.holdTable(hostTable.code)
      seatingStore.holdTable(targetTable.code)
      const g = seatingStore.link({ host: hostMember, targets: [targetMember], billMode })
      return { sessionId: hostMember.sessionId, groupId: g.groupId, members: g.members, billMode: g.billMode, unavailable: false }
    }

    if (sessionId.startsWith("local-") || targetSessionId.startsWith("local-")) return linkLocal()

    try {
      const view = toSeating(
        sessionId,
        rec(await http.post<Raw>(`/orders/qr/sessions/${sessionId}/seating-link`, { targetSessionId })),
      )
      if (view.members.length >= 2) {
        const host = view.members.find((m) => m.sessionId === sessionId) ?? view.members[0]!
        const targets = view.members.filter((m) => m.sessionId !== host.sessionId)
        seatingStore.link({ host, targets, billMode })
      } else if (view.members[0]) {
        seatingStore.setBillMode(view.members[0].tableCode, billMode)
      }
      return { ...view, billMode }
    } catch (e) {
      if (!isUnavailable(e)) throw e
      return linkLocal()
    }
  },

  async unlinkSeating(sessionId: string): Promise<SeatingLinkView> {
    try {
      const view = toSeating(sessionId, rec(await http.delete<Raw>(`/orders/qr/sessions/${sessionId}/seating-link`)))
      const code = view.members[0]?.tableCode
      if (code) seatingStore.unlink(code)
      else {
        const g = seatingStore.groupBySession(sessionId)
        if (g?.members[0]) seatingStore.unlink(g.members[0].tableCode)
      }
      return { ...view, billMode: null }
    } catch (e) {
      if (!isUnavailable(e)) throw e
      const g = seatingStore.groupBySession(sessionId)
      const code = g?.members.find((m) => m.sessionId === sessionId)?.tableCode ?? g?.members[0]?.tableCode
      if (code) seatingStore.unlink(code)
      return { sessionId, groupId: null, members: [], billMode: null, unavailable: false }
    }
  },

  async dissolveSeating(sessionId: string): Promise<SeatingLinkView> {
    const g = seatingStore.groupBySession(sessionId)
    const members = g?.members ?? []
    // Best-effort: unlink each real session on BE when seating-link is on; always clear local group.
    for (const m of members) {
      if (m.sessionId.startsWith("local-") || m.sessionId.startsWith("mock-session-")) continue
      try {
        await http.delete(`/orders/qr/sessions/${m.sessionId}/seating-link`)
      } catch (e) {
        if (!isUnavailable(e) && !(e instanceof ApiError && (e.status === 404 || e.status === 409))) {
          /* keep dissolving locally */
        }
      }
    }
    if (g?.members[0]) seatingStore.dissolve(g.members[0].tableCode)
    else seatingStore.dissolve(sessionId.replace(/^local-/, ""))
    return { sessionId, groupId: null, members: [], billMode: null, unavailable: false }
  },

  async discount(sessionId: string): Promise<SessionDiscountView> {
    try {
      return toDiscount(sessionId, rec(await http.get<Raw>(`/orders/qr/sessions/${sessionId}/manual-discount`)))
    } catch (e) {
      if (isUnavailable(e)) {
        return {
          sessionId, branchId: "", tableCode: "", fingerprint: "", revision: 0,
          subtotal: 0, discount: 0, total: 0, canEdit: false, reasonCode: null, mode: null, value: null,
          unavailable: true, unavailableMessage: "Máy chủ chưa bật giảm giá thủ công theo phiên.",
        }
      }
      throw e
    }
  },

  async setDiscount(sessionId, b): Promise<SessionDiscountView> {
    const raw = rec(
      await http.put<Raw>(
        `/orders/qr/sessions/${sessionId}/manual-discount`,
        {
          expectedFingerprint: b.fingerprint,
          expectedRevision: b.revision,
          mode: b.mode,
          value: b.value,
          reason: b.reason,
        },
        { headers: { "Idempotency-Key": idemKey() } },
      ),
    )
    return toDiscount(sessionId, raw)
  },

  async splitPlan(billId: string, sessionId: string): Promise<SplitPlanView> {
    try {
      return toSplit(rec(await http.get<Raw>(`/payments/bills/${billId}/split-plan`, { query: { sessionId } })))
    } catch (e) {
      if (isUnavailable(e)) {
        return {
          billId, sessionId, version: 0, fingerprint: "", editable: false, unavailable: true,
          unavailableMessage: "Máy chủ chưa bật tách hóa đơn nháp (SplitBill).",
          lines: [], groups: [], allocatedSubtotal: 0, unallocatedSubtotal: 0, allocationComplete: false,
          paymentBlockedReason: "Chỉ nhóm nháp — chưa thu tiền theo nhóm.",
        }
      }
      throw e
    }
  },

  async saveSplitPlan(billId, body): Promise<SplitPlanView> {
    const raw = rec(
      await http.put<Raw>(
        `/payments/bills/${billId}/split-plan`,
        {
          sessionId: body.sessionId,
          version: body.version,
          fingerprint: body.fingerprint,
          groups: body.groups,
        },
        { headers: { "Idempotency-Key": idemKey() } },
      ),
    )
    return toSplit(raw)
  },
}
