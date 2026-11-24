import { BarcodeDetector as Ponyfill, prepareZXingModule } from 'barcode-detector/ponyfill'
import wasmUrl from '../../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm?url'

export type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> }

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const

type NativeCtor = { new (options: { formats: string[] }): Detector; getSupportedFormats: () => Promise<string[]> }

export async function createDetector(): Promise<Detector> {
  const native = (globalThis as { BarcodeDetector?: NativeCtor }).BarcodeDetector
  if (native) {
    try {
      const supported = await native.getSupportedFormats()
      if (supported.includes('ean_13')) return new native({ formats: FORMATS.filter((f) => supported.includes(f)) })
    } catch {
      // cai para a biblioteca
    }
  }
  prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
  })
  return new Ponyfill({ formats: [...FORMATS] })
}
