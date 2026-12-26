import type { NormalizedEvent, QueuePriority } from '../types.ts';
import { isHotCommercialMessage } from '../services/commercial-entry.ts';
import { isStoryEmoji2312EntryWindow } from '../services/story-emoji-2312.ts';
import { isStory14DiasEntryWindow } from '../services/story-promo-14dias.ts';

/**
 * Classifica cada evento recebido da Meta na fila correta de prioridade:
 * - P1_HOT_DM: respostas no Direct (aceites, pedidos de link, objeções, eco humano, leitura)
 * - P2_NEW_DM: entradas diretas novas (compartilhamento de Reel, resposta de Story)
 * - P3_COMMENTS: comentários em Reels/Posts (sujeitos a rate limit de 500/h)
 * - P4_FOLLOWUP: follow-ups agendados e tarefas de baixa prioridade
 */
export function classifyEventPriority(event: NormalizedEvent): QueuePriority {
  if (event.directReview) return 'P4_FOLLOWUP';
  if (
    event.eventType === 'dm_inbound' ||
    event.eventType === 'dm_echo' ||
    event.eventType === 'dm_read' ||
    event.isLiveComment ||
    (event.eventType === 'story_reply' &&
      (isHotCommercialMessage(event.textBody) ||
        isStoryEmoji2312EntryWindow(event.occurredAt) ||
        isStory14DiasEntryWindow(event.occurredAt)))
  ) {
    return 'P1_HOT_DM';
  }
  if (event.eventType === 'reel_share' || event.eventType === 'story_reply') {
    return 'P2_NEW_DM';
  }
  return 'P3_COMMENTS';
}
