import { describe, expect, it } from 'vitest'
import { isBenignRejection, isBenignRuntimeError } from '../monitoring'

describe('runtime error noise filtering', () => {
  it('忽略 ResizeObserver 循环提示', () => {
    expect(isBenignRuntimeError({ message: 'ResizeObserver loop completed with undelivered notifications.' })).toBe(true)
    expect(isBenignRuntimeError({ message: 'ResizeObserver loop limit exceeded' })).toBe(true)
    expect(isBenignRuntimeError({ message: 'ResizeObserver loop completed with undelivered notifications.' })).toBe(true)
  })

  it('忽略跨域 Script error 与浏览器扩展错误', () => {
    expect(isBenignRuntimeError({ message: 'Script error.' })).toBe(true)
    expect(isBenignRuntimeError({ message: 'boom', filename: 'chrome-extension://abc/content.js' })).toBe(true)
    expect(isBenignRuntimeError({ message: 'boom', filename: 'moz-extension://abc/content.js' })).toBe(true)
    expect(isBenignRuntimeError({ message: 'Extension context invalidated.' })).toBe(true)
    expect(isBenignRuntimeError({ message: 'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received' })).toBe(true)
  })

  it('不放过真正的页面错误', () => {
    expect(isBenignRuntimeError({ message: "Cannot read properties of undefined (reading 'map')", filename: 'https://rubbish.argjiemi.cn/assets/app.js' })).toBe(false)
    expect(isBenignRuntimeError({ message: 'Script error.', error: new Error('real failure') })).toBe(false)
    expect(isBenignRuntimeError({ message: 'Network failed', filename: 'https://rubbish.argjiemi.cn/assets/app.js' })).toBe(false)
  })

  it('忽略过渡中止、AbortError 与扩展消息拒绝，保留业务拒绝', () => {
    expect(isBenignRejection(new Error('Transition was aborted because invalid state. Viewport size changed'))).toBe(true)
    const abort = new Error('user cancelled')
    abort.name = 'AbortError'
    expect(isBenignRejection(abort)).toBe(true)
    expect(isBenignRejection(new Error('message channel closed before a response was received'))).toBe(true)
    expect(isBenignRejection(new Error('Upload failed'))).toBe(false)
    expect(isBenignRejection('Something broke')).toBe(false)
  })
})
