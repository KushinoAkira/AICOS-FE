// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { BarList } from "./ReportBars"

afterEach(cleanup)

describe("BarList", () => {
  it("draws one bar per row with its figure and share", () => {
    render(<BarList empty="Trống" rows={[{ key: "a", label: "HUNT3", value: 200, figure: "200.000 ₫", share: "60%" }, { key: "b", label: "DEMO10K", value: 100, figure: "100.000 ₫", share: "30%", detail: "7 đơn" }]} />)
    expect(screen.getByText("HUNT3")).toBeTruthy()
    expect(screen.getByText("60%")).toBeTruthy()
    expect(screen.getByText("7 đơn")).toBeTruthy()
  })
  it("shows the empty message when there are no rows", () => {
    render(<BarList empty="Trống" rows={[]} />)
    expect(screen.getByText("Trống")).toBeTruthy()
  })
})
