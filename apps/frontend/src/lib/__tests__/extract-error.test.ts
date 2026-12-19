import { AxiosError } from 'axios'
import { describe, expect, it } from 'vitest'
import { extractError } from '../utils'

function axiosErrorWithDetail(detail: unknown) {
  return new AxiosError(
    'Request failed',
    'ERR_BAD_REQUEST',
    undefined,
    undefined,
    {
      data: { detail },
      status: 422,
      statusText: 'Unprocessable Entity',
      headers: {},
      config: {},
    } as never,
  )
}

describe('extractError', () => {
  it('把 FastAPI 422 字段数组转成可读提示，而不是吞成“发布失败”', () => {
    const err = axiosErrorWithDetail([
      {
        type: 'url_parsing',
        loc: ['body', 'external_url'],
        msg: 'Input should be a valid URL, relative URL without a base',
      },
      {
        type: 'missing',
        loc: ['body', 'title'],
        msg: 'Field required',
      },
    ])
    const message = extractError(err, '发布失败')
    expect(message).toContain('原文链接：需填写完整链接')
    expect(message).toContain('标题：缺少必填项')
    expect(message).not.toBe('发布失败')
  })

  it('解析站点自定义 problem+json 的 errors 数组', () => {
    const err = new AxiosError(
      'Request failed',
      'ERR_BAD_REQUEST',
      undefined,
      undefined,
      {
        data: {
          status: 422,
          title: 'Validation error',
          detail: 'Validation error',
          errors: [
            {
              field: 'body.external_url',
              message: 'Input should be a valid URL, relative URL without a base',
              type: 'url_parsing',
            },
          ],
        },
        status: 422,
        statusText: 'Unprocessable Entity',
        headers: {},
        config: {},
      } as never,
    )
    const message = extractError(err, '发布失败')
    expect(message).toBe('提交内容有误：原文链接：需填写完整链接（以 http:// 或 https:// 开头）')
  })

  it('保留结构化错误 message', () => {
    const err = axiosErrorWithDetail({
      code: 'content_blocked',
      message: '内容包含禁止词',
    })
    expect(extractError(err, '发布失败')).toBe('内容包含禁止词')
  })
})