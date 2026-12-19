/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL: string
  readonly VITE_QA_AUTOLOGIN_TOKEN?: string
  readonly VITE_QA_AUTOLOGIN_USER_ID?: string
  readonly VITE_QA_AUTOLOGIN_USERNAME?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** 题小星并入后沿用的构建期版本常量。 */
declare const __APP_VERSION__: string
