import type { Env as AppEnv } from '../../src/worker/env'

declare global {
  namespace Cloudflare {
    interface GlobalProps {
      mainModule: typeof import('../../src/worker/index')
    }
    interface Env extends AppEnv {}
  }
}
