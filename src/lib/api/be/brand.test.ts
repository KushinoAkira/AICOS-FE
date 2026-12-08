import { describe, expect, it } from "vitest"
import { toProduct } from "./brand"

describe("toProduct", () => {
  it("maps option groups, category, publication and branch prices", () => {
    expect(
      toProduct(
        {
          id: "drink-1",
          name: "Latte",
          categoryId: "cat-1",
          basePrice: 40000,
          isActive: false,
          optionGroups: [
            {
              kind: "Size",
              options: [{ id: "large", name: "Large", priceDelta: 10000 }],
            },
            { kind: "Sugar", options: [{ id: "half", name: "50%" }] },
            { kind: "Ice", options: [{ id: "less", name: "Less" }] },
            {
              kind: "Topping",
              options: [{ id: "pearl", name: "Pearl", priceDelta: 7000 }],
            },
          ],
        },
        new Map([["cat-1", "Coffee"]]),
        ["branch-1"],
        { "branch-1": 45000 },
      ),
    ).toMatchObject({
      id: "drink-1",
      name: "Latte",
      category: "Coffee",
      basePrice: 40000,
      branchPrices: { "branch-1": 45000 },
      publishedBranchIds: ["branch-1"],
      sizes: [{ id: "large", label: "Large", priceDelta: 10000 }],
      sugarLevels: ["50%"],
      iceLevels: ["Less"],
      toppings: [{ id: "pearl", label: "Pearl", priceDelta: 7000 }],
      published: true,
      dirty: false,
    })
  })

  it("uses source defaults for absent optional raw fields", () => {
    expect(toProduct({ id: "p" }, new Map())).toMatchObject({
      id: "p",
      name: "",
      category: "",
      description: "",
      basePrice: 0,
      branchPrices: {},
      sizes: [],
      sugarLevels: [],
      iceLevels: [],
      toppings: [],
      published: true,
      dirty: false,
      soldOutAt: [],
    })
  })
})
