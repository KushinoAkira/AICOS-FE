import { describe, expect, it } from "vitest"
import { toAiMenuItems } from "./aiMenu"

describe("toAiMenuItems", () => {
  it("maps available product fields and excludes sold-out products", () => {
    expect(
      toAiMenuItems([
        {
          id: "coffee-1",
          name: "Latte",
          basePrice: 42000,
          category: "coffee",
          description: "Milk coffee",
          tags: ["coffee"],
          sizes: [{ label: "Large", priceDelta: 8000 }],
          sugarLevels: ["50%"],
          iceLevels: ["Less"],
          toppings: [{ label: "Pearl", priceDelta: 7000 }],
        },
        { id: "sold-out", name: "Tea", price: 30000, soldOut: true },
      ]),
    ).toEqual([
      {
        id: "coffee-1",
        name: "Latte",
        price: 42000,
        category: "coffee",
        description: "Milk coffee",
        tags: ["coffee"],
        sizes: [{ label: "Large", priceDelta: 8000 }],
        sugarLevels: ["50%"],
        iceLevels: ["Less"],
        toppings: [{ label: "Pearl", priceDelta: 7000 }],
      },
    ])
  })

  it("uses price/category fallbacks and omits absent optional values", () => {
    expect(
      toAiMenuItems([
        {
          id: "p",
          name: "Drink",
          price: 0,
          basePrice: 25000,
          category: "Tea",
          categoryName: "",
        },
        { id: "q", name: "No price" },
      ]),
    ).toEqual([
      {
        id: "p",
        name: "Drink",
        price: 0,
        category: "",
        description: undefined,
        tags: undefined,
        sizes: undefined,
        sugarLevels: undefined,
        iceLevels: undefined,
        toppings: undefined,
      },
      {
        id: "q",
        name: "No price",
        price: 0,
        category: undefined,
        description: undefined,
        tags: undefined,
        sizes: undefined,
        sugarLevels: undefined,
        iceLevels: undefined,
        toppings: undefined,
      },
    ])
  })

  it("returns an empty snapshot for an empty product list", () => {
    expect(toAiMenuItems([])).toEqual([])
  })
})
