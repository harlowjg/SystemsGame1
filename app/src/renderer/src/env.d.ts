import type { SgApi } from '../../preload/index'

declare global {
  interface Window {
    sg: SgApi
  }
}
export {}
