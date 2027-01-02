import { SYSTEM_PROMPT_AI_BRAIN } from '../config/knowledge-base.ts';
import type { AppConfig } from '../config/env.ts';
import type { EngineRepository } from '../db/repository.ts';
import type { AiDecisionResult, ConversationRecord, LedgerMessage } from '../types.ts';

export interface AiBrain {
  decide(params: {
    conversation: ConversationRecord;
    recentMessages: LedgerMessage[];
    incomingText: string;
    supportOnly?: boolean;
  }): Promise<AiDecisionResult>;
}

const VALID_ACTIONS = new Set<AiDecisionResult['action']>([
  'NO_REPLY',
  'REPLY_ONLY',
  'SEND_INVITE',
  'SEND_OFFER',
  'SEND_LINK',
  'SEND_DOWNSELL',
  'SEND_DOWNSELL_LINK',
  'SEND_B2C_STORE',
  'PURCHASE_CONFIRMED',
  'HANDOFF_HUMAN',
]);

function currentMonthBrt(): string {
  return new Date()
    .toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
    .slice(0, 7);
}

function buildUserPrompt(params: {
  conversation: ConversationRecord;
  recentMessages: LedgerMessage[];
  incomingText: string;
  supportOnly?: boolean;
}): string {
  const historyLines = params.recentMessages
    .slice(-10)
    .map((m) => `[${m.direction}${m.stepName ? `/${m.stepName}` : ''}]: ${m.bodyText}`)
    .join('\n');

  const story14 = params.conversation.metadata?.story14Dias as
    | { hookSentAt?: string; linkSentAt?: string }
    | undefined;
  const story14Hint = story14?.hookSentAt
    ? story14.linkSentAt
      ? 'PROMO_STORY_14DIAS_ATIVA (LINK JA ENVIADO): Lead veio do Story da última promoção de 2026 (2 caixas / 14 sachês, frete grátis, R$102,99 no cartão até 2x sem juros ou R$99,90 no Pix, sem brinde, link https://follownutrition.com.br/14dias/). Responda dúvidas de forma curta em REPLY_ONLY sem misturar com #teamFollow.'
      : 'PROMO_STORY_14DIAS_ATIVA (AGUARDANDO CONFIRMACAO DO LINK): Lead respondeu ao Story da última promoção de 2026 e recebeu a Mensagem 1 (2 caixas / 14 sachês, frete grátis, R$102,99 no cartão ou R$99,90 no Pix, sem brinde). Se a nova mensagem demonstrar interesse positivo ou pedir o link, retorne action="SEND_LINK" (o motor enviará a Mensagem 2 oficial com https://follownutrition.com.br/14dias/). Se for uma dúvida genuína antes de decidir, responda curto em REPLY_ONLY e pergunte se pode mandar o link da promo. Nunca misture com #teamFollow.'
    : undefined;

  return [
    `ETAPA_ATUAL: ${params.conversation.stage}`,
    `CAMPANHA_ATIVA: ${params.conversation.activeCampaign}`,
    `ORIGEM: ${params.conversation.entrySource || 'dm_organic'}`,
    ...(story14Hint ? [story14Hint] : []),
    ...(params.supportOnly ? [
      'ATENDIMENTO DE CREATOR ATIVA. Use somente REPLY_ONLY ou HANDOFF_HUMAN. Responda a pergunta atual. Sem oferta, preço, link, convite, roteiro comercial ou promessa de que uma ação foi concluída.',
    ] : []),
    '',
    'HISTORICO_RECENTE:',
    historyLines || '(sem histórico anterior)',
    '',
    `NOVA_MENSAGEM_DO_LEAD: ${params.incomingText}`,
  ].join('\n');
}

const AI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    action: {
      type: 'STRING',
      enum: Array.from(VALID_ACTIONS),
    },
    replyText: { type: 'STRING' },
    reason: { type: 'STRING' },
    intentTag: { type: 'STRING' },
  },
  required: ['action', 'reason', 'intentTag'],
};

function extractJsonObject(rawText: string): string {
  const cleaned = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) return cleaned;
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) return cleaned.slice(start, end + 1);
  return cleaned;
}

function safeParseAiJson(
  rawText: string,
  provider: 'openai' | 'gemini' | 'anthropic',
  estimatedCostBrl: number,
  model?: string,
): AiDecisionResult {
  const parsed = JSON.parse(extractJsonObject(rawText));
  const action = VALID_ACTIONS.has(parsed.action) ? parsed.action : 'HANDOFF_HUMAN';
  const replyText = typeof parsed.replyText === 'string' && parsed.replyText.trim()
    ? parsed.replyText.trim()
    : undefined;
  return {
    action,
    replyText,
    reason: String(parsed.reason || 'ai_decision'),
    intentTag: String(parsed.intentTag || 'general'),
    estimatedCostBrl,
    provider,
    model,
  };
}

/**
 * Cérebro de IA plugável: OpenAI (Codex/GPT avançado) como principal quando OPENAI_API_KEY
 * estiver configurada, com fallback automático para Gemini avançado (Pro/Flash, nunca Flash-Lite
 * como principal) e Anthropic opcional, protegido por teto mensal de orçamento em BRL no PostgreSQL.
 */
export class PluggableAiBrain implements AiBrain {
  private config: AppConfig;
  private repo: EngineRepository;
  private lastWorkingModel?: string;
  private discoveredModels: string[] = [];
  private discoveredModelsAt = 0;
  private deadModels = new Map<string, number>();
  private lastOpenAiModel?: string;
  private deadOpenAiModels = new Map<string, number>();

  constructor(config: AppConfig, repo: EngineRepository) {
    this.config = config;
    this.repo = repo;
  }

  async decide(params: {
    conversation: ConversationRecord;
    recentMessages: LedgerMessage[];
    incomingText: string;
    supportOnly?: boolean;
  }): Promise<AiDecisionResult> {
    if (this.config.aiProvider === 'disabled') {
      return {
        action: 'HANDOFF_HUMAN',
        reason: 'ai_disabled',
        intentTag: 'human_required',
        estimatedCostBrl: 0,
        provider: 'fallback',
      };
    }

    const month = currentMonthBrt();
    const usage = await this.repo.getAiBudgetUsage(month);
    if (usage.spentBrl >= this.config.aiMonthlyBudgetBrl) {
      return {
        action: 'HANDOFF_HUMAN',
        reason: 'ai_monthly_budget_reached',
        intentTag: 'budget_cap',
        estimatedCostBrl: 0,
        provider: 'fallback',
      };
    }

    const userPrompt = buildUserPrompt(params);
    const systemPrompt = await this.buildEffectiveSystemPrompt();
    const errors: string[] = [];

    // 1. OpenAI (Codex/GPT avançado) como principal quando configurada; qualquer falha cai no reserva Gemini.
    if (this.config.openaiApiKey && this.config.aiProvider !== 'anthropic') {
      try {
        const res = await this.callOpenAi(userPrompt, systemPrompt);
        await this.repo.addAiBudgetUsage(month, res.estimatedCostBrl);
        return res;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'unknown';
        errors.push(`openai:${errMsg}`);
        console.error(`[ai-brain] openai_error (fallback->gemini): ${errMsg}`);
      }
    }

    // 2. Gemini avançado (Pro/Flash — reserva automática do OpenAI ou principal quando só GEMINI_API_KEY está ativa).
    if (this.config.geminiApiKey && this.config.aiProvider !== 'anthropic') {
      try {
        const res = await this.callGemini(userPrompt, systemPrompt);
        await this.repo.addAiBudgetUsage(month, res.estimatedCostBrl);
        return res;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'unknown';
        errors.push(`gemini:${errMsg}`);
        console.error(`[ai-brain] gemini_error (model=${this.config.geminiModel}): ${errMsg}`);
      }
    }

    // 3. Anthropic opcional como último fallback.
    if (this.config.anthropicApiKey) {
      try {
        const res = await this.callAnthropic(userPrompt, systemPrompt);
        await this.repo.addAiBudgetUsage(month, res.estimatedCostBrl);
        return res;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'unknown';
        errors.push(`anthropic:${errMsg}`);
        console.error(`[ai-brain] anthropic_error: ${errMsg}`);
      }
    }

    if (errors.length > 0) {
      const combined = errors.join(' | ');
      return {
        action: 'HANDOFF_HUMAN',
        reason: `ai_error:${combined}`,
        intentTag: 'ai_error',
        estimatedCostBrl: 0,
        provider: 'fallback',
        transientError: true,
        errorDetail: combined.slice(0, 200),
      };
    }

    return {
      action: 'HANDOFF_HUMAN',
      reason: 'no_ai_key_configured',
      intentTag: 'config_missing',
      estimatedCostBrl: 0,
      provider: 'fallback',
    };
  }

  private async buildEffectiveSystemPrompt(): Promise<string> {
    if (!this.repo.listActiveLearnedSkills) return SYSTEM_PROMPT_AI_BRAIN;
    try {
      const skills = await this.repo.listActiveLearnedSkills('instagram');
      if (!skills || skills.length === 0) return SYSTEM_PROMPT_AI_BRAIN;
      const lines = skills.map(
        (s) => `- [${s.shortCode}][${s.category}] ${s.title ? `${s.title}: ` : ''}${s.ruleText}`,
      );
      return [
        SYSTEM_PROMPT_AI_BRAIN,
        '',
        'MEMÓRIA VIVA DA OPERAÇÃO (regras, processos e objeções aprendidas com o titular Miguel — aplique sempre quando relevantes ao contexto atual):',
        ...lines,
      ].join('\n');
    } catch {
      return SYSTEM_PROMPT_AI_BRAIN;
    }
  }

  private openAiModels(): string[] {
    const primary = this.config.openaiModel.trim();
    const nowMs = Date.now();
    const base = [
      this.lastOpenAiModel || '',
      primary,
      'gpt-5.2',
      'gpt-5',
      'gpt-4.1',
      'gpt-4o',
    ];
    return [...new Set(base.filter(Boolean))].filter((m) => {
      const deadAt = this.deadOpenAiModels.get(m);
      return !deadAt || nowMs - deadAt > 6 * 3_600_000;
    });
  }

  private async callOpenAi(userPrompt: string, systemPrompt: string): Promise<AiDecisionResult> {
    const apiKey = this.config.openaiApiKey.trim();
    let lastErr: Error = new Error('openai_unknown');
    for (const model of this.openAiModels()) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const isReasoning = /^gpt-5|^o[134]/i.test(model);
          const payload: Record<string, unknown> = {
            model,
            response_format: { type: 'json_object' },
            messages: [
              {
                role: 'system',
                content:
                  systemPrompt
                  + '\nRetorne JSON estrito com as chaves obrigatórias: action ("NO_REPLY"|"REPLY_ONLY"|"SEND_INVITE"|"SEND_OFFER"|"SEND_LINK"|"SEND_DOWNSELL"|"SEND_DOWNSELL_LINK"|"SEND_B2C_STORE"|"PURCHASE_CONFIRMED"|"HANDOFF_HUMAN"), replyText (string opcional), reason (string) e intentTag (string).',
              },
              { role: 'user', content: userPrompt },
            ],
          };
          if (isReasoning) {
            payload.max_completion_tokens = 1200;
          } else {
            payload.temperature = 0.2;
            payload.max_tokens = 1024;
          }
          const res = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(25_000),
          });
          if (!res.ok) {
            const errBody: any = await res.json().catch(() => ({}));
            const detail = errBody?.error?.message
              ? `${res.status}: ${String(errBody.error.message).slice(0, 180)}`
              : `HTTP ${res.status}`;
            if (res.status === 404) {
              this.deadOpenAiModels.set(model, Date.now());
              lastErr = new Error(`${model}:${detail}`);
              break;
            }
            lastErr = new Error(`${model}:${detail}`);
            if ((res.status === 429 || res.status >= 500) && attempt < 2) {
              await new Promise((r) => setTimeout(r, 1000));
              continue;
            }
            break;
          }
          const data: any = await res.json();
          const rawText = String(data?.choices?.[0]?.message?.content || '');
          if (!rawText) {
            lastErr = new Error(`${model}:empty_candidate`);
            break;
          }
          const inTokens = Number(data?.usage?.prompt_tokens || 600);
          const outTokens = Number(data?.usage?.completion_tokens || 180);
          const costUsd = (inTokens * 1.75 + outTokens * 10.0) / 1_000_000;
          const costBrl = Number((costUsd * this.config.usdToBrl).toFixed(5));
          this.lastOpenAiModel = model;
          return safeParseAiJson(rawText, 'openai', Math.max(costBrl, 0.002), model);
        } catch (err: any) {
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 1000));
            continue;
          }
          break;
        }
      }
    }
    throw lastErr;
  }

  private geminiModels(): string[] {
    const rawPrimary = this.config.geminiModel.trim();
    // Nunca priorizar flash-lite quando houver modelos Pro ou Flash completos disponíveis.
    const primaryModel = /flash-lite/i.test(rawPrimary) ? '' : rawPrimary;
    const nowMs = Date.now();
    const base = [
      this.lastWorkingModel || '',
      ...this.discoveredModels,
      primaryModel,
      'gemini-3.1-pro-preview',
      'gemini-2.5-pro',
      'gemini-3-flash-preview',
      'gemini-2.5-flash',
      'gemini-flash-latest',
    ];
    return [...new Set(base.filter(Boolean))].filter((m) => {
      const deadAt = this.deadModels.get(m);
      return !deadAt || nowMs - deadAt > 6 * 3_600_000;
    });
  }

  private async discoverGeminiModels(): Promise<string[]> {
    const apiKey = this.config.geminiApiKey.trim();
    if (!apiKey) return [];
    const nowMs = Date.now();
    if (this.discoveredModels.length > 0 && nowMs - this.discoveredModelsAt < 6 * 3_600_000) {
      return this.discoveredModels;
    }
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return [];
      const data: any = await res.json();
      const rawModels: any[] = Array.isArray(data?.models) ? data.models : [];
      const candidates = rawModels
        .filter((m) => Array.isArray(m?.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map((m) => String(m?.name || '').replace(/^models\//, ''))
        .filter((id) => /^gemini-/.test(id) && /(?:pro|flash)/i.test(id) && !/tts|image|audio|embedding|live|robotics|computer|exp/i.test(id));
      const score = (id: string) => {
        const ver = id.match(/gemini-(\d+)(?:\.(\d+))?/i);
        const major = ver ? Number(ver[1]) : 0;
        const minor = ver && ver[2] ? Number(ver[2]) : 0;
        const tierBonus = /\bpro\b|-pro/i.test(id) ? 100 : /flash-lite/i.test(id) ? 0 : 30;
        const stableBonus = /preview/i.test(id) ? 0 : 10;
        return major * 1000 + minor * 100 + tierBonus + stableBonus;
      };
      const sorted = [...new Set(candidates)].sort((a, b) => score(b) - score(a)).slice(0, 6);
      if (sorted.length > 0) {
        this.discoveredModels = sorted;
        this.discoveredModelsAt = nowMs;
      }
      return sorted;
    } catch {
      return [];
    }
  }

  private async callGemini(userPrompt: string, systemPrompt: string): Promise<AiDecisionResult> {
    const tried = new Set<string>();
    let lastErr: Error = new Error('unknown');

    const tryList = async (models: string[]): Promise<AiDecisionResult | undefined> => {
      for (const model of models) {
        if (tried.has(model)) continue;
        tried.add(model);
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            const res = await this.callGeminiSingleModel(model, userPrompt, systemPrompt);
            this.lastWorkingModel = model;
            return res;
          } catch (err: any) {
            lastErr = err instanceof Error ? err : new Error(String(err));
            const msg = lastErr.message;
            if (/\b404\b|NOT_FOUND/i.test(msg)) {
              this.deadModels.set(model, Date.now());
              break;
            }
            const isTransient = /\b(429|500|502|503|504|UNAVAILABLE|OVERLOADED|TIMEOUT|ABORT|FETCH|NETWORK|EMPTY_CANDIDATE)\b/i.test(msg);
            if (isTransient && attempt < 2) {
              await new Promise((r) => setTimeout(r, attempt * 1000));
              continue;
            }
            break;
          }
        }
      }
      return undefined;
    };

    const first = await tryList(this.geminiModels());
    if (first) return first;

    const discovered = await this.discoverGeminiModels();
    if (discovered.length > 0) {
      const second = await tryList(discovered);
      if (second) return second;
    }
    throw lastErr;
  }

  private async callGeminiSingleModel(model: string, userPrompt: string, systemPrompt: string): Promise<AiDecisionResult> {
    const apiKey = this.config.geminiApiKey.trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent`;

    const generationConfig: Record<string, unknown> = {
      temperature: 0.2,
      maxOutputTokens: 1024,
      responseMimeType: 'application/json',
      responseSchema: AI_RESPONSE_SCHEMA,
    };
    if (model.includes('2.5') && !model.includes('pro')) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig,
      }),
      signal: AbortSignal.timeout(25_000),
    });

    if (!res.ok) {
      const errBody: any = await res.json().catch(() => ({}));
      const detail = errBody?.error?.message
        ? `${res.status} (${String(errBody.error.status || '')}): ${String(errBody.error.message).slice(0, 180)}`
        : `HTTP ${res.status}`;
      throw new Error(detail);
    }
    const data: any = await res.json();
    const parts: any[] = Array.isArray(data?.candidates?.[0]?.content?.parts)
      ? data.candidates[0].content.parts
      : [];
    const textPart = parts.find((p) => !p?.thought && typeof p?.text === 'string') ?? parts[0];
    const rawText = String(textPart?.text || '');
    if (!rawText) {
      throw new Error(`empty_candidate:${String(data?.candidates?.[0]?.finishReason || 'unknown')}`);
    }
    const promptTokens = Number(data?.usageMetadata?.promptTokenCount || 600);
    const outTokens = Number(data?.usageMetadata?.candidatesTokenCount || 150);
    // Estimativa conservadora Gemini 2.5 Flash em USD -> BRL
    const costUsd = (promptTokens * 0.15 + outTokens * 0.6) / 1_000_000;
    const costBrl = Number((costUsd * this.config.usdToBrl).toFixed(5));

    return safeParseAiJson(rawText, 'gemini', Math.max(costBrl, 0.001), model);
  }

  private async callAnthropic(userPrompt: string, systemPrompt: string): Promise<AiDecisionResult> {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.config.anthropicApiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.config.anthropicModel,
        max_tokens: 512,
        temperature: 0.2,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data: any = await res.json();
    const rawText = String(data?.content?.[0]?.text || '');
    const inTokens = Number(data?.usage?.input_tokens || 600);
    const outTokens = Number(data?.usage?.output_tokens || 150);
    const costUsd = (inTokens * 0.8 + outTokens * 4.0) / 1_000_000;
    const costBrl = Number((costUsd * this.config.usdToBrl).toFixed(5));

    return safeParseAiJson(rawText, 'anthropic', Math.max(costBrl, 0.002));
  }
}
