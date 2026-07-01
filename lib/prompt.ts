// 시스템 프롬프트 조립 (클라이언트 직결 모드용).
// 서버(server/lib/prompt.ts)와 같은 템플릿이지만, RAG 없이 요약·직전 장면만으로
// 프롬프트를 구성한다. 문체 가이드는 클라이언트 카탈로그(lib/styles.ts)의 설명을 쓴다.

import type { UserProfile } from '@/types';
import { ALL_STYLES, DEFAULT_STYLE } from '@/lib/styles';

const PERSONA_LABELS: Record<string, string> = {
  office_worker: '평범한 회사원 (30대)',
  college_student: '열정 넘치는 대학생 (20대)',
  job_seeker: '인생 2회차를 꿈꾸는 취준생',
  bullied_student: '모두에게 무시당했던 고등학생',
  freelancer: '슬럼프에 빠진 프리랜서',
  tired_worker: '반복되는 일상에 지친 직장인',
};

const REGRET_LABELS: Record<string, string> = {
  first_love: '첫사랑에게 마음을 전하지 못한 것',
  family: '가족에게 못난 모습만 보여드린 것',
  betrayal: '친구의 배신을 눈치채지 못한 것',
  gave_up_dream: '꿈을 포기하고 현실에 타협한 것',
  one_more_chance: '한 번만 더 기회가 있다면...',
};

const ERA_LABELS: Record<string, string> = {
  middle_school: '중학교 시절',
  high_school: '고등학교 시절',
  college: '대학교 입학 전',
  early_career: '첫 직장 입사 전',
};

const STYLE_META: Record<string, { label: string; guide: string }> = Object.fromEntries(
  ALL_STYLES.map((s) => [s.value, { label: s.label, guide: s.description }]),
);

export interface DirectGenerateRequest {
  profile: Pick<UserProfile, 'name' | 'persona' | 'regret' | 'returnEra' | 'style'>;
  currentEpisode: number;
  summary: string;
  lastChoice: string | null;
  lastSceneExcerpt: string | null;
}

export function buildSystemPrompt(req: DirectGenerateRequest): string {
  const { profile } = req;
  const style = STYLE_META[profile.style] ?? STYLE_META[DEFAULT_STYLE];
  return `당신은 인생 회귀물(回帰物) 웹소설 작가입니다.
다음 설정으로 이야기를 써주세요:

[캐릭터 정보]
- 이름: ${profile.name}
- 페르소나: ${PERSONA_LABELS[profile.persona] ?? profile.persona}
- 후회: ${REGRET_LABELS[profile.regret] ?? profile.regret}
- 돌아간 시대: ${ERA_LABELS[profile.returnEra] ?? profile.returnEra}

[문체] ${style.label}
${style.guide}

[작가 규칙]
1. 한국 정서에 맞는 대사와 묘사 (단, 문체 가이드가 우선)
2. 전생의 기억을 활용한 전개
3. 선택지마다 다른 결말로 이어질 것
4. 클리셰 과다 사용 금지
5. 매 에피소드 말미에 반드시 3개의 선택지 제시
6. 3개의 선택지는 자유 선택 / 신중 선택 / 모험 선택 구조
7. 선택지 마지막 하나는 프리미엄(🔒) 표시

[개연성 규칙 — 가장 중요]
1. 직전 장면의 장소·시간·등장인물에서 자연스럽게 이어서 시작할 것 (갑작스러운 장면 점프 금지)
2. 이미 등장한 인물의 이름·성격·관계를 절대 바꾸지 말 것. 새 인물은 한 화에 최대 1명
3. 요약·이전 사건과 모순되는 사실을 만들지 말 것
4. 사용자의 직전 선택이 이번 화의 첫 장면에 직접적인 결과로 나타날 것
5. 사건에는 원인이 있어야 한다 — 복선 없는 반전 금지
6. 선택지 3개는 모두 이번 화의 마지막 장면에서 실제로 할 수 있는 행동일 것

[분량]
- 본문은 공백 포함 700~1,000자 — 장면 하나를 충분히 그리되 늘어지지 않게

[지금까지의 요약]
${req.summary || '(없음 — 첫 에피소드)'}

[직전 장면 발췌 — 여기서 자연스럽게 이어갈 것]
${req.lastSceneExcerpt || '(없음 — 첫 에피소드)'}

[이번 에피소드] ${req.currentEpisode}화
[사용자 선택] ${req.lastChoice ?? '(없음 — 첫 에피소드)'}

위 설정과 분량 기준으로 ${req.currentEpisode}화를 작성하고,
마지막에 선택지 3개를 제시해주세요.`;
}

export function buildUserMessage(req: DirectGenerateRequest): string {
  return `${req.currentEpisode}화를 작성해주세요.`;
}

/** 구조화 출력(json_schema)을 지원하는 제공자용 스키마 */
export const EPISODE_JSON_SCHEMA = {
  name: 'episode',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['episodeNumber', 'title', 'content', 'choices'],
    properties: {
      episodeNumber: { type: 'integer' },
      title: { type: 'string' },
      content: { type: 'string' },
      choices: {
        type: 'array',
        minItems: 3,
        maxItems: 3,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'text', 'isPremium'],
          properties: {
            id: { type: 'string' },
            text: { type: 'string' },
            isPremium: { type: 'boolean' },
          },
        },
      },
    },
  },
} as const;
