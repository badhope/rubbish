import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = (name: string) => readFileSync(`src/routes/${name}.tsx`, 'utf8')

describe('homepage issue information', () => {
  it('does not advertise a fixed issue in the masthead', () => {
    expect(source('index')).not.toMatch(/第\s*1\s*卷\s*·\s*第\s*1\s*期\s*·\s*2026\s*年/)
  })
})

describe('community onboarding', () => {
  it('points long-form writers to the publish wizard', () => {
    const authors = readFileSync('src/components/guide/research-guide.tsx', 'utf8')
    expect(authors).toContain('写一篇')
    expect(authors).toContain('to="/write"')
    expect(authors).not.toContain('文章指南')
  })

  it('folds the guide into three plain-language steps', () => {
    const guide = source('guide')
    for (const title of ['读什么', '怎么写', '怎么聊']) {
      expect(guide).toContain(`title: '${title}'`)
    }
    expect(guide).not.toContain("label: '先走一遍'")
    expect(guide).toContain('常见问题')
  })

  it('states the site is a community, not an evaluation body', () => {
    const about = source('about/index')
    expect(about).toContain('不是学术评价')
    expect(about).toContain('正式发表材料')
    expect(about).not.toContain('文章投稿')
    // The page about the absurd-research archive keeps its own words.
    expect(source('about/rubbish')).toContain('以学术与知识氛围为主的')
  })
})
