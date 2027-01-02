import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expandSoulIncludes } from './bot-soul-includes'

const HOME = resolve('/home/tester')
const BOTS = resolve(HOME, '.orca', 'bots')
const BOT_DIR = resolve(BOTS, 'alpha')
const SHARED = resolve(BOTS, '_shared')

function makeReader(files: Record<string, string>) {
  const map = new Map<string, string>()
  for (const [key, value] of Object.entries(files)) {
    map.set(resolve(key), value)
  }
  return async (filePath: string): Promise<string | null> => map.get(resolve(filePath)) ?? null
}

describe('expandSoulIncludes', () => {
  it('expands relative, sibling, and tilde .md includes', async () => {
    const readFile = makeReader({
      [resolve(BOT_DIR, 'rules.md')]: 'Local rule',
      [resolve(SHARED, 'delegation.md')]: 'Delegate cleanly',
      [resolve(SHARED, 'core.md')]: 'Core principle'
    })
    const input = ['# Alpha', '@./rules.md', '@../_shared/delegation.md', '@~/.orca/bots/_shared/core.md'].join(
      '\n'
    )
    const result = await expandSoulIncludes(input, BOT_DIR, readFile, { homeDir: HOME })
    expect(result).toBe(['# Alpha', 'Local rule', 'Delegate cleanly', 'Core principle'].join('\n'))
  })

  it('ignores @ directives inside fenced code blocks, inline code, and prose', async () => {
    const readFile = makeReader({
      [resolve(BOT_DIR, 'rules.md')]: 'Should not expand in fence'
    })
    const input = [
      'Contact user@example.com for help.',
      'Use `@./rules.md` inline.',
      '```md',
      '@./rules.md',
      '```',
      '~~~',
      '@./rules.md',
      '~~~',
      '@./rules.md'
    ].join('\n')
    const result = await expandSoulIncludes(input, BOT_DIR, readFile, { homeDir: HOME })
    expect(result).toBe(
      [
        'Contact user@example.com for help.',
        'Use `@./rules.md` inline.',
        '```md',
        '@./rules.md',
        '```',
        '~~~',
        '@./rules.md',
        '~~~',
        'Should not expand in fence'
      ].join('\n')
    )
  })

  it('detects direct and indirect cycles', async () => {
    const readFile = makeReader({
      [resolve(BOT_DIR, 'a.md')]: 'A start\n@./b.md\nA end',
      [resolve(BOT_DIR, 'b.md')]: 'B start\n@./a.md\nB end'
    })
    const result = await expandSoulIncludes('@./a.md', BOT_DIR, readFile, { homeDir: HOME })
    expect(result).toContain('A start')
    expect(result).toContain('B start')
    expect(result).toContain('cycle detected for ./a.md')
  })

  it('enforces max include depth', async () => {
    const readFile = makeReader({
      [resolve(BOT_DIR, 'd1.md')]: 'L1\n@./d2.md',
      [resolve(BOT_DIR, 'd2.md')]: 'L2\n@./d3.md',
      [resolve(BOT_DIR, 'd3.md')]: 'L3'
    })
    const result = await expandSoulIncludes('@./d1.md', BOT_DIR, readFile, {
      homeDir: HOME,
      maxDepth: 2
    })
    expect(result).toContain('L1')
    expect(result).toContain('L2')
    expect(result).toContain('max depth (2) exceeded for ./d3.md')
  })

  it('rejects paths outside allowed roots and missing files', async () => {
    const readFile = makeReader({
      [resolve('/etc/secret.md')]: 'NOPE'
    })
    const result = await expandSoulIncludes('@/etc/secret.md\n@./missing.md', BOT_DIR, readFile, {
      homeDir: HOME
    })
    expect(result).toContain('path outside allowed directory for /etc/secret.md')
    expect(result).toContain('file not found or unreadable for ./missing.md')
  })
})
