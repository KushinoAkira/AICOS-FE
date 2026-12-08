import { describe, expect, it } from "vitest"
import { ApiError } from "./api/http"
import { toProduct } from "./api/be/brand"
import { indexOptions, optionIdsOf, optionOf } from "./api/be/optionIndex"
import { toAiMenuItems } from "./aiMenu"

/**
 * Approved Test Case IDs FE-MAP-001..012 (FE-UT-09 toProduct — be/brand.ts:21; FE-UT-10 toAiMenuItems — aiMenu.ts:4;
 * AT-FE-01..03 indexOptions/optionOf/optionIdsOf — be/optionIndex.ts:12-25). Oracle: SOURCE CONTRACT (view-model mapping only;
 * the backend stays the price authority). FE-MAP-013/014 (seedPricing, not exported) are tested through the MenuEditor form in pages/brand/MenuEditor.cases.test.tsx.
 */

const raw = {
  id: "p1", name: "Bạc xỉu", categoryId: "c1", description: "Ngọt", imageUrl: "https://img.invalid/p1.png", basePrice: 30_000, branchId: "b1", isActive: false,
  optionGroups: [
    { kind: "Size", options: [{ id: "s1", name: "M", priceDelta: 0 }, { id: "s2", name: "L", priceDelta: 5_000 }] },
    { kind: "sugar", options: [{ id: "g1", name: "50%" }] },
    { kind: "ICE", options: [{ id: "i1", name: "Ít đá" }] },
    { kind: "Topping", options: [{ name: "Trân châu", priceDelta: 8_000 }] },
  ],
  branchPrices: [{ branchId: "b2", price: 33_000 }],
  soldOutBranchIds: ["b3"],
}

describe("FE-UT-09 toProduct", () => {
  it("FE-MAP-001 [N] a complete raw product maps category, option groups, branch publishing and prices", () => {
    const p = toProduct(raw, new Map([["c1", "Cà phê"]]), ["b1"])
    expect(p).toEqual({
      id: "p1", name: "Bạc xỉu", category: "Cà phê", description: "Ngọt", imageUrl: "https://img.invalid/p1.png", basePrice: 30_000, branchId: "b1",
      branchPrices: { b2: 33_000 }, publishedBranchIds: ["b1"],
      sizes: [{ id: "s1", label: "M", priceDelta: 0 }, { id: "s2", label: "L", priceDelta: 5_000 }],
      sugarLevels: ["50%"], iceLevels: ["Ít đá"], toppings: [{ id: "Trân châu", label: "Trân châu", priceDelta: 8_000 }],
      published: true, dirty: false, soldOutAt: ["b3"],
    })
  })

  it("FE-MAP-002 [A] absent optional fields take the observed defaults", () => {
    const p = toProduct({ id: 7 }, new Map())
    expect(p).toMatchObject({
      id: "7", name: "", category: "", description: "", imageUrl: undefined, basePrice: 0, branchPrices: {}, publishedBranchIds: [],
      sizes: [], sugarLevels: [], iceLevels: [], toppings: [], published: true, soldOutAt: [],
    })
  })

  it("FE-MAP-003 [B] explicit branch prices replace the raw ones; without them the raw list is used", () => {
    expect(toProduct(raw, new Map(), [], { b9: 40_000 }).branchPrices).toEqual({ b9: 40_000 })
    expect(toProduct(raw, new Map(), [], {}).branchPrices).toEqual({ b2: 33_000 })
  })
})

describe("FE-UT-10 toAiMenuItems", () => {
  it("FE-MAP-004 [N] complete product fields map to the AI menu snapshot", () => {
    expect(toAiMenuItems([{
      id: "p1", name: "Trà đào", price: 35_000, categoryName: "Trà", category: "x", description: "Thơm", tags: ["mát"],
      sizes: [{ label: "L", priceDelta: 5_000 }], sugarLevels: ["50%"], iceLevels: ["Ít"], toppings: [{ label: "Đào", priceDelta: 6_000 }],
    }])).toEqual([{
      id: "p1", name: "Trà đào", price: 35_000, category: "Trà", description: "Thơm", tags: ["mát"],
      sizes: [{ label: "L", priceDelta: 5_000 }], sugarLevels: ["50%"], iceLevels: ["Ít"], toppings: [{ label: "Đào", priceDelta: 6_000 }],
    }])
  })

  it("FE-MAP-005 [A] nullish description, tags and options become undefined and sold-out items are dropped", () => {
    expect(toAiMenuItems([
      { id: "p1", name: "A", description: null, tags: null, category: null, categoryName: null },
      { id: "p2", name: "B", soldOut: true },
    ])).toEqual([{ id: "p1", name: "A", price: 0, category: undefined, description: undefined, tags: undefined, sizes: undefined, sugarLevels: undefined, iceLevels: undefined, toppings: undefined }])
  })

  it("FE-MAP-006 [B] an empty list gives an empty snapshot; price falls back from price to basePrice to 0", () => {
    expect(toAiMenuItems([])).toEqual([])
    expect(toAiMenuItems([{ id: "a", name: "a", basePrice: 20_000 }, { id: "b", name: "b", price: 0, basePrice: 9 }]).map((m) => m.price)).toEqual([20_000, 0])
  })
})

describe("AT-FE-01..03 option index", () => {
  const product = { id: "cases-p1", optionGroups: [{ kind: "Size", options: [{ id: "opt-m", name: "M" }] }, { kind: "Topping", options: [{ id: "opt-tc", name: "Trân châu" }] }] }

  it("FE-MAP-007 [N] indexOptions indexes every option of every group", () => {
    indexOptions(product)
    expect(optionOf("opt-m")).toEqual({ kind: "size", label: "M" })
    expect(optionOf("opt-tc")).toEqual({ kind: "topping", label: "Trân châu" })
  })

  // Duplicate-option policy is NEEDS_CLARIFICATION and is not asserted.
  it("FE-MAP-008 [A] a product without option groups or with a malformed group indexes nothing", () => {
    indexOptions({ id: "cases-empty" })
    indexOptions({ id: "cases-bad", optionGroups: "nope" })
    indexOptions({ id: "cases-bad2", optionGroups: [{ kind: "Size", options: null }] })
    expect(optionIdsOf({ productId: "cases-empty", size: "", sugar: "", ice: "", toppings: [] } as never)).toEqual([])
  })

  it("FE-MAP-009 [N] optionOf returns kind and label for a known id and undefined for an unknown one", () => {
    indexOptions(product)
    expect(optionOf("opt-m")).toEqual({ kind: "size", label: "M" })
    expect(optionOf("opt-none")).toBeUndefined()
  })

  it("FE-MAP-010 [B] optionOf with an empty id or a different case is not found", () => {
    indexOptions(product)
    expect(optionOf("")).toBeUndefined()
    expect(optionOf("OPT-M")).toBeUndefined()
  })

  it("FE-MAP-011 [N] optionIdsOf maps the chosen labels to option ids", () => {
    indexOptions(product)
    expect(optionIdsOf({ productId: "cases-p1", size: "M", sugar: "", ice: "", toppings: ["Trân châu"] } as never)).toEqual(["opt-m", "opt-tc"])
  })

  it("FE-MAP-012 [A] an unresolved chosen label raises ApiError 422 option_unknown", () => {
    indexOptions(product)
    let error: unknown
    try { optionIdsOf({ productId: "cases-p1", size: "XL", sugar: "", ice: "", toppings: [] } as never) } catch (e) { error = e }
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 422, code: "option_unknown" })
  })
})
