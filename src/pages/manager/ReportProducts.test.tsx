// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { ReportInsights } from "../../lib/api/manage"
import { TopProducts } from "./ReportProducts"

afterEach(cleanup)

const products = (n: number): ReportInsights["products"] => Array.from({ length: n }, (_, i) => ({ productId: `p${i}`, name: `Món ${i + 1}`, category: "Cà phê", qty: 100 - i, revenue: (100 - i) * 30_000 }))
const stats = (n: number): ReportInsights => ({ products: products(n), categories: [], discount: { orders: 0, amount: 0, byCode: [] }, cancelled: { orders: 0, rate: 0, value: 0, byReason: [] } })

describe("TopProducts", () => {
  it("ranks the best sellers and hides the slowest list when there are few products", () => {
    render(<TopProducts stats={stats(8)} />)
    expect(screen.getByText("Món 1")).toBeTruthy()
    expect(screen.queryByText("Bán chậm nhất")).toBeNull()
  })

  it("lists as slowest only products that are not in the ranking", () => {
    render(<TopProducts stats={stats(14)} />)
    expect(screen.getAllByText("Món 1").length).toBe(1)
    expect(screen.getAllByText("Món 10").length).toBe(1)
    expect(screen.getByText("Bán chậm nhất")).toBeTruthy()
    expect(screen.getAllByText("Món 14").length).toBe(1)
    expect(screen.getAllByText("Món 11").length).toBe(1)
  })

  it("says so when nothing was sold", () => {
    render(<TopProducts stats={stats(0)} />)
    expect(screen.getByText("Chưa có món nào được bán")).toBeTruthy()
  })
})
