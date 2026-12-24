import { describe, expect, it } from 'vitest'
import { LineSplitter } from '../src/main/lineSplitter'

describe('LineSplitter', () => {
  it('splits_partial_chunks', () => {
    const s = new LineSplitter()
    expect(s.push('{"a":1}\n{"b')).toEqual(['{"a":1}'])
    expect(s.push('":2}\n')).toEqual(['{"b":2}'])
  })

  it('crlf_lines', () => {
    const s = new LineSplitter()
    expect(s.push('one\r\ntwo\r\n')).toEqual(['one', 'two'])
  })

  it('skips_empty_lines', () => {
    const s = new LineSplitter()
    expect(s.push('\n\nx\n')).toEqual(['x'])
  })
})
