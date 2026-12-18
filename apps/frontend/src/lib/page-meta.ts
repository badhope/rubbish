/**
 * 页面标题与描述的数据形状。
 * 全站静态路由统一在 `route-meta.ts` 定义，由 `RouteMetaSync` 在换页与切换语言时应用；
 * 页面组件不再各自维护一份，避免文案漂移和重复写 DOM。
 */
export interface PageMeta {
  title: string
  description: string
  /** English metadata used when the interface language is English. */
  titleEn?: string
  descriptionEn?: string
}
