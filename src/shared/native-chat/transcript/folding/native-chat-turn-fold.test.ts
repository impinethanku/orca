import { expect, it } from 'vitest'
import type { NativeChatBlock, NativeChatMessage } from '../../native-chat-types'
import {
  AGENT_SESSION_REPLY_BOUNDARY_FRAME,
  AGENT_SESSION_REPLY_BOUNDARY_TEXT
} from '../../../agent-session/journal/agent-session-reply-boundary'
import { foldToolMessages } from '../../tools/native-chat-tool-fold'
import {
  nativeChatTurnMembership,
  type NativeChatTurnJournal
} from '../turns/native-chat-turn-membership'
import {
  nativeChatTurnAnswerRows,
  nativeChatTurnFold,
  nativeChatTurnFoldRow
} from './native-chat-turn-fold'

function row(
  id: string,
  role: NativeChatMessage['role'],
  text: string,
  from?: NativeChatMessage['from']
): NativeChatMessage {
  return { id, role, blocks: [{ type: 'text', text }], timestamp: 1, source: 'transcript', from }
}

function work(id: string): NativeChatMessage {
  return {
    id,
    role: 'assistant',
    blocks: [{ type: 'tool-call', name: 'Bash', input: { command: 'pwd' } }],
    timestamp: 1,
    source: 'transcript'
  }
}

it("keeps the first reply after a person's steer, but not after an opener or another agent", () => {
  const messages = [
    row('opener', 'user', 'Do the task.'),
    row('progress', 'assistant', 'I will inspect the files.'),
    work('work-1'),
    row('steer', 'user', 'What port is that?'),
    work('work-2'),
    row('steer-reply', 'assistant', 'The port'),
    row('thought', 'reasoning', 'Checking the config.'),
    row('steer-reply-rest', 'assistant', 'is 8080.'),
    work('work-3'),
    row('delivery', 'user', 'Status?', { kind: 'agent', senders: [], orchestration: null }),
    row('delivery-reply', 'assistant', 'Still going.'),
    work('work-4'),
    row('final', 'assistant', 'The task is done.')
  ]
  const { foldedRows } = nativeChatTurnFold({
    rows: messages.map((message) => nativeChatTurnFoldRow(message, 'opener', undefined)),
    settledTurnKeys: new Set(['opener']),
    expandedTurnKeys: new Set()
  })
  expect(messages.filter((_, index) => !foldedRows.has(index)).map(({ id }) => id)).toEqual([
    'opener',
    'progress',
    'steer',
    'steer-reply',
    'steer-reply-rest',
    'delivery',
    'final'
  ])
})

const text = (value: string): NativeChatBlock => ({ type: 'text', text: value })
const call: NativeChatBlock = { type: 'tool-call', name: 'read', input: {} }
const result: NativeChatBlock = { type: 'tool-result', output: 'ok' }

it('keeps narration visible without treating it as the turn answer', () => {
  const narration: NativeChatBlock = {
    type: 'text',
    text: 'Run the setup script.',
    presentation: 'narration'
  }
  const messages: NativeChatMessage[] = [
    {
      id: 'prompt',
      role: 'user',
      blocks: [text('Check the setup.')],
      timestamp: null,
      source: 'transcript'
    },
    {
      id: 'progress',
      role: 'assistant',
      blocks: [narration, { ...call, callId: 'setup' }],
      timestamp: null,
      source: 'transcript'
    },
    {
      id: 'command',
      role: 'assistant',
      blocks: [{ ...call, callId: 'verify' }],
      timestamp: null,
      source: 'transcript'
    },
    {
      id: 'results',
      role: 'tool',
      blocks: [
        { ...result, callId: 'setup' },
        { ...result, callId: 'verify' }
      ],
      timestamp: null,
      source: 'transcript'
    },
    {
      id: 'answer',
      role: 'assistant',
      blocks: [text('Setup is complete.')],
      timestamp: null,
      source: 'transcript'
    }
  ]
  const journal: NativeChatTurnJournal = {
    submissions: [],
    items: [
      {
        itemId: 'turn',
        revision: 1,
        sequence: 1,
        observedAt: 1,
        body: { kind: 'turn', turnId: 'provider-turn', state: 'completed', userItemId: 'prompt' }
      },
      ...messages.map(({ id, role, blocks }, index) => ({
        itemId: id,
        revision: 1,
        sequence: index + 2,
        observedAt: index + 2,
        turnScope: { kind: 'turn' as const, turnItemId: 'turn' },
        body: { kind: 'message' as const, role, blocks }
      }))
    ]
  }
  messages.forEach((message, index) => {
    message.journalPosition = { sequence: index + 2, index: 0 }
  })
  const projected = foldToolMessages(messages)
  const { turnKeys } = nativeChatTurnMembership(projected, journal)
  const rows = projected.map((message, index) =>
    nativeChatTurnFoldRow(message, turnKeys[index], undefined, true)
  )
  const fold = nativeChatTurnFold({
    rows,
    settledTurnKeys: new Set(['prompt']),
    expandedTurnKeys: new Set()
  })
  expect(
    projected.filter((_, index) => !fold.foldedRows.has(index)).map((row) => row.blocks)
  ).toEqual([[text('Check the setup.')], [narration], [text('Setup is complete.')]])
  expect(
    projected.filter((_, index) => fold.foldedRows.has(index)).map((row) => row.blocks)
  ).toEqual([
    [
      { ...call, callId: 'setup' },
      { ...call, callId: 'verify' },
      { ...result, callId: 'setup' },
      { ...result, callId: 'verify' }
    ]
  ])
  const row = nativeChatTurnFoldRow(
    {
      id: 'progress',
      role: 'assistant',
      blocks: [narration],
      timestamp: null,
      source: 'transcript'
    },
    't',
    undefined,
    true
  )
  expect([...nativeChatTurnAnswerRows([row])]).toEqual([])
})

it('treats narration between replies as a thought when choosing the answer', () => {
  const said = (id: string, value: string): NativeChatMessage => row(id, 'assistant', value)
  const narrated: NativeChatMessage = {
    ...said('narration', 'Checking the logs now.'),
    blocks: [{ type: 'text', text: 'Checking the logs now.', presentation: 'narration' }]
  }
  const boundary: NativeChatMessage = {
    ...row('boundary', 'system', ''),
    blocks: [
      {
        type: 'text',
        text: AGENT_SESSION_REPLY_BOUNDARY_TEXT,
        providerFrame: {
          ...AGENT_SESSION_REPLY_BOUNDARY_FRAME,
          payload: { head: '', byteLength: 0, digest: '', truncated: false }
        }
      }
    ]
  }
  const shown = (messages: NativeChatMessage[]): string[] => {
    const { foldedRows } = nativeChatTurnFold({
      rows: messages.map((message) => nativeChatTurnFoldRow(message, 't', undefined, true)),
      settledTurnKeys: new Set(['t']),
      expandedTurnKeys: new Set()
    })
    return messages
      .filter((message, index) => message !== boundary && !foldedRows.has(index))
      .map(({ id }) => id)
  }
  const first = said('first', 'The port')
  const rest = said('rest', 'is 8080.')
  expect(shown([first, narrated, rest])).toEqual(['first', 'narration', 'rest'])
  expect(shown([first, narrated, rest, work('work'), said('final', 'Done.')])).toEqual([
    'narration',
    'final'
  ])
  expect(shown([first, boundary, narrated, said('copy', 'The port')])).toEqual([
    'narration',
    'copy'
  ])
})
