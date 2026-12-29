import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { useLang } from '@/lib/i18n'
import { siteName } from '@/sec6/name'
import { SectionBoard } from '@/sec6/shell/section-board'

export const Route = createFileRoute('/ai-lab')({ component: AiLabPage })

/** The assistant's own views; each link opens that view. */
const VIEWS = [
  { view: undefined, zh: '对话', en: 'Conversation', zhDoes: '理清论文结构、润色段落、读懂一篇文献。', enDoes: 'Untangle a paper’s structure, polish a paragraph, understand a source.' },
  { view: 'log', zh: '研究日志', en: 'Research log', zhDoes: '记下今天做了什么，以后找得回来。', enDoes: 'Write down what you did today, and find it again later.' },
  { view: 'projects', zh: '项目', en: 'Projects', zhDoes: '把论文、材料和截止日放在一起。', enDoes: 'Keep a paper, its material and its deadlines together.' },
  { view: 'tasks', zh: '待办', en: 'Tasks', zhDoes: '看清接下来要做的几件事。', enDoes: 'See the next few things to do.' },
  { view: 'library', zh: '文献', en: 'References', zhDoes: '收好文献，标出读到哪里。', enDoes: 'Keep your references, and how far you have read.' },
  { view: 'tools', zh: '学术工具', en: 'Citation tools', zhDoes: '按 GB/T 7714 等格式生成引用。', enDoes: 'Format citations in GB/T 7714 and other styles.' },
] as const

function AiLabPage() {
  const en = useLang() === 'en'
  const { isAuthenticated } = useAuth()
  return (
    <div className="lab-page" data-i18n-skip>
      <SectionBoard section="ailab" />
      <section className="lab-tool" aria-labelledby="lab-assistant">
        <div className="lab-lead">
          <h2 id="lab-assistant">奶龙的助手{en && <small lang="en">Nailong’s Assistant</small>}</h2>
          <p>{en
            ? 'The academic assistant you already know, under its new name. It works with your own projects, notes, tasks and references.'
            : '就是原来的学术助手，换了名字。它用你自己的项目、日志、待办和文献来帮你。'}</p>
          {isAuthenticated ? (
            <Link to="/toolbox/academic" className="act-solid">{en ? 'Open the assistant' : '打开助手'}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
          ) : (
            <Link to="/login" search={{ redirect: '/toolbox/academic' }} className="act-solid">{en ? 'Sign in to use it' : '登录后使用'}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
          )}
          <p className="lab-private"><LockKeyhole className="h-4 w-4" aria-hidden="true" />{en
            ? `What you write there is visible to you alone. It never appears in a public list on ${siteName(true)}.`
            : `你写在里面的内容只有你自己看得到，不会出现在${siteName(false)}的任何公开列表里。`}</p>
        </div>
        <ul className="lab-views">
          {VIEWS.map((item) => (
            <li key={item.en}>
              <Link to="/toolbox/academic" search={item.view ? { view: item.view } : {}}>
                <strong>{en ? item.en : item.zh}</strong>
                <span>{en ? item.enDoes : item.zhDoes}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <p className="lab-rules">{en ? 'AI output needs checking before anyone treats it as a scientific conclusion.' : '人工智能生成的内容，核对过才能当作科学结论。'}{' '}
        <Link to="/guidelines" hash="rule-03">{en ? 'AI transparency rules' : '人工智能使用规范'}</Link></p>
    </div>
  )
}
