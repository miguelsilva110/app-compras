const PALETTE_SIZE = 8
const FNV_OFFSET = 0x811c9dc5
const FNV_PRIME = 0x01000193

function fnv1a(value: string): number {
  let hash = FNV_OFFSET
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, FNV_PRIME)
  }
  return hash >>> 0
}

export function storeColor(storeId: string): { hue: number; index: number } {
  const index = fnv1a(storeId) % PALETTE_SIZE
  return { hue: index * (360 / PALETTE_SIZE), index }
}
