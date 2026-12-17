// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { FinanceReport } from "../../lib/api/manage"
import { OrderTypeSales, RevenueBreakdown, WeekdayChart } from "./ReportFinance"

const finance: FinanceReport = {
  from: "2026-12-11", to: "2026-12-17",
  breakdown: { listRevenue: 5_200_000, discount: 300_000, netRevenue: 4_900_000, paidOrders: 61 },
  paidThenCancelled: { orders: 2, amount: 85_000 },
  weekdays: [1, 2, 3, 4, 5, 6, 7].map((w) => ({ weekday: w, days: 1, orders: 5 + w, revenue: 400_000 + w * 60_000 })),
  orderTypes: [{ orderType: "DineIn", orders: 40, revenue: 3_100_000 }, { orderType: "Takeaway", orders: 21, revenue: 1_800_000 }],
}

afterEach(cleanup)

describe("ReportFinance", () => {
  it("shows list price, discount, money taken, staff cost and the cancelled paid orders", () => {
    render(<RevenueBreakdown finance={finance} laborCost={980_000} />)
    expect(screen.getByText("Doanh thu trước giảm giá")).toBeTruthy()
    expect(screen.getByText("Doanh thu thực thu")).toBeTruthy()
    expect(screen.getByText(/so với doanh thu thực thu/)).toBeTruthy()
    expect(screen.getByText(/2 đơn đã thu tiền rồi hủy/)).toBeTruthy()
  })

  it("leaves out the staff line and the cancelled note when there is nothing to show", () => {
    render(<RevenueBreakdown finance={{ ...finance, paidThenCancelled: { orders: 0, amount: 0 } }} laborCost={null} />)
    expect(screen.queryByText("Chi phí nhân sự")).toBeNull()
    expect(screen.queryByText(/đã thu tiền rồi hủy/)).toBeNull()
  })

  it("names an order type that has no name", () => {
    render(<OrderTypeSales rows={[{ orderType: "", orders: 1, revenue: 122_000 }]} />)
    expect(screen.getByText("Chưa rõ loại")).toBeTruthy()
  })

  it("lists revenue and share per order type, and renders the weekday chart", () => {
    render(<><OrderTypeSales rows={finance.orderTypes} /><WeekdayChart finance={finance} /></>)
    expect(screen.getByText("Tại chỗ")).toBeTruthy()
    expect(screen.getByText("63,3%")).toBeTruthy()
    expect(screen.getByText("Mang đi")).toBeTruthy()
  })
})
