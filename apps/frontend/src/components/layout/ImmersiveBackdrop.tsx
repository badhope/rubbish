import { BackdropPhysics } from './BackdropPhysics'

/**
 * 全站纸面底 + 跟随当前配色的物理粒子层。
 *
 * 旧的深绿星海、极光、行星、玻璃立方体等装饰层已退场；
 * 页面底色由 editorial.css 的 --background / 微光渐变提供，
 * 这里只保留一层轻量的 Canvas 粒子，与首页主视觉共用同一套主题色。
 */
export function ImmersiveBackdrop() {
  return (
    <div className="immersive-backdrop" aria-hidden="true">
      <BackdropPhysics />
    </div>
  )
}
