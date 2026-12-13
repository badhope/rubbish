import { useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowRight, CircleHelp, Loader2, X } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { cn } from '@/lib/utils'
import { useLang } from '@/lib/i18n'

/**
 * 首页最低门槛的参与入口：一句话问题。
 *
 * 不直接在这里建帖，也不塞一个简化版 API：把问题交给论坛已有的
 * 提问编辑器，预填标题、保留草稿、匿名/登录两种身份都走同一条路。
 * 这样首页只多一个入口，不复制发帖逻辑。
 */
export function QuestionBar({ className, showLink = true }: { className?: string; showLink?: boolean }) {
  const navigate = useNavigate()
  const en = useLang() === 'en'
  const { isAuthenticated } = useAuth()
  const inputRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [navigating, setNavigating] = useState(false)

  const submit = async () => {
    if (navigating) return
    const question = text.trim().replace(/\s+/g, ' ')
    if (question.length < 2) {
      setError(en ? 'Ask it as one sentence, at least two characters.' : '把问题写成一句话，至少两个字。')
      inputRef.current?.focus()
      return
    }
    setError('')
    setNavigating(true)
    try {
      await navigate({
        to: '/forum',
        search: { compose: 1, kind: 'question', ask: question.slice(0, 200) },
      })
    } finally {
      setNavigating(false)
    }
  }

  return (
    <div className={cn('home-ask', className)} data-invalid={error ? 'true' : undefined}>
      <div className="home-ask-head">
        <span className="home-ask-kicker">
          <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
          {en ? 'Ask one' : '问一句'}
        </span>
        {showLink ? (
          <Link to="/small-questions" className="home-ask-link">
            {en ? 'See small questions' : '看看小问题'} <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      <form
        className="home-ask-form"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <label htmlFor="home-question" className="sr-only">
          {en ? 'Ask a question' : '问一个问题'}
        </label>
        <input
          ref={inputRef}
          id="home-question"
          value={text}
          onChange={(event) => {
            setText(event.target.value.slice(0, 200))
            if (error) setError('')
          }}
          placeholder={en ? 'What is one useless question you have today?' : '你今天有什么没用的问题？'}
          maxLength={200}
          autoComplete="off"
          enterKeyHint="send"
          aria-describedby={error ? 'home-question-error' : 'home-question-note'}
          aria-invalid={Boolean(error)}
          className="home-ask-input"
        />
        {text ? (
          <button
            type="button"
            className="home-ask-clear"
            aria-label={en ? 'Clear the question' : '清空这句话'}
            onClick={() => {
              setText('')
              setError('')
              inputRef.current?.focus()
            }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="submit"
          className="home-ask-submit"
          disabled={navigating}
          aria-busy={navigating}
        >
          {navigating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {navigating ? (en ? 'Opening' : '正在打开') : en ? 'Ask' : '去问'}
        </button>
      </form>
      {error ? (
        <p id="home-question-error" className="home-ask-error" role="alert">
          {error}
        </p>
      ) : (
        <p id="home-question-note" className="home-ask-note">
          {isAuthenticated
            ? en
              ? 'It opens in the question editor; the title is editable, and answers arrive in your notifications.'
              : '会带到问题编辑器，标题可改；回答会进你的通知。'
            : en
              ? 'You can ask without signing in; it posts as an anonymous reader. Sign in to edit and get notified.'
              : '不登录也能问，会以「匿名读者」发布；登录后可以改稿、收通知。'}
        </p>
      )}
    </div>
  )
}
