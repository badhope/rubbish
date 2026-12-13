import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Eye, EyeOff, GripVertical, Star } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { api } from '@/lib/api'
import { badgeName } from '@/lib/growth'
import type { BadgeItem, MedalDisplay } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { FeaturedMedals, MedalSeal } from './medal'

export function moveMedal(list: string[], from: number, to: number) {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return list
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export function MedalShowcase({ settings, badges }: { settings: MedalDisplay; badges: BadgeItem[] }) {
  const lang = useLang()
  const en = lang === 'en'
  const qc = useQueryClient()
  const [edit, setEdit] = useState<MedalDisplay | null>(null)
  const [drag, setDrag] = useState<string>()
  const prefs = edit ?? settings
  const { visible, featured, hidden, primary } = prefs
  const owned = badges.filter(b => b.unlocked && !b.secret)
  const save = useMutation({
    mutationFn: async (draft: MedalDisplay) => (await api.put<MedalDisplay>('/gamification/showcase', draft)).data,
    onSuccess: async () => {
      await Promise.all(['gamification','public-profile','comments','forum','catalog'].map(k =>
        qc.invalidateQueries({ queryKey: [k] })))
      setEdit(null)
    },
  })
  const change = (value: Partial<MedalDisplay>) => setEdit({ ...prefs, ...value })
  const remove = (key: string) => ({
    featured: featured.filter(k => k !== key), primary: key === primary ? null : primary,
  })
  const shift = (from: number, to: number) => change({ featured: moveMedal(featured, from, to) })
  const cards = [...featured.flatMap(k => owned.filter(m => m.key === k)), ...owned.filter(m => !featured.includes(m.key))]
  return <section className="growth-shelf rounded-xl border bg-card p-4 sm:p-6" id="showcase">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">{en ? 'Medal showcase' : '勋章展示柜'} <span className="ml-2 text-sm text-muted-foreground">{featured.length} / 5</span></h2>
      {!edit && <Button type="button" variant="outline" size="sm" onClick={() => { save.reset(); setEdit(settings) }}>
        {en ? 'Manage display' : '管理展示'}
      </Button>}
    </div>
    <p className="mt-2 text-sm text-muted-foreground">
      {visible
        ? (en ? 'Featured medals appear on your public profile. Your main medal accompanies signed posts and comments.' : '精选勋章展示在公开主页，主勋章跟随署名发帖和评论。私密主页和匿名发言不展示。')
        : (en ? 'Your medals are private. Your choices are saved.' : '勋章仅自己可见。已保留你的精选顺序。')}
    </p>
    {featured.length > 0
      ? <FeaturedMedals medals={owned} keys={featured} primary={primary} />
      : <p className="mt-3 rounded-lg bg-muted/40 p-4 text-sm">{owned.length
        ? (en ? 'Choose up to five of your earned medals.' : '从已获得的勋章里挑选最多五枚。')
        : (en ? 'Your first public medal will be available here.' : '获得第一枚可展示的勋章后，就能放进这里。')}</p>}
    {edit && <fieldset disabled={save.isPending} className="mt-4 min-w-0">
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={visible} onChange={e => change({ visible: e.target.checked })} />
        {en ? 'Display medals publicly' : '公开展示勋章'}
      </label>
      <p className="my-3 text-xs text-muted-foreground">
        {en ? 'Drag featured medals or use the arrows. Hidden and secret medals are always private.' : '可拖动精选勋章排序，也可用箭头移动。隐藏的勋章和保密勋章不会公开。'}
      </p>
      {cards.map(m => {
        const key = m.key
        const index = featured.indexOf(key)
        const selected = index >= 0
        const concealed = hidden.includes(key)
        const name = badgeName(key, m.name, lang)
        return <div key={key} className="medal-edit" draggable={selected}
          onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', key); setDrag(key) }}
          onDragEnd={() => setDrag(undefined)}
          onDragOver={e => { if (selected && drag) e.preventDefault() }}
          onDrop={e => { if (selected && drag) { e.preventDefault(); shift(featured.indexOf(drag), index); setDrag(undefined) } }}>
          <div className="flex min-w-0 items-center gap-2">
            {selected && <GripVertical className="size-4 cursor-grab text-muted-foreground" aria-hidden />}
            <MedalSeal medal={m} /><span>{name}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {selected && <>
              <button type="button" disabled={index === 0} aria-label={(en ? 'Move earlier ' : '前移') + name} onClick={() => shift(index, index - 1)}><ArrowLeft /></button>
              <button type="button" disabled={index === featured.length - 1} aria-label={(en ? 'Move later ' : '后移') + name} onClick={() => shift(index, index + 1)}><ArrowRight /></button>
              <button type="button" aria-pressed={primary === key} onClick={() => change({ primary: primary === key ? null : key })}>
                <Star />{primary === key ? en ? 'Main' : '主勋章' : en ? 'Wear' : '佩戴'}
              </button>
            </>}
            <button type="button" aria-pressed={selected} disabled={!selected && (featured.length >= 5 || concealed)}
              onClick={() => change(selected ? remove(key) : { featured: [...featured, key] })}>
              {selected ? en ? 'Remove' : '取消精选' : en ? 'Feature' : '精选'}
            </button>
            <button type="button" aria-pressed={concealed} onClick={() => change(concealed
              ? { hidden: hidden.filter(k => k !== key) } : { ...remove(key), hidden: [...hidden, key] })}>
              {concealed ? <EyeOff/> : <Eye/>}{concealed ? en ? 'Hidden' : '已隐藏' : en ? 'Hide' : '隐藏'}
            </button>
          </div>
        </div>
      })}
      {save.isError && <p role="alert" className="text-sm text-destructive">{en ? 'Not saved. Retry or reload your medals.' : '没有保存成功，请重试或刷新勋章列表。'}</p>}
      <div className="mt-3 flex justify-end gap-3">
        <Button type="button" variant="outline" onClick={() => { setEdit(null); save.reset() }}>{en ? 'Cancel' : '取消'}</Button>
        <Button type="button" onClick={() => save.mutate(edit)}>{save.isPending ? en ? 'Saving…' : '正在保存…' : en ? 'Save' : '保存展示'}</Button>
      </div>
    </fieldset>}
    {save.isSuccess && !edit && <p role="status" className="mt-2 text-xs text-primary">{en ? 'Saved' : '展示设置已保存'}</p>}
  </section>
}
