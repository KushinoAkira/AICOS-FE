import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { PageFrame } from "../../components/PageFrame"
import { StaffPanel } from "../../components/staff/StaffChrome"
import { Button, EmptyState, KpiCard, QueryBoundary, StatusPill, chipClass, type Tone } from "../../components/ui"
import type { Page } from "../../router/pages"
import { useAuth } from "../../context/AuthContext"
import { useToast } from "../../context/ToastContext"
import { aiModelsApi, feedbackApi, type Feedback } from "../../lib/api/engage"
import { branchesApi } from "../../lib/api/identity"
import { publicApi } from "../../lib/api/platform"
import {
  commentsForAnalyze,
  sentimentLabel,
  sentimentTone,
  summarizeFeedbackAnalysis,
  type FeedbackInsightSummary,
} from "../../lib/feedbackInsights"
import { formatDateTime } from "../../lib/format"
import { orderTitle, shortOrderCode } from "../../lib/orderLabel"

type Group = "positive" | "neutral" | "negative"
/** By stars: 4 and 5 are positive, 2 and 3 neutral, 1 negative. */
const groupOf = (rating: number): Group => (rating >= 4 ? "positive" : rating >= 2 ? "neutral" : "negative")
const GROUP: Record<Group, { label: string; tone: Tone; hint: string }> = {
  positive: { label: "Tích cực", tone: "success", hint: "4 - 5 sao" },
  neutral: { label: "Trung tính", tone: "neutral", hint: "2 - 3 sao" },
  negative: { label: "Tiêu cực", tone: "danger", hint: "1 sao" },
}
type Filter = "all" | Group | 1 | 2 | 3 | 4 | 5

function StarRow({ value, size = "text-base" }: { value: number; size?: string }) {
  return (
    <span className={`${size} leading-none tracking-tight`} aria-label={`${value} sao`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={i <= value ? "text-[#E0A526]" : "text-border"}>
          ★
        </span>
      ))}
    </span>
  )
}

function AiInsightPanel({
  summary,
  loading,
  error,
  onRetry,
}: {
  summary: FeedbackInsightSummary | null
  loading: boolean
  error: string | null
  onRetry: () => void
}) {
  return (
    <StaffPanel
      title="Báo cáo AI cho quản lý"
      hint="PhoBERT đọc cảm xúc / chủ đề; cơ sở tri thức F&B gắn vấn đề vận hành, mức nghiêm trọng và đề xuất có bằng chứng cho quản lý & chủ quán."
    >
      {loading ? (
        <p className="text-sm text-text-secondary">Đang đọc và tổng hợp góp ý chữ…</p>
      ) : error ? (
        <div className="space-y-3">
          <p className="text-sm text-state-danger">{error}</p>
          <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={onRetry}>
            Thử lại
          </Button>
        </div>
      ) : !summary ? (
        <p className="text-sm text-text-secondary">Chưa có dữ liệu phân tích.</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-text-primary">{summary.headline}</p>
          {summary.available && (
            <div className="grid gap-3 sm:grid-cols-3">
              <KpiCard label="AI tích cực" value={summary.bySentiment.positive} />
              <KpiCard label="AI trung tính" value={summary.bySentiment.neutral} />
              <KpiCard
                label="AI tiêu cực"
                value={summary.bySentiment.negative}
                tone={summary.bySentiment.negative > 0 ? "danger" : "neutral"}
              />
            </div>
          )}
          {summary.topAspects.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-text-secondary">Chủ đề khách nhắc</p>
              <div className="flex flex-wrap gap-2">
                {summary.topAspects.map((a) => (
                  <StatusPill key={a.label} tone={a.negativeCount > 0 ? "danger" : "info"}>
                    {a.label} · {a.count}
                    {a.negativeCount > 0 ? ` · ${a.negativeCount} tiêu cực` : ""}
                  </StatusPill>
                ))}
              </div>
            </div>
          )}
          {summary.findings.length > 0 && (
            <div className="space-y-3">
              <p className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                Phân tích chi tiết & việc nên làm
              </p>
              {summary.findings.map((f) => (
                <article
                  key={f.title}
                  className={`rounded-[12px] border px-3.5 py-3 text-sm ${
                    f.tone === "danger"
                      ? "border-state-danger/30 bg-state-danger/5"
                      : f.tone === "warn"
                        ? "border-border/80 bg-sand/50"
                        : "border-border/70 bg-surface"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium text-text-primary">{f.title}</h3>
                    {f.severity && (
                      <StatusPill tone={f.tone === "ok" ? "info" : f.tone === "danger" ? "danger" : "pending"}>
                        {f.severity}
                      </StatusPill>
                    )}
                  </div>
                  <p className="mt-1.5 leading-relaxed text-text-secondary">{f.detail}</p>
                  {f.quotes.length > 0 && (
                    <ul className="mt-2 space-y-1.5 border-l-2 border-clay/40 pl-3">
                      {f.quotes.map((q) => (
                        <li key={q} className="text-text-primary">
                          <span className="text-text-secondary">«</span>
                          {q}
                          <span className="text-text-secondary">»</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-2.5 font-medium text-clay">→ {f.action}</p>
                </article>
              ))}
            </div>
          )}
          {summary.strengths.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-text-secondary">
                Điểm khách đang khen (giữ / nhân rộng)
              </p>
              <ul className="space-y-1.5 rounded-[12px] border border-border/70 bg-bg-warm/40 px-3 py-3 text-sm text-text-primary">
                {summary.strengths.map((line) => (
                  <li key={line} className="flex gap-2">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-espresso/50" aria-hidden />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(summary.model || summary.kbVersion) && (
            <p className="text-[11px] text-text-secondary">
              {[summary.model ? `Mô hình: ${summary.model}` : null, summary.kbVersion ? `KB: ${summary.kbVersion}` : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
      )}
    </StaffPanel>
  )
}

/** Branch manager (and brand admin): customer ratings + AI comment insights, with a reply for the customer (UC-37). */
export default function ManagerFeedback({ navigate }: { navigate: (p: Page) => void }) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const { showToast } = useToast()
  const list = useQuery({ queryKey: ["feedback", "branch"], queryFn: feedbackApi.branch })
  const branches = useQuery({ queryKey: ["branches", "active"], queryFn: branchesApi.listActive, retry: false })
  const brands = useQuery({ queryKey: ["public", "brands"], queryFn: publicApi.brands, retry: false })
  const brandName = (brands.data ?? []).find((b) => b.id === user?.tenantId)?.name ?? ""
  const branchName = (id?: string) => (branches.data ?? []).find((b) => b.id === id)?.name ?? ""
  const [filter, setFilter] = useState<Filter>("all")
  const [replying, setReplying] = useState<string | null>(null)
  const [text, setText] = useState("")

  const commented = useMemo(
    () => (list.data ? commentsForAnalyze(list.data) : []),
    [list.data],
  )
  const analyzeKey = commented.map((c) => c.id).join(",")
  const analysis = useQuery({
    queryKey: ["feedback", "ai-analyze", analyzeKey],
    enabled: commented.length > 0,
    retry: false,
    staleTime: 60_000,
    queryFn: () => aiModelsApi.analyzeFeedback(commented.map((c) => c.text)),
  })
  const insight = useMemo(() => {
    if (!list.data) return null
    if (commented.length === 0) {
      return summarizeFeedbackAnalysis(list.data, { available: false, items: [] }, commented)
    }
    if (!analysis.isSuccess) return null
    return summarizeFeedbackAnalysis(list.data, analysis.data, commented)
  }, [list.data, commented, analysis.isSuccess, analysis.data])

  const send = useMutation({
    mutationFn: (v: { id: string; reply: string }) => feedbackApi.reply(v.id, v.reply),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["feedback"] })
      setReplying(null)
      setText("")
      showToast("Đã gửi phản hồi cho khách", "success")
    },
    onError: (e) => showToast(e.message, "error"),
  })
  const open = (f: Feedback) => {
    setReplying(f.id)
    setText(f.reply ?? "")
  }

  return (
    <PageFrame
      page="manager-feedback"
      navigate={navigate}
      uc="UC-37"
      eyebrow="Theo dõi"
      title="Phản hồi khách hàng"
      subtitle="AI đọc góp ý chữ, tổng hợp cảm xúc / chủ đề và gợi ý cải thiện cho quản lý & chủ quán. Trả lời để khách thấy ở trang Đánh giá của họ."
    >
      <QueryBoundary query={list}>
        {(rows) => {
          if (rows.length === 0) {
            return <EmptyState title="Chưa có phản hồi nào" description="Phản hồi của khách sau khi nhận món sẽ xuất hiện ở đây." />
          }
          const byGroup = (g: Group) => rows.filter((r) => groupOf(r.rating) === g).length
          const byStar = (s: number) => rows.filter((r) => r.rating === s).length
          const average = rows.reduce((s, r) => s + r.rating, 0) / rows.length
          const shown = rows.filter(
            (r) => filter === "all" || (typeof filter === "number" ? r.rating === filter : groupOf(r.rating) === filter),
          )
          const chip = (active: boolean) => `inline-flex gap-1.5 ${chipClass(active, "outline")} !min-h-9`
          return (
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <KpiCard label="Phản hồi" value={rows.length} />
                <KpiCard label="Điểm trung bình" value={`${average.toFixed(1)} ★`} />
                <KpiCard label="Tích cực (4 - 5 sao)" value={byGroup("positive")} />
                <KpiCard label="Trung tính (2 - 3 sao)" value={byGroup("neutral")} />
                <KpiCard
                  label="Tiêu cực (1 sao)"
                  value={byGroup("negative")}
                  tone={byGroup("negative") > 0 ? "danger" : "neutral"}
                />
              </div>

              <AiInsightPanel
                summary={
                  insight ??
                  (commented.length === 0
                    ? summarizeFeedbackAnalysis(rows, { available: false, items: [] }, commented)
                    : null)
                }
                loading={commented.length > 0 && analysis.isFetching}
                error={
                  commented.length > 0 && analysis.isError
                    ? analysis.error instanceof Error
                      ? analysis.error.message
                      : "Không phân tích được góp ý"
                    : null
                }
                onRetry={() => void analysis.refetch()}
              />

              <StaffPanel title="Bộ lọc" hint="Lọc theo nhóm cảm xúc (theo sao) hoặc số sao.">
                <div className="space-y-3">
                  <div role="radiogroup" aria-label="Lọc theo nhóm" className="flex flex-wrap gap-2">
                    <button role="radio" aria-checked={filter === "all"} onClick={() => setFilter("all")} className={chip(filter === "all")}>
                      Tất cả · {rows.length}
                    </button>
                    {(["positive", "neutral", "negative"] as const).map((g) => (
                      <button key={g} role="radio" aria-checked={filter === g} onClick={() => setFilter(g)} className={chip(filter === g)}>
                        {GROUP[g].label} · {byGroup(g)}
                      </button>
                    ))}
                  </div>
                  <div role="radiogroup" aria-label="Lọc theo số sao" className="flex flex-wrap gap-2">
                    {([5, 4, 3, 2, 1] as const).map((s) => (
                      <button key={s} role="radio" aria-checked={filter === s} onClick={() => setFilter(s)} className={chip(filter === s)}>
                        <StarRow value={s} size="text-sm" /> <span>{byStar(s)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </StaffPanel>

              <StaffPanel title="Danh sách" hint={`${shown.length} phản hồi đang hiện.`}>
                {shown.length === 0 ? (
                  <p className="rounded-[14px] border border-dashed border-border p-8 text-center text-sm text-text-secondary">
                    Không có phản hồi nào trong nhóm này.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {shown.map((f) => {
                      const g = GROUP[groupOf(f.rating)]
                      const where = [branchName(f.branchId), brandName].filter(Boolean).join(" · ")
                      const ai = insight?.byId[f.id]
                      return (
                        <li key={f.id} className="rounded-[14px] border border-border/80 bg-surface p-4 text-sm shadow-sm">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="font-medium text-text-primary">
                                {f.items?.length ? orderTitle(f.items) : "Đơn hàng"}{" "}
                                <span className="text-xs font-normal text-text-secondary">{shortOrderCode(f.orderCode)}</span>
                              </p>
                              {where && <p className="mt-0.5 text-xs text-text-secondary">{where}</p>}
                            </div>
                            <span className="text-xs text-text-secondary">{formatDateTime(f.createdAtUtc)}</span>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <StarRow value={f.rating} />
                            <StatusPill tone={g.tone}>{g.label}</StatusPill>
                            {ai && (
                              <StatusPill tone={sentimentTone(ai.sentiment)}>
                                AI · {sentimentLabel(ai.sentiment)}
                              </StatusPill>
                            )}
                          </div>
                          {ai && ai.aspectLabels.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {ai.aspectLabels.map((label) => (
                                <span
                                  key={label}
                                  className="rounded-full border border-border/80 px-2 py-0.5 text-[11px] text-text-secondary"
                                >
                                  {label}
                                </span>
                              ))}
                            </div>
                          )}
                          {f.comment ? (
                            <p className="mt-2 text-text-primary">{f.comment}</p>
                          ) : (
                            <p className="mt-2 text-xs italic text-text-secondary">Khách không viết góp ý.</p>
                          )}

                          {f.reply && replying !== f.id && (
                            <div className="mt-3 rounded-[10px] border-l-4 border-terracotta bg-sand px-3 py-2">
                              <p className="text-xs font-medium text-clay">
                                Quán đã trả lời{f.repliedAtUtc ? ` · ${formatDateTime(f.repliedAtUtc)}` : ""}
                              </p>
                              <p className="mt-0.5 text-text-primary">{f.reply}</p>
                            </div>
                          )}

                          {replying === f.id ? (
                            <div className="mt-3 space-y-2">
                              <textarea
                                aria-label="Câu trả lời cho khách"
                                autoFocus
                                maxLength={500}
                                rows={3}
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                                placeholder="Ví dụ: Cảm ơn bạn đã góp ý, lần sau quán sẽ pha ít ngọt hơn."
                                className="w-full rounded-[10px] border border-border p-3 text-sm outline-none focus:border-terracotta"
                              />
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs text-text-secondary">{text.length}/500</span>
                                <span className="flex gap-2">
                                  <Button
                                    variant="secondary"
                                    onClick={() => {
                                      setReplying(null)
                                      setText("")
                                    }}
                                  >
                                    Hủy
                                  </Button>
                                  <Button
                                    loading={send.isPending}
                                    disabled={!text.trim()}
                                    disabledReason="Nhập câu trả lời"
                                    onClick={() => send.mutate({ id: f.id, reply: text })}
                                  >
                                    Gửi phản hồi
                                  </Button>
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-3">
                              <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => open(f)}>
                                {f.reply ? "Sửa câu trả lời" : "Trả lời khách"}
                              </Button>
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </StaffPanel>
            </div>
          )
        }}
      </QueryBoundary>
    </PageFrame>
  )
}
