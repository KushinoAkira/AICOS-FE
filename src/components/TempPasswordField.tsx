import { useState } from "react"
import { generateTempPassword } from "../lib/password"
import { controlClass } from "./ui/Field"
import { useToast } from "../context/ToastContext"

export function TempPasswordField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { showToast } = useToast()
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      showToast("Không sao chép được", "error")
    }
  }

  return (
    <div>
      <label htmlFor="temp-password" className="mb-1.5 block text-sm font-medium text-text-primary">Mật khẩu tạm</label>
      <div className="flex gap-2">
        <input id="temp-password" readOnly value={value} onFocus={(e) => e.currentTarget.select()} className={`${controlClass} font-mono tracking-wide`} />
        <button type="button" onClick={copy} className="min-h-11 shrink-0 rounded-full border border-border px-4 text-sm font-medium text-text-primary hover:bg-surface-muted">{copied ? "Đã chép" : "Sao chép"}</button>
        <button type="button" onClick={() => onChange(generateTempPassword())} className="min-h-11 shrink-0 rounded-full border border-border px-4 text-sm font-medium text-text-primary hover:bg-surface-muted">Sinh lại</button>
      </div>
      <p className="mt-1 text-xs text-text-secondary">Nhân viên phải đổi ở lần đăng nhập đầu.</p>
    </div>
  )
}
