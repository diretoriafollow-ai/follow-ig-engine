import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import { PluggableAiBrain } from '../src/services/ai-brain.ts';
import type { ConversationRecord } from '../src/types.ts';

const baseConversation: ConversationRecord = {
  igUserId: 'ig_user_skills_test',
  stage: 'NEW',
  activeCampaign: 'RITUAL_28',
  entrySource: 'dm_organic',
  isBuyer: false,
  isExistingCreator: false,
  optOut: false,
  reentryCampaigns: [],
  metadata: {},
  createdAt: new Date('2026-12-20T18:00:00Z'),
  updatedAt: new Date('2026-12-20T18:00:00Z'),
};

test('PluggableAiBrain injeta Memória Viva compartilhada (ops_learned_skills) no systemInstruction do Gemini', async () => {
  const originalFetch = globalThis.fetch;
  let capturedSystem = '';

  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}'));
    capturedSystem = String(body?.systemInstruction?.parts?.[0]?.text ?? '');
    return Response.json({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              action: 'REPLY_ONLY',
              replyText: 'Oi! Na live de segunda revelamos o novo brinde ao vivo.',
              reason: 'skill_applied',
              intentTag: 'live_info',
            }),
          }],
        },
      }],
    });
  }) as typeof fetch;

  try {
    const config = loadConfig({
      AI_PROVIDER: 'gemini',
      GEMINI_API_KEY: 'fake-gemini-key',
      GEMINI_MODEL: 'gemini-3.5-flash-lite',
    });
    const repo = new InMemoryRepository(true);
    repo.listActiveLearnedSkills = async () => [
      {
        shortCode: 'S10',
        category: 'campanha',
        title: 'Novo brinde na live de 21/12',
        ruleText: 'Nunca revelar o formato exato da garrafa PET antes da live de segunda às 20h.',
      },
    ];

    const brain = new PluggableAiBrain(config, repo);
    const res = await brain.decide({
      conversation: baseConversation,
      recentMessages: [],
      incomingText: 'Qual vai ser o brinde novo da live?',
    });

    assert.equal(res.action, 'REPLY_ONLY');
    assert.match(capturedSystem, /MEMÓRIA VIVA DA OPERAÇÃO/);
    assert.match(capturedSystem, /\[S10\]\[campanha\] Novo brinde na live de 21\/12: Nunca revelar o formato exato/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('PluggableAiBrain continua funcionando normalmente se consulta à Memória Viva falhar', async () => {
  const originalFetch = globalThis.fetch;
  let calledFetch = false;

  globalThis.fetch = (async () => {
    calledFetch = true;
    return Response.json({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              action: 'REPLY_ONLY',
              replyText: 'Pode tomar 1 sachê ao dia em água gelada!',
              reason: 'ok',
              intentTag: 'product',
            }),
          }],
        },
      }],
    });
  }) as typeof fetch;

  try {
    const config = loadConfig({
      AI_PROVIDER: 'gemini',
      GEMINI_API_KEY: 'fake-gemini-key',
      GEMINI_MODEL: 'gemini-3.5-flash-lite',
    });
    const repo = new InMemoryRepository(true);
    repo.listActiveLearnedSkills = async () => {
      throw new Error('relation "ops_learned_skills" does not exist');
    };

    const brain = new PluggableAiBrain(config, repo);
    const res = await brain.decide({
      conversation: baseConversation,
      recentMessages: [],
      incomingText: 'Como toma o HydroGlow?',
    });

    assert.equal(calledFetch, true);
    assert.equal(res.action, 'REPLY_ONLY');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
