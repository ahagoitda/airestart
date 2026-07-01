import type { Episode, StorySession } from '@/types';
import { getCurrentScene } from '@/lib/story-engine';
import { personalize } from '@/lib/presets';
import { getReadyProvider, getSelectedProvider } from '@/lib/providers';
import { generateEpisodeDirect } from '@/lib/ai-direct';
import type { DirectGenerateRequest } from '@/lib/prompt';

// AI 실시간 생성 (프리미엄 전용).
//
// 두 가지 경로를 지원한다:
//   1) 직결(BYOK): 사용자가 설정에서 API 키를 넣었거나 로컬 AI를 골랐으면,
//      앱이 제공자 API를 직접 호출한다 (프록시 서버 불필요).
//   2) 프록시: EXPO_PUBLIC_API_URL이 설정돼 있으면 Vercel Edge Function 경유
//      (키는 서버에만). RAG·일관성 검증 등 서버 파이프라인을 탄다.
// 직결 설정이 있으면 직결을 우선하고, 없으면 프록시로 폴백한다.

const API_URL = process.env.EXPO_PUBLIC_API_URL;

/** 직전 장면에서 다음 화로 넘길 발췌 길이 — 장면 연속성(장소·시간·인물) 유지용 */
const EXCERPT_LENGTH = 700;

export interface GenerateRequest extends DirectGenerateRequest {
  sessionId: string;
  /** 프록시 경로에서 사용할 제공자 id (미지정 시 서버 기본값) */
  provider?: string | null;
}

/** 프록시 서버가 설정돼 있는가 */
export function isProxyAvailable(): boolean {
  return Boolean(API_URL);
}

/** 프록시 또는 직결 중 하나라도 사용 가능한가 (비동기 — 직결 설정 확인 포함) */
export async function isAiReady(): Promise<boolean> {
  if (API_URL) return true;
  return (await getReadyProvider()) !== null;
}

/** 세션에서 생성 요청 본문을 만든다 (직결·프록시 공용) */
function buildRequest(session: StorySession): GenerateRequest {
  const lastChoice = session.history.at(-1)?.choiceText ?? null;
  const scene = getCurrentScene(session);
  const lastSceneExcerpt = scene
    ? personalize(scene.content, session.profile.name).slice(-EXCERPT_LENGTH)
    : null;
  return {
    sessionId: session.id,
    profile: session.profile,
    currentEpisode: session.currentEpisode + 1,
    summary: session.summary,
    lastChoice,
    lastSceneExcerpt,
  };
}

export async function generateEpisode(session: StorySession): Promise<Episode> {
  const req = buildRequest(session);

  // 1) 직결(BYOK) — 사용자가 키를 넣었거나 로컬을 선택한 경우
  const provider = await getReadyProvider();
  if (provider) {
    return generateEpisodeDirect(req, provider);
  }

  // 2) 프록시 폴백
  if (!API_URL) {
    throw new Error(
      'AI가 설정되지 않았습니다. 설정 > AI 모델에서 API 키를 입력하거나 로컬 AI를 연결해 주세요.',
    );
  }
  const selected = await getSelectedProvider();
  const res = await fetch(`${API_URL}/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...req, provider: selected }),
  });
  if (!res.ok) {
    const detail = await res
      .json()
      .then((d: { error?: string }) => d.error)
      .catch(() => null);
    throw new Error(detail ?? `에피소드 생성 실패 (${res.status})`);
  }
  return (await res.json()) as Episode;
}
