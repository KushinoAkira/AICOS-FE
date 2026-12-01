import { getActiveBrandSlug } from "./brand"

/** Extra toppings not yet attached to any product — keyed by brand slug. */
export interface LibraryTopping {
  id: string
  label: string
  priceDelta: number
}

function storageKey(slug: string | null): string {
  return `aicos.toppingCatalog.${slug ?? "default"}`
}

function read(slug: string | null = getActiveBrandSlug()): LibraryTopping[] {
  try {
    const raw = localStorage.getItem(storageKey(slug))
    if (!raw) return []
    const parsed = JSON.parse(raw) as LibraryTopping[]
    return Array.isArray(parsed) ? parsed.filter((t) => t?.id && t?.label) : []
  } catch {
    return []
  }
}

function write(rows: LibraryTopping[], slug: string | null = getActiveBrandSlug()) {
  try {
    localStorage.setItem(storageKey(slug), JSON.stringify(rows))
  } catch {
    /* private mode */
  }
}

export const toppingLibrary = {
  list: read,
  save(row: LibraryTopping, slug?: string | null) {
    const all = read(slug)
    const i = all.findIndex((t) => t.id === row.id)
    if (i >= 0) all[i] = row
    else all.push(row)
    write(all, slug)
  },
  remove(id: string, slug?: string | null) {
    write(read(slug).filter((t) => t.id !== id), slug)
  },
  findByLabel(label: string, slug?: string | null) {
    const key = label.trim().toLowerCase()
    return read(slug).find((t) => t.label.trim().toLowerCase() === key) ?? null
  },
}

export const toppingKey = (label: string) => label.trim().toLowerCase()
