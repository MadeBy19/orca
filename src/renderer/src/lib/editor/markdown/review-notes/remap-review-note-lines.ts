export type ReviewNoteLineRange = {
  startLine?: number
  lineNumber: number
}

/**
 * Remaps an open review note's 1-based line range after the document content changes.
 * Uses common prefix/suffix matching so edits strictly above or below the passage shift
 * or preserve its exact occurrence even when identical text appears multiple times.
 */
export function remapReviewNoteLineRange(
  previousContent: string,
  nextContent: string,
  range: ReviewNoteLineRange
): ReviewNoteLineRange {
  if (previousContent === nextContent) {
    return range
  }
  const prevLines = previousContent.replaceAll('\r\n', '\n').split('\n')
  const nextLines = nextContent.replaceAll('\r\n', '\n').split('\n')

  let prefix = 0
  const maxPrefix = Math.min(prevLines.length, nextLines.length)
  while (prefix < maxPrefix && prevLines[prefix] === nextLines[prefix]) {
    prefix++
  }

  let suffix = 0
  const maxSuffix = maxPrefix - prefix
  while (
    suffix < maxSuffix &&
    prevLines[prevLines.length - 1 - suffix] === nextLines[nextLines.length - 1 - suffix]
  ) {
    suffix++
  }

  const start = range.startLine ?? range.lineNumber
  const end = range.lineNumber

  // Edit was strictly below the note's range: untouched.
  if (end <= prefix) {
    return range
  }

  // Edit was strictly above the note's range: shift by line count delta.
  const delta = nextLines.length - prevLines.length
  if (start - 1 >= prevLines.length - suffix) {
    const nextLineNumber = Math.max(1, end + delta)
    if (range.startLine === undefined) {
      return { lineNumber: nextLineNumber }
    }
    const nextStartLine = Math.max(1, start + delta)
    return {
      startLine: nextStartLine === nextLineNumber ? undefined : nextStartLine,
      lineNumber: nextLineNumber
    }
  }

  // Edits occurred both above and below the note: relocate the exact passage
  // inside the changed middle window, scoring by matching surrounding context
  // and breaking ties by proximity to the expected line.
  const prevStartIdx = Math.max(0, start - 1)
  const prevEndIdx = Math.min(prevLines.length, end)
  const sliceLen = prevEndIdx - prevStartIdx
  const searchEnd = nextLines.length - suffix - sliceLen
  if (sliceLen > 0 && prefix <= searchEnd) {
    let bestStartIdx = -1
    let bestContext = -1
    let bestDistance = Infinity
    for (let i = prefix; i <= searchEnd; i++) {
      let matches = true
      for (let j = 0; j < sliceLen; j++) {
        if (nextLines[i + j] !== prevLines[prevStartIdx + j]) {
          matches = false
          break
        }
      }
      if (matches) {
        let context = 0
        for (let k = 1; k <= 3; k++) {
          if (
            prevStartIdx - k >= 0 &&
            i - k >= 0 &&
            nextLines[i - k] === prevLines[prevStartIdx - k]
          ) {
            context++
          }
          if (
            prevEndIdx + k - 1 < prevLines.length &&
            i + sliceLen + k - 1 < nextLines.length &&
            nextLines[i + sliceLen + k - 1] === prevLines[prevEndIdx + k - 1]
          ) {
            context++
          }
        }
        const distance = Math.abs(i - prevStartIdx)
        if (context > bestContext || (context === bestContext && distance < bestDistance)) {
          bestContext = context
          bestDistance = distance
          bestStartIdx = i
        }
      }
    }
    if (bestStartIdx !== -1) {
      const nextStartLine = bestStartIdx + 1
      const nextLineNumber = bestStartIdx + sliceLen
      if (range.startLine === undefined || nextStartLine === nextLineNumber) {
        return { lineNumber: nextLineNumber }
      }
      return { startLine: nextStartLine, lineNumber: nextLineNumber }
    }
  }

  return range
}
