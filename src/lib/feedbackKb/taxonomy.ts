/** AICOS F&B aspect taxonomy (KB v2 + §22 false-positive rules) — maps PhoBERT → business codes. */

export const KB_VERSION = "aicos-fnb-kb-v2"

export type AspectCode =
  | "PRODUCT_QUALITY"
  | "PRODUCT_VARIETY"
  | "PRICE_VALUE"
  | "SERVICE_QUALITY"
  | "STAFF_ATTITUDE"
  | "WAITING_TIME"
  | "STORE_AMBIENCE"
  | "CLEANLINESS"
  | "ORDER_ACCURACY"
  | "PAYMENT"
  | "FACILITIES"
  | "DELIVERY"
  | "OVERALL"

export const ASPECT_NAME: Record<AspectCode, string> = {
  PRODUCT_QUALITY: "Chất lượng đồ uống",
  PRODUCT_VARIETY: "Đa dạng thực đơn",
  PRICE_VALUE: "Giá & giá trị",
  SERVICE_QUALITY: "Chất lượng dịch vụ",
  STAFF_ATTITUDE: "Thái độ nhân viên",
  WAITING_TIME: "Thời gian chờ",
  STORE_AMBIENCE: "Không gian cửa hàng",
  CLEANLINESS: "Vệ sinh",
  ORDER_ACCURACY: "Độ chính xác đơn",
  PAYMENT: "Thanh toán",
  FACILITIES: "Tiện ích",
  DELIVERY: "Giao hàng",
  OVERALL: "Tổng thể",
}

/** PhoBERT / rules-vi aspect keys → primary KB code. */
export const PHOBERT_TO_KB: Record<string, AspectCode> = {
  drink: "PRODUCT_QUALITY",
  service: "SERVICE_QUALITY",
  price: "PRICE_VALUE",
  ambience: "STORE_AMBIENCE",
  speed: "WAITING_TIME",
  "Đồ uống": "PRODUCT_QUALITY",
  "Phục vụ": "SERVICE_QUALITY",
  Giá: "PRICE_VALUE",
  "Không gian": "STORE_AMBIENCE",
  "Tốc độ": "WAITING_TIME",
}

export function labelOf(code: AspectCode): string {
  return ASPECT_NAME[code]
}
