// Gera os PNG dos ícones a partir dos SVG em public/icons. Uso: node scripts/generate-icons.mjs
// Requer o pacote `sharp` (disponível como dependência transitiva do wrangler).
import sharp from 'sharp'

const dir = new URL('../public/icons/', import.meta.url)
const jobs = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['icon-maskable.svg', 'icon-maskable-512.png', 512],
  ['icon-maskable.svg', 'apple-touch-icon.png', 180],
]

for (const [source, target, size] of jobs) {
  await sharp(new URL(source, dir).pathname).resize(size, size).png().toFile(new URL(target, dir).pathname)
}
