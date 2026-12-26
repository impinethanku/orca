import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeJsonlReplacementItems } from '../agent-session-journal/history-import/journal-jsonl-import'
import { LEGACY_IMPORT_BLOCK_LIMITS } from '../agent-session-journal/history-import/journal-transcript-import-limits'
import { nativeChatDecodedMessages } from './transcript-decoded-line'
import { decodeClaudeTranscriptRows } from './transcript-line-decoders-claude'

function decode(content: unknown[]) {
  return nativeChatDecodedMessages(
    decodeClaudeTranscriptRows(
      JSON.stringify({ type: 'assistant', uuid: 'row', message: { role: 'assistant', content } }),
      'fallback'
    )
  )
}

describe('Claude narration in saved transcripts', () => {
  it('keeps the user-directed narration and tool call and emits the private thought separately', () => {
    const [reasoning, message, ...rest] = decode([
      {
        type: 'thinking',
        thinking: 'Check prerequisites.',
        signature: 'CAQSFQoQCBIYAjgBQgh0aGlua2luZxIBAA=='
      },
      {
        type: 'thinking',
        thinking: 'Run the setup script in your terminal.',
        signature: 'CAQSFgoRCBIYAjgBQgluYXJyYXRpb24SAQA='
      },
      { type: 'tool_use', id: 'call', name: 'Bash', input: {} }
    ])
    expect(rest).toEqual([])
    expect(reasoning).toMatchObject({
      id: 'row:reasoning',
      role: 'reasoning',
      blocks: [{ type: 'text', text: 'Check prerequisites.' }]
    })
    expect(message).toMatchObject({
      role: 'assistant',
      blocks: [
        {
          type: 'text',
          text: 'Run the setup script in your terminal.',
          presentation: 'narration'
        },
        { type: 'tool-call', name: 'Bash', callId: 'call', input: {} }
      ]
    })
  })

  it('does not treat the word narration in an unrecognized signature as a subtype', () => {
    expect(
      decode([{ type: 'thinking', thinking: 'Check prerequisites.', signature: 'bmFycmF0aW9u' }])
    ).toMatchObject([
      { role: 'reasoning', blocks: [{ type: 'text', text: 'Check prerequisites.' }] }
    ])
  })

  it('imports a mixed record as two rows, the narration keeping the record identity', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'orca-claude-narration-'))
    try {
      const filePath = join(directory, 'session.jsonl')
      const content = [
        { type: 'thinking', thinking: 'Check prerequisites.' },
        {
          type: 'thinking',
          thinking: 'Run the setup script in your terminal.',
          signature: 'CAQSFgoRCBIYAjgBQgluYXJyYXRpb24SAQA='
        }
      ]
      await writeFile(
        filePath,
        `${JSON.stringify({ type: 'assistant', uuid: 'row', sessionId: 's', message: { role: 'assistant', content } })}\n`
      )
      const { items } = await decodeJsonlReplacementItems({
        filePath,
        transcriptAgent: 'claude',
        agent: 'claude',
        sessionId: 's',
        limits: LEGACY_IMPORT_BLOCK_LIMITS
      })
      expect(items).toMatchObject([
        { identity: { uuid: 'row:reasoning' }, body: { role: 'reasoning' } },
        { identity: { uuid: 'row' }, body: { role: 'assistant' } }
      ])
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
