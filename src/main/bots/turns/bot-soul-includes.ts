// Safe `@file.md` include expansion for SOUL.md with cycle detection, depth guard, and path boundary checks.
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { BotHomeFilesystem } from '../workspaces/bot-home'

export const DEFAULT_SOUL_INCLUDE_MAX_DEPTH = 5

const INCLUDE_LINE_RE = /^@(\S+\.md)\s*$/i
const FENCE_RE = /^(`{3,}|~{3,})/

export type ExpandSoulIncludesOptions = {
  maxDepth?: number
  allowedRoots?: readonly string[]
  homeDir?: string
}

function isWithinRoot(target: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(target))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function expandHomePath(rawPath: string, homeDir: string): string {
  if (rawPath === '~') {
    return homeDir
  }
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
    return join(homeDir, rawPath.slice(2))
  }
  return rawPath
}

function resolveIncludeTarget(
  rawPath: string,
  baseDir: string,
  homeDir: string,
  allowedRoots: readonly string[]
): { ok: true; path: string } | { ok: false; reason: string } {
  if (rawPath.includes('\0')) {
    return { ok: false, reason: 'invalid path' }
  }
  const expanded = expandHomePath(rawPath, homeDir)
  const resolved = isAbsolute(expanded) ? resolve(expanded) : resolve(baseDir, expanded)
  if (!resolved.toLowerCase().endsWith('.md')) {
    return { ok: false, reason: 'only .md files may be included' }
  }
  if (!allowedRoots.some((root) => isWithinRoot(resolved, root))) {
    return { ok: false, reason: 'path outside allowed directory' }
  }
  return { ok: true, path: resolved }
}

function defaultAllowedRoots(baseDir: string, homeDir: string): string[] {
  const absBase = resolve(baseDir)
  return [absBase, resolve(absBase, '..'), resolve(homeDir, '.orca', 'bots')]
}

async function expandRecursive(
  content: string,
  currentDir: string,
  readFile: (filePath: string) => Promise<string | null>,
  options: {
    maxDepth: number
    allowedRoots: readonly string[]
    homeDir: string
    depth: number
    ancestors: Set<string>
  }
): Promise<string> {
  const lines = content.split('\n')
  const out: string[] = []
  let activeFence: { char: string; length: number } | null = null

  for (const line of lines) {
    const trimmedStart = line.trimStart()
    const fenceMatch = FENCE_RE.exec(trimmedStart)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      if (!activeFence) {
        activeFence = { char: marker[0], length: marker.length }
      } else if (marker[0] === activeFence.char && marker.length >= activeFence.length) {
        activeFence = null
      }
      out.push(line)
      continue
    }

    if (activeFence) {
      out.push(line)
      continue
    }

    const match = INCLUDE_LINE_RE.exec(line)
    if (!match) {
      out.push(line)
      continue
    }

    const rawPath = match[1]
    const target = resolveIncludeTarget(rawPath, currentDir, options.homeDir, options.allowedRoots)
    if (!target.ok) {
      out.push(`<!-- Include skipped: ${target.reason} for ${rawPath} -->`)
      continue
    }

    if (options.ancestors.has(target.path)) {
      out.push(`<!-- Include skipped: cycle detected for ${rawPath} -->`)
      continue
    }

    if (options.depth >= options.maxDepth) {
      out.push(
        `<!-- Include skipped: max depth (${options.maxDepth}) exceeded for ${rawPath} -->`
      )
      continue
    }

    const included = await readFile(target.path)
    if (included === null) {
      out.push(`<!-- Include skipped: file not found or unreadable for ${rawPath} -->`)
      continue
    }

    options.ancestors.add(target.path)
    const expanded = await expandRecursive(included, dirname(target.path), readFile, {
      ...options,
      depth: options.depth + 1
    })
    options.ancestors.delete(target.path)
    out.push(expanded)
  }

  return out.join('\n')
}

/** Expand standalone `@file.md` include lines in SOUL.md content. */
export async function expandSoulIncludes(
  content: string,
  baseDir: string,
  readFile: (filePath: string) => Promise<string | null>,
  options: ExpandSoulIncludesOptions = {}
): Promise<string> {
  if (!content.includes('@')) {
    return content
  }
  const homeDir = options.homeDir ?? homedir()
  const maxDepth = options.maxDepth ?? DEFAULT_SOUL_INCLUDE_MAX_DEPTH
  const allowedRoots = options.allowedRoots ?? defaultAllowedRoots(baseDir, homeDir)
  const rootSoul = resolve(baseDir, 'SOUL.md')
  return expandRecursive(content, baseDir, readFile, {
    maxDepth,
    allowedRoots,
    homeDir,
    depth: 0,
    ancestors: new Set([rootSoul])
  })
}

/** Read a bot's SOUL.md and expand any safe `@file.md` include directives. */
export async function readBotSoul(
  fs: Pick<BotHomeFilesystem, 'readText'>,
  folder: string
): Promise<string | null> {
  const soul = await fs.readText(join(folder, 'SOUL.md'))
  if (soul === null) {
    return null
  }
  return expandSoulIncludes(soul, folder, (filePath) => fs.readText(filePath))
}
