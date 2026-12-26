import SceneModel from '@/components/motion/SceneModel'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, BookOpen, Compass, Layers3, MessageCircle, Search } from 'lucide-react'
import { Masthead } from '@/components/layout/masthead'
import { DepartmentDirectory } from '@/components/departments/department-sections'

export const Route = createFileRoute('/departments/')({
  component: DepartmentsPage,
})

function DepartmentsPage() {
  return (
    <div className="departments-page">
      <Masthead
        title="六部档案馆"
        note="六个部门、十八个下属机构——作品、讨论与工具不再按旧学科分栏，而是按新的档案序列各自归位。"
      >
        <div className="scene-model-slot scene-model-slot--departments" aria-hidden="true">
          <span className="scene-model-tag">3D · 档案匣</span>
          <SceneModel variant="archive" />
        </div>
      </Masthead>
      <DepartmentDirectory />
      <section className="sheet dept-principles">
        <div className="sheet-head">
          <h2>这套新序列怎么读</h2>
          <Link to="/catalog">查看全部作品 →</Link>
        </div>
        <div className="dept-principle-grid">
          <article>
            <span className="dept-principle-icon"><Layers3 size={18} aria-hidden /></span>
            <h3>先认部门</h3>
            <p>一份材料先按它面对的问题归入六部之一：前沿、战略、外勤、超自然、特别调查或机器智能，而不是按旧体裁贴在墙上。</p>
          </article>
          <article>
            <span className="dept-principle-icon"><Compass size={18} aria-hidden /></span>
            <h3>再找下属机构</h3>
            <p>每个部门下设两到六个研究机构，同一部门里继续按机构职责分流，让每份档案有明确的落点和可追踪的序列。</p>
          </article>
          <article>
            <span className="dept-principle-icon"><BookOpen size={18} aria-hidden /></span>
            <h3>作品与讨论同层</h3>
            <p>作品档案和社区讨论都进入部门索引，读完一份档案可以直接接着看该部门正在发生的话题。</p>
          </article>
          <article>
            <span className="dept-principle-icon"><MessageCircle size={18} aria-hidden /></span>
            <h3>旧入口变成检索</h3>
            <p>原来的学科、关键词和排序仍然留在作品库里做检索工具，但站内首页、导航与档案目录默认按六部新序列呈现。</p>
          </article>
        </div>
        <div className="dept-principles-actions">
          <Link to="/catalog" className="dept-cta"><Search size={16} aria-hidden /> 进入作品档案馆</Link>
          <Link to="/write" className="dept-cta dept-cta-primary">投一份新档案 <ArrowRight size={16} aria-hidden /></Link>
        </div>
      </section>
    </div>
  )
}
