// AI 제공자 (클라이언트) — 프록시 서버 없이도 앱에서 바로 쓸 수 있는 BYOK 구조.
//
// 사용자는 설정 화면에서 제공자를 고르고,
//   · 온라인(OpenAI/Grok/Gemma/Groq): 본인 API 키를 입력하면
//   · 로컬(Ollama/LM Studio): 서버 주소만 맞으면
// 앱이 해당 제공자의 OpenAI 호환 엔드포인트로 직접 요청한다(직결 모드).
//
// 키·주소·모델은 기기(AsyncStorage)에만 저장된다. Vercel 프록시(EXPO_PUBLIC_API_URL)를
// 함께 쓰면, 키를 비워둔 제공자는 프록시 경유로 폴백된다(lib/ai.ts).

import AsyncStorage from '@react-native-async-storage/async-storage';

const SELECTED_KEY = 'regressor.ai.provider';
const CONFIGS_KEY = 'regressor.ai.configs';

/** 내장 제공자 정의 (서버 레지스트리와 동일한 목록) */
export interface CatalogProvider {
  id: string;
  label: string;
  description: string;
  /** 기본 엔드포인트 (사용자가 덮어쓸 수 있음 — 특히 로컬) */
  defaultBaseUrl: string;
  defaultModel: string;
  isLocal: boolean;
  /** 온라인 제공자는 API 키 필요, 로컬은 불필요 */
  requiresKey: boolean;
  /** 키 발급 안내 링크 (설정 UI용) */
  keyUrl?: string;
  /** 최고 수준 구조화 출력(json_schema) 지원 여부 */
  supportsJsonSchema: boolean;
}

export const PROVIDER_CATALOG: CatalogProvider[] = [
  {
    id: 'openai',
    label: 'OpenAI GPT-4o mini',
    description: '안정적인 품질 · 유료',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    isLocal: false,
    requiresKey: true,
    keyUrl: 'https://platform.openai.com/api-keys',
    supportsJsonSchema: true,
  },
  {
    id: 'xai',
    label: 'Grok (xAI)',
    description: '실시간 감각의 문장 · 유료',
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-2-latest',
    isLocal: false,
    requiresKey: true,
    keyUrl: 'https://console.x.ai',
    supportsJsonSchema: true,
  },
  {
    id: 'google',
    label: 'Gemma (Google AI)',
    description: 'Gemma 3n E4B · 무료 티어 있음',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemma-3n-e4b-it',
    isLocal: false,
    requiresKey: true,
    keyUrl: 'https://aistudio.google.com/apikey',
    supportsJsonSchema: false,
  },
  {
    id: 'groq',
    label: 'Groq',
    description: 'Llama 3.3 70B · 무료 티어, 매우 빠름',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    isLocal: false,
    requiresKey: true,
    keyUrl: 'https://console.groq.com/keys',
    supportsJsonSchema: false,
  },
  {
    id: 'ollama',
    label: '로컬 Ollama',
    description: '내 컴퓨터에서 실행 · 무료·비공개',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:14b',
    isLocal: true,
    requiresKey: false,
    keyUrl: 'https://ollama.com',
    supportsJsonSchema: false,
  },
  {
    id: 'lmstudio',
    label: '로컬 LM Studio',
    description: '내 컴퓨터에서 실행 · 무료·비공개',
    defaultBaseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    isLocal: true,
    requiresKey: false,
    keyUrl: 'https://lmstudio.ai',
    supportsJsonSchema: false,
  },
];

export function getCatalogProvider(id: string): CatalogProvider | undefined {
  return PROVIDER_CATALOG.find((p) => p.id === id);
}

/** 사용자가 기기에 저장한 제공자별 설정 (덮어쓰기) */
export interface ProviderConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

/** 실제 요청에 쓰이는 최종 제공자 설정 (카탈로그 + 사용자 설정 병합) */
export interface EffectiveProvider {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  apiKey?: string;
  isLocal: boolean;
  requiresKey: boolean;
  supportsJsonSchema: boolean;
}

type ConfigMap = Record<string, ProviderConfig>;

async function loadConfigs(): Promise<ConfigMap> {
  try {
    const raw = await AsyncStorage.getItem(CONFIGS_KEY);
    return raw ? (JSON.parse(raw) as ConfigMap) : {};
  } catch {
    return {};
  }
}

/** 특정 제공자의 저장된 설정 조회 */
export async function getProviderConfig(id: string): Promise<ProviderConfig> {
  const configs = await loadConfigs();
  return configs[id] ?? {};
}

/** 모든 제공자의 저장된 설정 (설정 화면에서 상태 배지 표시용) */
export async function getAllConfigs(): Promise<ConfigMap> {
  return loadConfigs();
}

/** 특정 제공자 설정 저장 (부분 갱신). 빈 문자열 필드는 제거 → 기본값으로 복귀 */
export async function saveProviderConfig(
  id: string,
  patch: ProviderConfig,
): Promise<void> {
  try {
    const configs = await loadConfigs();
    const next: ProviderConfig = { ...configs[id], ...patch };
    for (const k of ['apiKey', 'baseUrl', 'model'] as const) {
      if (next[k] != null && next[k]!.trim() === '') delete next[k];
      else if (next[k] != null) next[k] = next[k]!.trim();
    }
    configs[id] = next;
    await AsyncStorage.setItem(CONFIGS_KEY, JSON.stringify(configs));
  } catch {
    // 저장 실패는 조용히 무시
  }
}

/** 카탈로그 기본값 + 사용자 설정을 병합한 최종 제공자 */
export function toEffective(
  provider: CatalogProvider,
  config: ProviderConfig,
): EffectiveProvider {
  return {
    id: provider.id,
    label: provider.label,
    baseUrl: config.baseUrl?.trim() || provider.defaultBaseUrl,
    model: config.model?.trim() || provider.defaultModel,
    apiKey: config.apiKey?.trim() || undefined,
    isLocal: provider.isLocal,
    requiresKey: provider.requiresKey,
    supportsJsonSchema: provider.supportsJsonSchema,
  };
}

/** 이 제공자로 앱에서 직접(BYOK) 생성이 가능한가 — 로컬이거나 키가 입력됨 */
export function isDirectReady(p: EffectiveProvider): boolean {
  return !p.requiresKey || Boolean(p.apiKey);
}

/** 사용자가 고른 제공자 id (미선택 시 null) */
export async function getSelectedProvider(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

/** 제공자 선택 저장 */
export async function setSelectedProvider(id: string | null): Promise<void> {
  try {
    if (id) await AsyncStorage.setItem(SELECTED_KEY, id);
    else await AsyncStorage.removeItem(SELECTED_KEY);
  } catch {
    // 무시
  }
}

/**
 * 직결(BYOK) 모드로 바로 쓸 수 있는 제공자를 고른다.
 * 선택한 제공자가 준비됐으면 그것을, 아니면 준비된 첫 제공자를, 없으면 null.
 */
export async function getReadyProvider(): Promise<EffectiveProvider | null> {
  const configs = await loadConfigs();
  const selectedId = await getSelectedProvider();

  // 1) 사용자가 고른 제공자가 준비됐으면 그것을 쓴다 (로컬 선택 포함)
  if (selectedId) {
    const cat = getCatalogProvider(selectedId);
    if (cat) {
      const eff = toEffective(cat, configs[selectedId] ?? {});
      if (isDirectReady(eff)) return eff;
    }
  }
  // 2) 아무것도 고르지 않았다면, 키를 입력해 둔 온라인 제공자를 자동으로 쓴다.
  //    (로컬은 명시적으로 선택했을 때만 사용 — 서버가 꺼져 있을 수 있으므로)
  for (const cat of PROVIDER_CATALOG) {
    const cfg = configs[cat.id];
    if (cfg?.apiKey?.trim()) return toEffective(cat, cfg);
  }
  return null;
}

/** 선택된 제공자의 최종 설정 (준비 여부와 무관하게) */
export async function getSelectedEffective(): Promise<EffectiveProvider | null> {
  const selectedId = await getSelectedProvider();
  if (!selectedId) return null;
  const cat = getCatalogProvider(selectedId);
  if (!cat) return null;
  return toEffective(cat, await getProviderConfig(selectedId));
}

/**
 * 연결 테스트 — 제공자의 /models 를 호출해 접속 가능 여부를 확인한다.
 * 로컬 서버가 꺼져 있거나 키가 틀리면 실패 메시지를 반환한다.
 */
export async function testConnection(
  p: EffectiveProvider,
): Promise<{ ok: boolean; message: string }> {
  if (p.requiresKey && !p.apiKey) {
    return { ok: false, message: 'API 키를 입력해 주세요.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${p.baseUrl}/models`, {
      headers: p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {},
      signal: controller.signal,
    });
    if (res.ok) return { ok: true, message: '연결 성공 ✓' };
    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: 'API 키가 올바르지 않습니다.' };
    }
    return { ok: false, message: `연결 실패 (HTTP ${res.status})` };
  } catch (e) {
    const aborted = e instanceof Error && e.name === 'AbortError';
    return {
      ok: false,
      message: aborted
        ? '응답 시간 초과 — 서버 주소를 확인해 주세요.'
        : p.isLocal
          ? '로컬 서버에 연결할 수 없습니다. 서버 실행 여부와 주소를 확인해 주세요.'
          : '연결할 수 없습니다. 주소를 확인해 주세요.',
    };
  } finally {
    clearTimeout(timer);
  }
}
