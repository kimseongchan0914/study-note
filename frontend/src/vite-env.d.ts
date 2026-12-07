/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'off'면 개발 서버에서도 MSW를 켜지 않고 /api를 8080으로 프록시한다. */
  readonly VITE_MSW?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
