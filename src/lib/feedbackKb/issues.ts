import type { AspectCode } from "./taxonomy"
import { ASPECT_NAME } from "./taxonomy"

export type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL"

export type IssueCode =
  | "OP001"
  | "OP002"
  | "OP003"
  | "OP004"
  | "OP005"
  | "OP006"
  | "OP007"
  | "OP008"
  | "OP009"
  | "OP010"
  | "OP011"
  | "OP012"
  | "OP_CRITICAL"

export interface IssueDef {
  code: IssueCode
  name: string
  aspects: AspectCode[]
  defaultSeverity: Severity
  recommendation: string
  /** Folded cue fragments that support this issue (evidence-based). */
  cues: string[]
}

/** Operational issues + recommendations (KB §7 + §10). */
export const ISSUES: IssueDef[] = [
  {
    code: "OP001",
    name: "Pha chế sai công thức",
    aspects: ["PRODUCT_QUALITY"],
    defaultSeverity: "HIGH",
    recommendation: "Kiểm tra định lượng đường / tỷ lệ nguyên liệu và quy trình pha chế trên ca gần đây.",
    cues: ["pha sai", "ngot gat", "nhat", "loang", "dang gat"],
  },
  {
    code: "OP002",
    name: "Nguyên liệu không đảm bảo",
    aspects: ["PRODUCT_QUALITY"],
    defaultSeverity: "CRITICAL",
    recommendation: "Tạm dừng món liên quan, kiểm tra nguyên liệu / hạn dùng; báo quản lý xác minh.",
    cues: ["mui thoi", "hu hong", "di vat"],
  },
  {
    code: "OP003",
    name: "Hết món ngoài dự kiến",
    aspects: ["PRODUCT_VARIETY"],
    defaultSeverity: "MEDIUM",
    recommendation: "Rà soát tồn kho và cập nhật hết hàng trên ứng dụng trước giờ cao điểm.",
    cues: ["het mon", "thieu mon", "khong co mon"],
  },
  {
    code: "OP005",
    name: "Thời gian phục vụ chậm",
    aspects: ["WAITING_TIME"],
    defaultSeverity: "HIGH",
    recommendation: "Kiểm tra thời gian xử lý đơn và năng lực pha chế giờ cao điểm; cân nhắc thêm người / ưu tiên mang đi.",
    cues: ["cho lau", "doi lau", "phuc vu cham", "ra mon lau", "cho hoi", "20 phut", "30 phut"],
  },
  {
    code: "OP006",
    name: "Nhân viên có thái độ không phù hợp",
    aspects: ["STAFF_ATTITUDE"],
    defaultSeverity: "HIGH",
    recommendation: "Xem lại quy trình chào hỏi / đào tạo thái độ; trả lời khách và nhắc ca trưởng.",
    cues: ["thai do", "kho chiu", "coc ", "lo khach", "thieu chuyen nghiep"],
  },
  {
    code: "OP007",
    name: "Không gian không sạch",
    aspects: ["CLEANLINESS"],
    defaultSeverity: "HIGH",
    recommendation: "Rà soát tần suất kiểm tra vệ sinh bàn / sàn / WC trong ca.",
    // No bare "ban" — folds «bạn bè» / «giới thiệu bạn bè» into false OP007.
    cues: ["vet ban", "ban ghe", "ban ban", "rat ban", "hoi ban", "ban qua", "khong sach", "mui hoi", "nhieu ruoi", "ve sinh kem"],
  },
  {
    code: "OP008",
    name: "Sai hoặc thiếu món",
    aspects: ["ORDER_ACCURACY"],
    defaultSeverity: "HIGH",
    recommendation: "Kiểm tra quy trình xác nhận đơn và chuyển bếp / pha chế (cỡ ly, món thêm, đường, đá).",
    cues: ["nham mon", "sai mon", "thieu mon", "sai topping", "sai size"],
  },
  {
    code: "OP009",
    name: "Lỗi thanh toán",
    aspects: ["PAYMENT"],
    defaultSeverity: "HIGH",
    recommendation: "Kiểm tra QR / máy POS và đối soát giao dịch trong ca.",
    cues: ["loi thanh toan", "qr loi", "khong quet", "hoan tien"],
  },
  {
    code: "OP010",
    name: "Thiết bị hoặc tiện ích bị hỏng",
    aspects: ["FACILITIES"],
    defaultSeverity: "MEDIUM",
    recommendation: "Kiểm tra Wi-Fi, ổ cắm, điều hòa; ghi phiếu bảo trì nếu cần.",
    cues: ["wifi yeu", "wifi cham", "het o cam", "may lanh hong", "dieu hoa"],
  },
  {
    code: "OP011",
    name: "Giao hàng chậm hoặc đổ vỡ",
    aspects: ["DELIVERY"],
    defaultSeverity: "HIGH",
    recommendation: "Rà soát đóng gói mang đi / ship và thời gian giao.",
    cues: ["giao cham", "do vo", "ship lau", "dong goi te"],
  },
  {
    code: "OP012",
    name: "Không xử lý khiếu nại",
    aspects: ["SERVICE_QUALITY"],
    defaultSeverity: "MEDIUM",
    recommendation: "Ưu tiên trả lời công khai các đánh giá ≤3 sao còn bỏ trống.",
    cues: [],
  },
]

/** Fallback recommendation by aspect when no OP cue matched. */
export const ASPECT_RECOMMENDATION: Partial<Record<AspectCode, string>> = {
  PRODUCT_QUALITY: "Kiểm tra định lượng đường và quy trình pha chế các món khách nhắc.",
  PRODUCT_VARIETY: "Đối chiếu thực đơn / hết hàng với góp ý khách về thiếu món.",
  PRICE_VALUE: "Đánh giá tương quan giá bán và chất lượng; giải thích giá trị (cỡ ly, món thêm) khi trả lời.",
  SERVICE_QUALITY: "Rà soát quy trình phục vụ và tốc độ phản hồi tại quầy.",
  STAFF_ATTITUDE: "Đào tạo thái độ phục vụ; trả lời trực tiếp góp ý liên quan nhân viên.",
  WAITING_TIME: "Kiểm tra thời gian pha chế và điều phối ca giờ cao điểm.",
  STORE_AMBIENCE: "Kiểm tra ồn, chỗ ngồi, nhạc, nhiệt độ theo khung giờ khách phàn nàn.",
  CLEANLINESS: "Tăng tần suất kiểm tra vệ sinh bàn ghế / khu vực khách.",
  ORDER_ACCURACY: "Siết xác nhận đơn trước khi pha / giao.",
  PAYMENT: "Kiểm tra luồng thanh toán QR / tiền mặt trong ca.",
  FACILITIES: "Kiểm tra Wi-Fi, ổ cắm, điều hòa.",
  DELIVERY: "Rà soát đóng gói và thời gian giao mang đi.",
  OVERALL: "Đọc nguyên văn và trả lời khách; hỏi rõ khâu cần cải thiện.",
}

export function severityTone(s: Severity): "danger" | "warn" | "ok" {
  if (s === "CRITICAL" || s === "HIGH") return "danger"
  if (s === "MEDIUM") return "warn"
  return "ok"
}

export function severityLabel(s: Severity): string {
  return ({ LOW: "Thấp", MEDIUM: "Trung bình", HIGH: "Cao", CRITICAL: "Khẩn cấp" } as const)[s]
}

export function aspectDisplay(code: AspectCode): string {
  return ASPECT_NAME[code]
}
