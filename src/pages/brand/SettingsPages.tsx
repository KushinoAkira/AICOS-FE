import { PageFrame } from "../../components/PageFrame"
import { SettingsForm } from "../../components/SettingsForm"
import { brandApi, type CancelPolicy, type LoyaltySettings, type MerchantSettings, type PayRules, type PickupSettings } from "../../lib/api/brand"
import type { Page } from "../../App"
import { env } from "../../config/env"

interface P { navigate: (p: Page) => void }

const ALL_PICKUP_FIELDS = [
  { key: "slotMinutes", label: "Độ dài mỗi khung giờ", kind: "number", suffix: "phút", min: 5, max: 60 },
  { key: "capacityPerSlot", label: "Số đơn tối đa mỗi khung giờ", kind: "number", suffix: "đơn", min: 1, max: 200, hint: "Quá số này khung giờ hiển thị Đầy." },
  { key: "cutoffMinutes", label: "Giờ chốt đặt (trước giờ nhận)", kind: "number", suffix: "phút", min: 0, max: 240, hint: "Sau mốc này khách không đặt thêm cho khung giờ đó." },
  { key: "lockMinutes", label: "Khóa hủy/đổi giờ (trước giờ nhận)", kind: "number", suffix: "phút", min: 0, max: 240, hint: "Sau mốc này khách không thể hủy hoặc đổi giờ." },
] as const

/** The backend has no lock time in the pickup settings (cancelling and changing the time follow the cancellation policy page), so only the mock data shows it. */
export const PICKUP_FIELDS = env.useMock ? ALL_PICKUP_FIELDS : ALL_PICKUP_FIELDS.filter((f) => f.key !== "lockMinutes")

export const pickupRule = (v: PickupSettings) => (env.useMock && v.lockMinutes < v.cutoffMinutes ? "Mốc khóa hủy phải lớn hơn hoặc bằng giờ chốt đặt." : null)

export function BrandPickup({ navigate }: P) {
  return (
    <PageFrame page="brand-pickup" navigate={navigate} uc="UC-21" title="Khung giờ lấy hàng mặc định" subtitle="Áp dụng cho mọi chi nhánh. Quản lý chi nhánh có thể ghi đè riêng.">
      <SettingsForm<PickupSettings> queryKey={["brand", "pickup"]} load={brandApi.pickupDefault} save={brandApi.savePickupDefault} fields={[...PICKUP_FIELDS]} validate={pickupRule} />
    </PageFrame>
  )
}

export function BrandLoyalty({ navigate }: P) {
  return (
    <PageFrame page="brand-loyalty" navigate={navigate} uc="UC-16" title="Chương trình tích điểm" subtitle="Điểm chỉ được cộng khi đơn hoàn tất và đã thanh toán; đơn hủy/hoàn sẽ đảo điểm.">
      <SettingsForm<LoyaltySettings>
        queryKey={["brand", "loyalty"]} load={brandApi.loyalty} save={brandApi.saveLoyalty}
        note="Khách đổi điểm thành mã giảm giá theo tỷ lệ bên dưới."
        fields={[
          { key: "earnPer10k", label: "Điểm cộng cho mỗi 10.000 ₫", kind: "number", suffix: "điểm", min: 0, max: 100 },
          { key: "redeemPoints", label: "Số điểm cần để đổi 1 mã giảm giá", kind: "number", suffix: "điểm", min: 1 },
          { key: "voucherValue", label: "Giá trị mỗi mã giảm giá đổi điểm", kind: "number", suffix: "₫", min: 1000 },
          { key: "expiryMonths", label: "Điểm hết hạn sau", kind: "number", suffix: "tháng", min: 1, max: 60 },
        ]}
      />
    </PageFrame>
  )
}

export function BrandCancelPolicy({ navigate }: P) {
  return (
    <PageFrame page="brand-cancel-policy" navigate={navigate} uc="UC-18" title="Chính sách hủy và hoàn tiền" subtitle="Áp dụng cho đơn mang đi đặt trước. Hoàn một phần đảo điểm theo tỷ lệ số tiền hoàn.">
      <SettingsForm<CancelPolicy>
        queryKey={["brand", "cancel"]} load={brandApi.cancelPolicy} save={brandApi.saveCancelPolicy}
        fields={[
          { key: "freeCancelBeforeMinutes", label: "Hủy miễn phí trước giờ nhận", kind: "number", suffix: "phút", min: 0, max: 1440 },
          { key: "refundPercentAfterLock", label: "Tỷ lệ hoàn sau mốc khóa", kind: "number", suffix: "%", min: 0, max: 100 },
          { key: "autoRefund", label: "Tự động hoàn khi nằm trong chính sách", kind: "boolean", hint: "Tắt thì mọi hoàn tiền cần quản lý duyệt." },
          { key: "exceptionNeedsApproval", label: "Ngoại lệ cần quản lý chi nhánh duyệt", kind: "boolean" },
        ]}
      />
    </PageFrame>
  )
}

export function BrandPayRules({ navigate }: P) {
  return (
    <PageFrame page="brand-pay-rules" navigate={navigate} uc="UC-19" title="Cấu hình lương" subtitle="Quy tắc tính lương cho mọi chi nhánh của thương hiệu.">
      <SettingsForm<PayRules>
        queryKey={["brand", "pay"]} load={brandApi.payRules} save={brandApi.savePayRules}
        fields={[
          { key: "fullTimeDailyRate", label: "Toàn thời gian chưa có lương cơ bản: lương theo ngày", kind: "number", suffix: "₫/ngày", min: 1, hint: "Chỉ dùng khi hồ sơ nhân viên chưa nhập lương cơ bản." },
          { key: "partTimeHourlyRate", label: "Bán thời gian: lương theo giờ", kind: "number", suffix: "₫/giờ", min: 1, hint: "Dùng khi hồ sơ nhân viên chưa nhập đơn giá giờ riêng." },
          { key: "replacementHourlyRate", label: "Ca thay thế: lương theo giờ", kind: "number", suffix: "₫/giờ", min: 1, hint: "Trả cho mỗi giờ của ca thay đã duyệt, cả toàn thời gian lẫn bán thời gian." },
          { key: "standardWorkingDays", label: "Ngày công chuẩn của tháng", kind: "number", suffix: "ngày", min: 1, max: 31, hint: "Lương cơ bản tháng chia cho số này, nhân số ngày công hưởng lương (mặc định 26)." },
          { key: "overtimeMultiplier", label: "Hệ số tăng ca ngày thường", kind: "number", suffix: "×", min: 1, max: 5, hint: "1,5 = 150% lương giờ, áp dụng cho giờ vượt 8 giờ mỗi ngày." },
          { key: "sundayOvertimeMultiplier", label: "Hệ số tăng ca Chủ nhật", kind: "number", suffix: "×", min: 1, max: 5, hint: "2 = 200%. Chưa phân biệt ngày lễ vì hệ thống chưa có lịch lễ." },
          { key: "fullTimeAllowance", label: "Phụ cấp cố định hằng tháng (toàn thời gian)", kind: "number", suffix: "₫/tháng", min: 0, hint: "Cộng cho nhân viên toàn thời gian có lương cơ bản; 0 là không có phụ cấp." },
          { key: "allowanceProrated", label: "Phụ cấp chia theo ngày công", kind: "boolean", hint: "Tắt: trả đủ phụ cấp khi có ngày công. Bật: phụ cấp × ngày công hưởng lương ÷ ngày công chuẩn." },
          { key: "insuranceEnabled", label: "Trừ bảo hiểm của nhân viên toàn thời gian", kind: "boolean", hint: "Tính trên lương cơ bản, chỉ áp dụng khi hồ sơ có lương cơ bản." },
          { key: "insuranceRatePercent", label: "Tỷ lệ bảo hiểm", kind: "number", suffix: "%", min: 0, max: 50, hint: "Mặc định 10,5% (BHXH 8%, BHYT 1,5%, BHTN 1%)." },
          { key: "lateDeductPerHour", label: "Trừ khi đi trễ", kind: "number", suffix: "₫/giờ", min: 0 },
        ]}
      />
    </PageFrame>
  )
}

export function BrandMerchant({ navigate }: P) {
  return (
    <PageFrame page="brand-merchant" navigate={navigate} uc="UC-20" title="Tài khoản nhận tiền" subtitle="Thông tin nhận tiền và phương thức thanh toán chấp nhận (giả lập/thử nghiệm).">
      <SettingsForm<MerchantSettings>
        queryKey={["brand", "merchant"]} load={brandApi.merchant} save={brandApi.saveMerchant}
        fields={[
          { key: "merchantName", label: "Tên hiển thị", kind: "text" },
          { key: "merchantId", label: "Mã đơn vị nhận tiền", kind: "text" },
          { key: "acceptCash", label: "Nhận tiền mặt", kind: "boolean" },
          { key: "acceptQr", label: "Nhận QR / ví điện tử", kind: "boolean" },
        ]}
        validate={(v) => (!v.acceptCash && !v.acceptQr ? "Cần bật ít nhất một phương thức thanh toán." : null)}
      />
    </PageFrame>
  )
}
