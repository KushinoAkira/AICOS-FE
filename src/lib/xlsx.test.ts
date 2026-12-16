import { inflateRawSync } from "node:zlib"
import { describe, expect, it } from "vitest"
import { buildXlsx } from "./xlsx"

const dec = new TextDecoder()
const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

function readZip(b: Uint8Array) {
  const v = dv(b)
  let eocd = -1
  for (let i = b.length - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  expect(eocd).toBeGreaterThan(-1)
  const count = v.getUint16(eocd + 10, true)
  let p = v.getUint32(eocd + 16, true)
  const files = new Map<string, string>()
  for (let n = 0; n < count; n++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50)
    const method = v.getUint16(p + 10, true)
    const size = v.getUint32(p + 24, true)
    const nameLen = v.getUint16(p + 28, true)
    const extraLen = v.getUint16(p + 30, true)
    const commentLen = v.getUint16(p + 32, true)
    const local = v.getUint32(p + 42, true)
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen))
    expect(v.getUint32(local, true)).toBe(0x04034b50)
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    const raw = b.subarray(start, start + size)
    files.set(name, dec.decode(method === 8 ? inflateRawSync(raw) : raw))
    p += 46 + nameLen + extraLen + commentLen
  }
  return files
}

describe("buildXlsx", () => {
  const bytes = buildXlsx([
    { name: "Tổng quan", rows: [["Doanh thu", 1500000], ["Ghi chú <a & b>", null]] },
    { name: "Bad/Name?*[]:" + "x".repeat(40), rows: [["a", 1.5]] },
  ])

  it("starts with the zip signature PK", () => {
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
  })
  it("has a readable central directory with the expected parts", () => {
    const files = readZip(bytes)
    expect([...files.keys()]).toEqual([
      "[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml",
    ])
  })
  it("contains the sheet names (cleaned and capped at 31 chars)", () => {
    const wb = readZip(bytes).get("xl/workbook.xml")!
    expect(wb).toContain('name="Tổng quan"')
    const second = /<sheet name="([^"]*)" sheetId="2"/.exec(wb)![1]!
    expect(second.length).toBeLessThanOrEqual(31)
    expect(second).not.toMatch(/[\\/?*[\]:]/)
  })
  it("writes numbers and escaped text into the sheet", () => {
    const s1 = readZip(bytes).get("xl/worksheets/sheet1.xml")!
    expect(s1).toContain('<c r="B1"><v>1500000</v></c>')
    expect(s1).toContain("Ghi chú &lt;a &amp; b&gt;")
  })
  it("matches stored CRC-32 values", () => {
    const v = dv(bytes)
    // CRC of the first file's data: [Content_Types].xml local header at 0
    const nameLen = v.getUint16(26, true)
    const size = v.getUint32(22, true)
    const data = bytes.subarray(30 + nameLen, 30 + nameLen + size)
    let c = 0xffffffff
    for (const byte of data) { c ^= byte; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1 }
    expect((c ^ 0xffffffff) >>> 0).toBe(v.getUint32(14, true))
  })
  it("builds a default sheet for empty input", () => {
    expect(readZip(buildXlsx([])).get("xl/workbook.xml")).toContain('name="Sheet1"')
  })
})
