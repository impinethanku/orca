import type { NativeChatBlock } from '../../native-chat-types'

export const NATIVE_CHAT_NARRATION_PRESENTATION = 'narration'
export const NATIVE_CHAT_NARRATION_TOOLS_SUFFIX = ':narration-tools'

function isNarration(block: NativeChatBlock): boolean {
  return block.type === 'text' && block.presentation === NATIVE_CHAT_NARRATION_PRESENTATION
}

/** The blocks that can be an answer; the same array when there is no narration to drop. */
export function withoutNativeChatNarration(
  blocks: readonly NativeChatBlock[]
): readonly NativeChatBlock[] {
  return blocks.some(isNarration) ? blocks.filter((block) => !isNarration(block)) : blocks
}

/** Whether a row holds narration and nothing else, so it stands between replies as a thought does. */
export function isOnlyNativeChatNarration(blocks: readonly NativeChatBlock[]): boolean {
  return blocks.length > 0 && blocks.every(isNarration)
}

export function nativeChatNarrationKind(
  blocks: readonly NativeChatBlock[]
): 'only' | 'mixed' | null {
  if (!blocks.some(isNarration)) {
    return null
  }
  return blocks.some(
    (block) => block.type === 'image-ref' || (block.type === 'text' && !isNarration(block))
  )
    ? 'mixed'
    : 'only'
}
