// AI 제공자 레지스트리 — 온라인/로컬 LLM을 한 곳에서 정의하고 요청마다 선택한다.
//
// 지원 제공자는 모두 OpenAI 호환 /chat/completions 를 노출하므로
// generate.ts 의 호출 코드를 그대로 재사용한다. 새 제공자를 추가하려면
// 여기에 항목 하나만 넣으면 된다.
//
// 각 제공자는 다음 환경변수로 덮어쓸 수 있다:
//   AI_<ID>_BASE_URL  · AI_<ID>_MODEL  · <APIKEYENV>
// 예) AI_XAI_MODEL=grok-3, AI_OLLAMA_BASE_URL=https://tunnel.example/v1
//
// 로컬 제공자(Ollama/LM Studio)는 API 키가 필요 없지만, 프록시가 실제로
// 해당 호스트에 접근 가능해야 한다(자체 호스팅 프록시 또는 터널 주소를
// AI_OLLAMA_BASE_URL 로 지정).

/** 구조화 출력 시도 순서 — 400을 받으면 다음 단계로 폴백한다 */
export type JsonMode = 'json_schema' | 'json_object' | 'none';

export interface ProviderDef {
  id: string;
  /** 설정 화면에 노출되는 이름 */
  label: string;
  /** 한 줄 설명 (클라이언트 UI용) */
  description: string;
  baseUrl: string;
  defaultModel: string;
  /** API 키가 담긴 환경변수 이름. 로컬 제공자는 null */
  apiKeyEnv: string | null;
  isLocal: boolean;
  /** 최고 수준 구조화 출력 지원 여부 (false면 json_object부터 시도) */
  supportsJsonSchema: boolean;
}

const DEFAULTS: ProviderDef[] = [
  {
    id: 'openai',
    label: 'OpenAI GPT-4o mini',
    description: '기본값 · 안정적인 품질',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    apiKeyEnv: 'OPENAI_API_KEY',
    isLocal: false,
    supportsJsonSchema: true,
  },
  {
    id: 'xai',
    label: 'Grok (xAI)',
    description: 'xAI 그록 · 실시간 감각의 문장',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-2-latest',
    apiKeyEnv: 'XAI_API_KEY',
    isLocal: false,
    supportsJsonSchema: true,
  },
  {
    id: 'google',
    label: 'Gemma (Google AI)',
    description: 'Gemma 3n E4B · 가볍고 빠름',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemma-3n-e4b-it',
    apiKeyEnv: 'GEMINI_API_KEY',
    isLocal: false,
    // Gemma 계열은 response_format 지원이 불안정 → json_object부터 시도
    supportsJsonSchema: false,
  },
  {
    id: 'groq',
    label: 'Groq (무료 티어)',
    description: 'Llama 3.3 70B · 매우 빠른 추론',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    apiKeyEnv: 'GROQ_API_KEY',
    isLocal: false,
    supportsJsonSchema: false,
  },
  {
    id: 'ollama',
    label: '로컬 Ollama',
    description: '내 컴퓨터에서 실행 · 무료·비공개',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:14b',
    apiKeyEnv: null,
    isLocal: true,
    supportsJsonSchema: false,
  },
  {
    id: 'lmstudio',
    label: '로컬 LM Studio',
    description: '내 컴퓨터에서 실행 · 무료·비공개',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    apiKeyEnv: null,
    isLocal: true,
    supportsJsonSchema: false,
  },
];

/** 환경변수 접두사용 정규화 (openai → AI_OPENAI_BASE_URL) */
function envKey(id: string, suffix: string): string {
  return `AI_${id.toUpperCase()}_${suffix}`;
}

/** 환경변수 오버라이드를 적용한 제공자 정의 */
function withOverrides(def: ProviderDef): ProviderDef {
  const baseUrl = process.env[envKey(def.id, 'BASE_URL')];
  const model = process.env[envKey(def.id, 'MODEL')];
  const merged: ProviderDef = {
    ...def,
    baseUrl: baseUrl?.trim() || def.baseUrl,
    defaultModel: model?.trim() || def.defaultModel,
  };
  // 하위 호환: openai 제공자는 기존 OPENAI_BASE_URL / OPENAI_MODEL 도 존중
  if (def.id === 'openai') {
    merged.baseUrl = process.env.OPENAI_BASE_URL?.trim() || merged.baseUrl;
    merged.defaultModel = process.env.OPENAI_MODEL?.trim() || merged.defaultModel;
  }
  return merged;
}

const REGISTRY: Map<string, ProviderDef> = new Map(
  DEFAULTS.map((d) => [d.id, withOverrides(d)]),
);

/** 이 제공자를 실제로 사용할 수 있는가(로컬이거나 API 키가 설정됨) */
export function isProviderConfigured(def: ProviderDef): boolean {
  if (def.isLocal) return true;
  return Boolean(def.apiKeyEnv && process.env[def.apiKeyEnv]?.trim());
}

/** 제공자의 API 키. 로컬은 자리표시자(호환용)를 반환한다 */
export function getProviderApiKey(def: ProviderDef): string {
  if (def.apiKeyEnv) {
    const key = process.env[def.apiKeyEnv]?.trim();
    if (key) return key;
  }
  // 로컬 서버는 Authorization 값을 무시하지만, 없으면 거부하는 구현도 있어 자리표시자를 채운다
  return process.env[envKey(def.id, 'API_KEY')]?.trim() || 'local';
}

/** 현재 사용 가능한 제공자 목록 (설정되지 않은 온라인 제공자는 제외) */
export function listAvailableProviders(): ProviderDef[] {
  return [...REGISTRY.values()].filter(isProviderConfigured);
}

/** 기본 제공자 id — DEFAULT_AI_PROVIDER 우선, 없으면 사용 가능한 첫 제공자 */
export function getDefaultProviderId(): string {
  const configured = process.env.DEFAULT_AI_PROVIDER?.trim();
  if (configured && REGISTRY.get(configured) && isProviderConfigured(REGISTRY.get(configured)!)) {
    return configured;
  }
  const available = listAvailableProviders();
  return available[0]?.id ?? 'openai';
}

/**
 * 요청된 제공자 id를 해석한다.
 * - 알 수 없는 id → null
 * - 설정되지 않은(키 없는) 제공자 → null
 * - id 미지정 → 기본 제공자
 */
export function resolveProvider(id?: string | null): ProviderDef | null {
  const targetId = id?.trim() || getDefaultProviderId();
  const def = REGISTRY.get(targetId);
  if (!def || !isProviderConfigured(def)) return null;
  return def;
}
