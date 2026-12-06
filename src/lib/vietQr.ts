/**
 * VietQR (EMVCo / NAPAS) helpers for counter QR.
 * Dynamic payload (tag 01=12) embeds amount (tag 54) so the banking app
 * fills the transfer amount — customers should not type VND by hand.
 */

function field(tag: string, value: string): string {
  return `${tag}${String(value.length).padStart(2, "0")}${value}`
}

/** CRC-16/CCITT-FALSE as EMVCo defines it. */
export function vietQrCrc(dataIncludingCrcTagAndLength: string): string {
  let crc = 0xffff
  for (let i = 0; i < dataIncludingCrcTagAndLength.length; i++) {
    crc ^= dataIncludingCrcTagAndLength.charCodeAt(i) << 8
    for (let b = 0; b < 8; b++) crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, "0")
}

const NAPAS = "A000000727"
const TRANSFER = "QRIBFTTA"

export interface VietQrDynamicInput {
  /** 6-digit bank BIN (NAPAS). */
  bin: string
  /** Receiving account number (digits). */
  account: string
  /** Amount in VND (integer, no decimals). */
  amount: number
  /** Transfer content shown in the banking app (≤ 25 ASCII letters/digits/space). */
  content: string
}

/** Demo receiving account for mock / local counter (not a live settlement account). */
export const DEMO_VIETQR = {
  bin: "970422",
  account: "0123456789",
  bankName: "MB Bank (demo)",
  accountName: "CA PHE NHA AICOS",
} as const

/** Build a dynamic VietQR payload with amount locked in. Returns null if inputs are invalid. */
export function buildVietQrDynamic(input: VietQrDynamicInput): string | null {
  const { bin, account } = input
  const amount = Math.round(input.amount)
  if (!/^\d{6}$/.test(bin)) return null
  if (!/^\d{1,19}$/.test(account)) return null
  if (!(amount > 0) || !Number.isFinite(amount)) return null
  const content = input.content.replace(/[^A-Za-z0-9 ]/g, "").slice(0, 25).trim()
  if (!content) return null

  const bank = field("00", bin) + field("01", account)
  const merchant = field("00", NAPAS) + field("01", bank) + field("02", TRANSFER)
  const amountStr = String(amount)
  const body =
    field("00", "01") +
    field("01", "12") +
    field("38", merchant) +
    field("53", "704") +
    field("54", amountStr) +
    field("58", "VN") +
    field("62", field("08", content)) +
    "6304"
  return body + vietQrCrc(body)
}

/** Short transfer content from a payment reference (banks often keep ~9–25 chars). */
export function transferContentOf(reference: string): string {
  const cleaned = reference.replace(/[^A-Za-z0-9]/g, "").toUpperCase()
  const tail = cleaned.slice(-8) || "PAY"
  return (`AICOS ${tail}`).slice(0, 25)
}
