import { ClipboardList, Plus, X } from 'lucide-react'

import { Input } from '@/components/ui/input'

export interface SurveyQuestionDraft {
  id: string
  question: string
  options: string[]
  multiple: boolean
  show_if: { question_id: string; option_index: number } | null
}

export function emptySurveyQuestions(): SurveyQuestionDraft[] {
  return [{ id: 'q1', question: '', options: ['', ''], multiple: false, show_if: null }]
}

/** 发帖表单里的多题问卷编辑器：题目、选项、多选、跳题条件。 */
export function SurveyComposer({
  questions,
  onChange,
  anonymous,
  onAnonymousChange,
}: {
  questions: SurveyQuestionDraft[]
  onChange: (next: SurveyQuestionDraft[]) => void
  anonymous: boolean
  onAnonymousChange: (next: boolean) => void
}) {
  const patch = (index: number, next: Partial<SurveyQuestionDraft>) =>
    onChange(questions.map((item, i) => (i === index ? { ...item, ...next } : item)))

  const addQuestion = () => {
    if (questions.length >= 8) return
    onChange([
      ...questions,
      {
        id: `q${questions.length + 1}`,
        question: '',
        options: ['', ''],
        multiple: false,
        show_if: null,
      },
    ])
  }

  return (
    <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/[0.02] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
        <span className="inline-flex items-center gap-1">
          <ClipboardList className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          多题问卷 · {questions.length} 题
        </span>
        <label className="inline-flex items-center gap-1.5 text-[11px] font-normal text-muted-foreground">
          <input
            type="checkbox"
            checked={anonymous}
            onChange={(event) => onAnonymousChange(event.target.checked)}
            className="h-3.5 w-3.5 accent-primary"
          />
          允许匿名作答
        </label>
      </div>

      {questions.map((question, qIndex) => {
        const earlier = questions.slice(0, qIndex)
        return (
          <fieldset key={question.id} className="space-y-2 rounded-lg border border-border/70 bg-background/70 p-2.5">
            <legend className="px-1 text-[11px] font-medium text-muted-foreground">
              第 {qIndex + 1} 题
            </legend>
            <Input
              value={question.question}
              maxLength={200}
              placeholder="题目，例如：你读这篇文章最大的收获是？"
              aria-label={`问卷第 ${qIndex + 1} 题题目`}
              onChange={(event) => patch(qIndex, { question: event.target.value })}
            />
            {question.options.map((option, oIndex) => (
              <div key={oIndex} className="flex items-center gap-1.5">
                <Input
                  value={option}
                  maxLength={60}
                  placeholder={`选项 ${oIndex + 1}`}
                  aria-label={`第 ${qIndex + 1} 题选项 ${oIndex + 1}`}
                  onChange={(event) =>
                    patch(qIndex, {
                      options: question.options.map((item, i) =>
                        i === oIndex ? event.target.value : item,
                      ),
                    })
                  }
                />
                {question.options.length > 2 ? (
                  <button
                    type="button"
                    aria-label={`删除第 ${qIndex + 1} 题选项 ${oIndex + 1}`}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-md border text-muted-foreground hover:text-destructive"
                    onClick={() =>
                      patch(qIndex, {
                        options: question.options.filter((_, i) => i !== oIndex),
                      })
                    }
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              <button
                type="button"
                disabled={question.options.length >= 6}
                onClick={() => patch(qIndex, { options: [...question.options, ''] })}
                className="inline-flex items-center gap-0.5 text-primary hover:underline disabled:opacity-40"
              >
                <Plus className="h-3 w-3" /> 添加选项（最多 6 个）
              </button>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={question.multiple}
                  onChange={(event) => patch(qIndex, { multiple: event.target.checked })}
                  className="h-3.5 w-3.5 accent-primary"
                />
                多选
              </label>
              {earlier.length > 0 ? (
                <select
                  aria-label={`第 ${qIndex + 1} 题跳题条件`}
                  className="h-7 rounded-md border border-border bg-background px-1.5 text-[11px]"
                  value={
                    question.show_if
                      ? `${question.show_if.question_id}:${question.show_if.option_index}`
                      : ''
                  }
                  onChange={(event) => {
                    const value = event.target.value
                    if (!value) {
                      patch(qIndex, { show_if: null })
                      return
                    }
                    const [question_id, rawIndex] = value.split(':')
                    patch(qIndex, {
                      show_if: { question_id, option_index: Number(rawIndex) },
                    })
                  }}
                >
                  <option value="">始终显示</option>
                  {earlier.flatMap((prev, prevIndex) =>
                    prev.options.map((opt, optIndex) => (
                      <option key={`${prev.id}:${optIndex}`} value={`${prev.id}:${optIndex}`}>
                        仅当第 {prevIndex + 1} 题选「{opt || `选项 ${optIndex + 1}`}」时显示
                      </option>
                    )),
                  )}
                </select>
              ) : null}
              {questions.length > 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    onChange(questions.filter((_, i) => i !== qIndex))
                  }
                  className="ml-auto text-destructive hover:underline"
                >
                  删除本题
                </button>
              ) : null}
            </div>
          </fieldset>
        )
      })}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <button
          type="button"
          disabled={questions.length >= 8}
          onClick={addQuestion}
          className="rounded-full border px-2.5 py-1 text-primary hover:border-primary/40 disabled:opacity-40"
        >
          + 添加题目（最多 8 题）
        </button>
        <span>支持跳题；结果可在帖子页导出 CSV</span>
      </div>
    </div>
  )
}
