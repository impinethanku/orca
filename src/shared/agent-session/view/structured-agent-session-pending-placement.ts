// Where a send is drawn before the host's row: in the queue as a card, or in the transcript as a message.

import type { AgentJournalSubmission } from '../journal/agent-session-journal-types'
import type { AgentSessionQueuedMessage } from '../requests/agent-session-queued-message-wire'
import { handedOffQueuedMessageIds } from './structured-agent-session-draft-hand-off'
import type { StructuredAgentSessionOptimisticMessage } from './structured-agent-session-message-projection'
import {
  queuedMessageCardContent,
  queuedMessageSteersIn,
  type QueuedMessageCard
} from './structured-agent-session-queued-cards'

export function sendingQueuedMessageCards(
  entries: readonly Pick<StructuredAgentSessionOptimisticMessage, 'clientMessageId' | 'body'>[],
  chatAgent?: string
): QueuedMessageCard[] {
  return entries.map((entry, index) => ({
    messageId: entry.clientMessageId,
    // After every card the host holds, in send order.
    position: Number.MAX_SAFE_INTEGER - entries.length + index,
    ...queuedMessageCardContent(entry.body, chatAgent),
    state: 'waiting',
    hold: 'sending'
  }))
}

/** Host-owned cards and active queue requests stay out of transcript echoes; recorded sends remain until their row arrives. */
export function pendingSendsOutsideQueuedCards<
  Send extends {
    clientMessageId: string
    delivery?: 'queue-if-active'
    phase?: string
    uploadState?: 'uploading' | 'failed'
  }
>(pending: readonly Send[], heldIds: readonly string[], isWorking: boolean): readonly Send[] {
  const held = new Set(heldIds)
  const next = pending.filter(
    (entry) =>
      !held.has(entry.clientMessageId) &&
      !(
        isWorking &&
        entry.delivery === 'queue-if-active' &&
        entry.phase !== 'unconfirmed' &&
        entry.uploadState === undefined
      )
  )
  return next.length === pending.length ? pending : next
}

/** Steers the running turn has yet to take in read as sent messages, as when the host steers at once. */
export function steeringQueuedMessageEchoes(
  queuedMessages: readonly AgentSessionQueuedMessage[] | null | undefined,
  submissions: readonly AgentJournalSubmission[],
  pending: readonly Pick<StructuredAgentSessionOptimisticMessage, 'clientMessageId' | 'queuedAt'>[],
  session: { agentWorking: boolean; queuePaused: boolean }
): StructuredAgentSessionOptimisticMessage[] {
  const steering = (queuedMessages ?? []).filter((message) =>
    queuedMessageSteersIn(message, session)
  )
  if (steering.length === 0) {
    return []
  }
  const handedOff = handedOffQueuedMessageIds(
    submissions.filter((submission) => submission.dispatchState !== 'rejected')
  )
  const sentAt = new Map(pending.map((entry) => [entry.clientMessageId, entry.queuedAt]))
  return steering
    .filter((message) => !handedOff.has(message.messageId))
    .sort((left, right) => left.position - right.position)
    .map((message) => ({
      clientMessageId: message.messageId,
      body: message.body,
      queuedAt: sentAt.get(message.messageId) ?? null,
      phase: 'recorded',
      steers: true
    }))
}
