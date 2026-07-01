// POST /api/generate — AI 에피소드 생성 프록시 (Vercel Edge Function)
//
// 파이프라인 (빌드 스펙):
//   1. RAG 검색: pgvector에서 관련 이전 이벤트 조회
//   2. 컨텍스트 조립: 캐릭터 시트 + 요약 + RAG 결과 + 직전 장면 발췌
//   3. LLM 호출 (제공자 선택 가능, structured output)
//   4. Claude Haiku 일관성 검증 → 모순 발견 시 피드백과 함께 1회 재생성
//
// 제공자(OpenAI/Grok/Gemma/Groq/로컬 Ollama·LM Studio)는 요청의 provider
// 필드로 선택하며, 실제 접속 정보(baseUrl·키·모델)는 server/lib/providers.ts
// 레지스트리에서 해석한다. API 키는 이 서버의 환경변수에만 존재한다.

import {
  buildSystemPrompt,
  episodeJsonSchema,
  type GenerateRequest,
} from '../lib/prompt.js';
import { saveStoryEvent, searchRelatedEvents } from '../lib/rag.js';
import { checkConsistency, isConsistencyCheckEnabled } from '../lib/consistency.js';
import { tryConsumeGeneration } from '../lib/limits.js';
import {
  getProviderApiKey,
  resolveProvider,
  type JsonMode,
  type ProviderDef,
} from '../lib/providers.js';

export const config = { runtime: 'edge' };

interface GeneratedEpisode {
  episodeNumber: number;
  title: string;
  content: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function isValidRequest(body: unknown): body is GenerateRequest {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  const p = b.profile as Record<string, unknown> | undefined;
  return (
    typeof b.sessionId === 'string' &&
    typeof b.currentEpisode === 'number' &&
    b.currentEpisode >= 1 &&
    b.currentEpisode <= 50 &&
    typeof b.summary === 'string' &&
    (b.lastChoice === null || typeof b.lastChoice === 'string') &&
    (b.lastSceneExcerpt == null || typeof b.lastSceneExcerpt === 'string') &&
    (b.provider == null || typeof b.provider === 'string') &&
    (b.model == null || typeof b.model === 'string') &&
    typeof p === 'object' &&
    p !== null &&
    typeof p.name === 'string' &&
    typeof p.persona === 'string' &&
    typeof p.regret === 'string' &&
    typeof p.returnEra === 'string'
  );
}

/** 제공자의 구조화 출력 지원 수준에 따른 시도 순서 */
function jsonModes(provider: ProviderDef): JsonMode[] {
  return provider.supportsJsonSchema
    ? ['json_schema', 'json_object', 'none']
    : ['json_object', 'none'];
}

/** 선택한 JSON 모드에 맞는 response_format (none이면 undefined) */
function responseFormat(mode: JsonMode): Record<string, unknown> | undefined {
  if (mode === 'json_schema') return { type: 'json_schema', json_schema: episodeJsonSchema };
  if (mode === 'json_object') return { type: 'json_object' };
  return undefined;
}

/** OpenAI 호환 API 호출 → 에피소드 JSON. 실패 시 null. */
async function generateOnce(
  provider: ProviderDef,
  model: string,
  apiKey: string,
  systemPrompt: string,
  userMessage: string,
): Promise<GeneratedEpisode | null> {
  // json_schema 미지원 제공자(Gemma/Groq/로컬 일부)는 json_object → none 순으로 폴백
  for (const mode of jsonModes(provider)) {
    const format = responseFormat(mode);
    // 구조화 출력을 못 쓰는 경우 프롬프트로 JSON 형태를 명시한다
    const content =
      mode === 'json_schema'
        ? userMessage
        : `${userMessage}\n\n반드시 다음 형태의 JSON만 출력(코드블록·설명 없이): {"episodeNumber": number, "title": string, "content": string, "choices": [{"id": string, "text": string, "isPremium": boolean} x3, 마지막만 isPremium true]}`;
    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content },
        ],
        ...(format ? { response_format: format } : {}),
        temperature: 0.9,
        // 본문 700~1,200자 + 선택지 3개가 잘리지 않도록 여유 확보
        max_tokens: 3000,
      }),
    });
    if (res.status === 400) {
      // 제공자가 이 response_format을 미지원 → 다음 모드로 재시도
      console.warn(`[${provider.id}] response_format=${mode} 미지원, 폴백`);
      continue;
    }
    if (!res.ok) {
      console.error(`[${provider.id}] LLM 호출 실패:`, res.status, await res.text());
      return null;
    }
    const data = (await res.json()) as {
      choices: { message: { content: string } }[];
    };
    const raw = data.choices?.[0]?.message?.content;
    if (!raw) return null;
    try {
      return JSON.parse(stripCodeFence(raw)) as GeneratedEpisode;
    } catch {
      // JSON 파싱 실패는 다음 모드로 넘어가도 소용없으므로 종료
      console.error(`[${provider.id}] JSON 파싱 실패`);
      return null;
    }
  }
  return null;
}

/** 로컬·소형 모델이 종종 감싸는 ```json 코드블록을 벗겨낸다 */
function stripCodeFence(s: string): string {
  const t = s.trim();
  if (t.startsWith('```')) {
    return t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  }
  return t;
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return json({ error: 'POST만 지원합니다.' }, 405);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: '잘못된 JSON 본문입니다.' }, 400);
  }
  if (!isValidRequest(body)) {
    return json({ error: '요청 형식이 올바르지 않습니다.' }, 400);
  }

  // 제공자 선택 (요청 없으면 서버 기본값). 설정 안 된 제공자면 거부.
  const provider = resolveProvider(body.provider);
  if (!provider) {
    return json(
      {
        error: body.provider
          ? `'${body.provider}' 제공자가 서버에 설정되지 않았습니다.`
          : '사용 가능한 AI 제공자가 없습니다. 서버에 API 키를 설정해 주세요.',
      },
      body.provider ? 400 : 503,
    );
  }
  const apiKey = getProviderApiKey(provider);
  const model = body.model?.trim() || provider.defaultModel;

  // 폭주 방지: 일일 전체 생성 한도 (과금 하드 캡)
  if (!(await tryConsumeGeneration())) {
    return json(
      { error: '오늘의 AI 생성 한도에 도달했습니다. 내일 다시 시도해 주세요.' },
      429,
    );
  }

  // RAG: 마지막 선택과 관련된 이전 사건 검색 (Supabase·임베딩 키 미설정 시 빈 컨텍스트)
  const ragQuery = body.lastChoice ?? body.summary;
  const ragResults = await searchRelatedEvents(body.sessionId, ragQuery).catch(() => '');
  const systemPrompt = buildSystemPrompt(body, ragResults);
  const userMessage = `${body.currentEpisode}화를 작성해주세요.`;

  let episode = await generateOnce(provider, model, apiKey, systemPrompt, userMessage);
  if (!episode) {
    return json({ error: '에피소드 생성에 실패했습니다.' }, 502);
  }

  // 일관성 검증 (Claude Haiku) — 모순 발견 시 피드백을 주고 1회 재생성
  if (isConsistencyCheckEnabled()) {
    const check = await checkConsistency(body, episode);
    if (!check.consistent && check.problems.length > 0) {
      console.warn('일관성 문제 발견, 재생성:', check.problems);
      const retryMessage = `${userMessage}

[검수 피드백 — 이전 초고에서 발견된 모순. 반드시 수정해서 다시 쓸 것]
${check.problems.map((p) => `- ${p}`).join('\n')}`;
      const retried = await generateOnce(provider, model, apiKey, systemPrompt, retryMessage);
      if (retried) episode = retried;
    }
  }

  // 생성된 에피소드를 RAG 사건으로 저장 — 실패해도 응답은 정상 반환
  await saveStoryEvent(
    body.sessionId,
    episode.episodeNumber,
    `${episode.title}: ${episode.content}`,
  ).catch((e) => console.error('사건 저장 실패:', e));

  return json(episode);
}
