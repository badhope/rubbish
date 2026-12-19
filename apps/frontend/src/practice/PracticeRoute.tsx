import { BrowserRouter } from 'react-router-dom'
import { PracticeGate } from './PracticeGate'

/**
 * Rubbish 刷题已并入主站 SPA：路由仍保留 /practice/*，这样旧书签和
 * 工具库里的 /practice/ 链接都还能用；内部继续用刷题模块自己的嵌套路由。
 */
export function PracticeRoute() {
  return (
    <BrowserRouter basename="/practice">
      <PracticeGate />
    </BrowserRouter>
  )
}
