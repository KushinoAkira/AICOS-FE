import { useMemo, useSyncExternalStore } from "react"
import type { TableRow } from "../lib/api/orders"
import { seatingStore, type SeatingGroupLocal } from "../lib/seatingStore"

/** Live seating groups from sessionStorage (counter Ghép chỗ). */
export function useSeatingGroups(): SeatingGroupLocal[] {
  return useSyncExternalStore(seatingStore.subscribe, () => seatingStore.listGroups(), () => [])
}

export function useSeatingGroupMap(): Map<string, SeatingGroupLocal> {
  const groups = useSeatingGroups()
  return useMemo(() => {
    const map = new Map<string, SeatingGroupLocal>()
    for (const g of groups) for (const m of g.members) map.set(m.tableCode, g)
    return map
  }, [groups])
}

export type TableListBlock =
  | { kind: "solo"; table: TableRow }
  | { kind: "cluster"; group: SeatingGroupLocal; tables: TableRow[]; label: string; seats: number }

/** Walk-in list order: each seating group as one cluster, then ungrouped tables. */
export function clusterTables(tables: TableRow[], groups: SeatingGroupLocal[]): TableListBlock[] {
  const byCode = new Map(tables.map((t) => [t.code, t]))
  const seen = new Set<string>()
  const blocks: TableListBlock[] = []

  for (const g of groups) {
    const rows = g.members.map((m) => byCode.get(m.tableCode)).filter((t): t is TableRow => !!t)
    if (rows.length < 2) continue
    for (const t of rows) seen.add(t.code)
    const codes = rows.map((t) => t.code)
    blocks.push({
      kind: "cluster",
      group: g,
      tables: rows,
      label: codes.join(" · "),
      seats: rows.reduce((s, t) => s + t.seats, 0),
    })
  }

  for (const t of tables) {
    if (seen.has(t.code)) continue
    blocks.push({ kind: "solo", table: t })
  }
  return blocks
}
