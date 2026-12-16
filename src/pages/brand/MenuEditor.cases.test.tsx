// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { BranchDto } from "../../lib/api/identity"
import type { Product } from "../../lib/api/brand"
import { MenuEditor } from "./MenuEditor"

/**
 * FE-MAP-013/014. seedPricing is private, so it is observed through the form it seeds.
 * Oracle: CURRENT SOURCE BEHAVIOUR.
 */

afterEach(cleanup)

const branches = [{ id: "b1", name: "Q1" }, { id: "b2", name: "Q3" }] as BranchDto[]
const product = (over: Partial<Product>): Product => ({
  id: "p1", branchId: "b1", name: "Latte", category: "Cà phê", description: "", basePrice: 30_000, branchPrices: {},
  publishedBranchIds: ["b1", "b2"], sizes: [], sugarLevels: [], iceLevels: [], toppings: [], published: true, dirty: false, soldOutAt: [], ...over,
})
const open = (value: Product | null) =>
  render(<MenuEditor product={value} branches={branches} saving={false} serverError={null} onSave={vi.fn()} onClose={vi.fn()} />)
const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value
const sizeNames = () => screen.getAllByLabelText<HTMLInputElement>("Tên kích cỡ").map((i) => i.value)

describe("AT-FE-04 seedPricing", () => {
  it("FE-MAP-013 [N] no product gives the default form; a product seeds base, size and branch prices", () => {
    open(null)
    expect(value("Giá niêm yết (₫)")).toBe("")
    expect(sizeNames()).toEqual(["S"])
    expect(value("Giá niêm yết riêng tại Q1")).toBe("")
    cleanup()

    open(product({ sizes: [{ id: "l", label: "L", priceDelta: 8_000 }, { id: "m", label: "M", priceDelta: 3_000 }], branchPrices: { b1: 32_000 } }))
    expect(value("Giá niêm yết (₫)")).toBe("33000")
    expect(sizeNames()).toEqual(["M", "L"])
    expect(value("Cộng thêm cỡ L")).toBe("5000")
    expect(value("Giá niêm yết riêng tại Q1")).toBe("35000")
  })

  it("FE-MAP-014 [B] a missing branch price stays empty, null and zero are written as 0", () => {
    open(product({ branchPrices: { b1: 0 } }))
    expect(value("Giá niêm yết riêng tại Q1")).toBe("0")
    expect(value("Giá niêm yết riêng tại Q3")).toBe("")
    cleanup()

    open(product({ branchPrices: { b1: null as unknown as number } }))
    expect(value("Giá niêm yết riêng tại Q1")).toBe("0")
    cleanup()

    open(product({ basePrice: 0 }))
    expect(value("Giá niêm yết (₫)")).toBe("0")
    expect(value("Giá niêm yết riêng tại Q1")).toBe("")
  })
})
