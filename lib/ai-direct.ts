// 직결(BYOK) 생성 — 프록시 서버 없이 앱이 제공자의 OpenAI 호환 API를 직접 호출한다.
// 온라인 제공자는 사용자가 입력한 키를, 로컬(Ollama/LM Studio)은 서버 주소만으로 동작한다.

import type { Choice, Episode } from '@/types';
import {
  buildSystemPrompt,
  buildUserMessage,
  EPISODE_JSON_SCHEMA,
  type DirectGenerateRequest,
} from '@/lib/prompt';
import type { EffectiveProvider } from '@/lib/providers';

type JsonMode = 'json_schema' | 'json_object' | 'none';

interface RawEpisode {
  episodeNumber?: number;
  title?: string;
  content?: string;
  choices?: unknown;
}

function jsonModes(supportsSchema: boolean): JsonMode[] {
  return supportsSchema
    ? ['json_schema', 'json_object', 'none']
    : ['json_object', 'none'];
}

function responseFormat(mode: JsonMode): Record<string, unknown> | undefined {
  if (mode === 'json_schema') {
    return { type: 'json_schema', json_schema: EPISODE_JSON_SCHEMA };
  }
  if (mode === 'json_object') return { type: 'json_object' };
  return undefined;
}

/** 로컬·소형 모델이 종종 감싸는 ```json 코드블록을 벗겨낸다 */
function stripCodeFence(s: string): string {
  const t = s.trim();
  if (t.startsWith('```')) {
    return t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  }
  return t;
}

/** 모델이 돌려준 choices를 앱이 기대하는 3개 선택지로 정규화한다 */
function normalizeChoices(raw: unknown, episodeNumber: number): Choice[] {
  const arr = Array.isArray(raw) ? raw : [];
  const choices: Choice[] = arr.slice(0, 3).map((c, i) => {
    const obj = (c ?? {}) as Record<string, unknown>;
    return {
      id: typeof obj.id === 'string' && obj.id ? obj.id : `ep${episodeNumber}_c${i + 1}`,
      text: typeof obj.text === 'string' ? obj.text : `선택 ${i + 1}`,
      isPremium: i === 2, // 세 번째(모험) 선택지만 프리미엄
    };
  });
  // 선택지가 부족하면 채워서 UI가 깨지지 않게 한다
  while (choices.length < 3) {
    const i = choices.length;
    choices.push({
      id: `ep${episodeNumber}_c${i + 1}`,
      text: i === 2 ? '운명을 거스르는 선택 🔒' : '조용히 상황을 지켜본다',
      isPremium: i === 2,
    });
  }
  // 세 번째만 프리미엄
  choices.forEach((c, i) => (c.isPremium = i === 2));
  return choices;
}

export interface DirectSessionInput extends DirectGenerateRequest {}

/**
 * 제공자에 직접 요청해 한 에피소드를 생성한다.
 * json_schema → json_object → none 순으로 폴백하며, 실패 시 명확한 에러를 던진다.
 */
export async function generateEpisodeDirect(
  req: DirectSessionInput,
  provider: EffectiveProvider,
): Promise<Episode> {
  const system = buildSystemPrompt(req);
  const user = buildUserMessage(req);
  let lastError = '';

  for (const mode of jsonModes(provider.supportsJsonSchema)) {
    const format = responseFormat(mode);
    const content =
      mode === 'json_schema'
        ? user
        : `${user}\n\n반드시 다음 형태의 JSON만 출력(코드블록·설명 없이): {"episodeNumber": number, "title": string, "content": string, "choices": [{"id": string, "text": string, "isPremium": boolean} x3, 마지막만 isPremium true]}`;

    let res: Response;
    try {
      res = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: provider.model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content },
          ],
          ...(format ? { response_format: format } : {}),
          temperature: 0.9,
          max_tokens: 3000,
        }),
      });
    } catch {
      throw new Error(
        provider.isLocal
          ? `로컬 서버에 연결할 수 없습니다 (${provider.baseUrl}). 서버 실행 여부와 주소를 확인해 주세요.`
          : '네트워크 오류로 AI에 연결하지 못했습니다.',
      );
    }

    if (res.status === 400) {
      // 이 response_format 미지원 → 다음 모드로 폴백
      lastError = await res.text().catch(() => '');
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error('API 키가 올바르지 않습니다. 설정에서 키를 확인해 주세요.');
    }
    if (res.status === 429) {
      throw new Error('요청 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.');
    }
    if (!res.ok) {
      lastError = await res.text().catch(() => '');
      throw new Error(`AI 호출 실패 (HTTP ${res.status}).`);
    }

    const data = (await res.json().catch(() => null)) as {
      choices?: { message?: { content?: string } }[];
    } | null;
    const rawText = data?.choices?.[0]?.message?.content;
    if (!rawText) {
      lastError = '빈 응답';
      continue;
    }
    let parsed: RawEpisode;
    try {
      parsed = JSON.parse(stripCodeFence(rawText)) as RawEpisode;
    } catch {
      // JSON 파싱 실패 — 구조화 강제가 약한 모드였다면 다음 모드로 재시도
      lastError = 'JSON 파싱 실패';
      continue;
    }
    return {
      episodeNumber: parsed.episodeNumber ?? req.currentEpisode,
      title: typeof parsed.title === 'string' ? parsed.title : `${req.currentEpisode}화`,
      content: typeof parsed.content === 'string' ? parsed.content : '',
      choices: normalizeChoices(parsed.choices, parsed.episodeNumber ?? req.currentEpisode),
    };
  }

  throw new Error(
    `에피소드 생성에 실패했습니다. 모델이 올바른 형식을 반환하지 않았습니다.${
      lastError ? ` (${lastError.slice(0, 120)})` : ''
    }`,
  );
}
