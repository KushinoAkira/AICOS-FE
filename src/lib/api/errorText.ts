const VIETNAMESE = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i

const BY_CODE: Record<string, string> = {
  validation_failed: "Thông tin chưa hợp lệ. Hãy kiểm tra lại các ô báo lỗi.",
  not_found: "Không tìm thấy dữ liệu.",
  forbidden: "Bạn không có quyền thực hiện thao tác này.",
  unauthorized: "Bạn cần đăng nhập để tiếp tục.",
  conflict: "Dữ liệu bị trùng hoặc vừa được thay đổi. Hãy tải lại rồi thử lại.",
  "auth.invalid_credentials": "Email/tên đăng nhập hoặc mật khẩu chưa đúng.",
  "auth.verification_code_invalid": "Mã xác thực chưa đúng hoặc đã hết hạn.",
  "auth.email_not_verified": "Hãy xác thực email bằng mã đã gửi trước khi đăng nhập.",
  "auth.email_send_failed": "Chưa gửi được email xác thực. Hãy thử lại sau ít phút.",
  "auth.invalid_refresh_token": "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
  "auth.session_expired": "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
  "user.duplicate_email": "Email này đã được đăng ký.",
  "user.duplicate_username": "Tên đăng nhập này đã được sử dụng.",
  "tenant.duplicate_code": "Mã thương hiệu này đã được sử dụng.",
  "tenant.awaiting_payment": "Thương hiệu sẽ mở sau khi phí gói được thanh toán.",
  "tenant.pending_approval": "Đăng ký thương hiệu đang chờ duyệt.",
  "tenant.rejected": "Đăng ký thương hiệu đã bị từ chối.",
  "tenant.suspended": "Thương hiệu đang bị tạm ngưng.",
  "tenant.deleted": "Thương hiệu này đã bị xóa.",
  dependency_unavailable: "Dịch vụ tạm thời chưa phản hồi. Hãy thử lại sau.",
}

export function statusMessage(status: number): string {
  if (status === 400 || status === 422) return "Thông tin chưa hợp lệ. Hãy kiểm tra lại."
  if (status === 401) return "Bạn cần đăng nhập để tiếp tục."
  if (status === 403) return "Bạn không có quyền thực hiện thao tác này."
  if (status === 404) return "Không tìm thấy dữ liệu."
  if (status === 409) return "Dữ liệu bị trùng hoặc vừa được thay đổi. Hãy tải lại rồi thử lại."
  if (status === 429) return "Bạn thao tác quá nhanh. Hãy đợi một chút rồi thử lại."
  if (status >= 500) return "Hệ thống đang gặp sự cố. Hãy thử lại sau."
  return `Yêu cầu thất bại (${status})`
}

export function isVietnamese(text: string | undefined | null): text is string {
  return !!text && VIETNAMESE.test(text)
}

/** Keeps the server's wording when it is already Vietnamese; otherwise says it in Vietnamese by error code, then by status. */
export function vietnameseError(text: string | undefined, code: string | undefined, status: number): string {
  if (isVietnamese(text)) return text
  if (code && BY_CODE[code]) return BY_CODE[code]
  return statusMessage(status)
}
