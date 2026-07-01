# Regressor API (Vercel Edge Functions)

AI 에피소드 생성 프록시. 모든 LLM API 키를 클라이언트에 노출하지 않기 위해 모든 호출은 이 서버를 경유한다. **온라인·로컬 여러 제공자**를 지원하며, 앱이 요청마다 어떤 제공자를 쓸지 고른다.

## 배포

```bash
cd server
npx vercel deploy --prod
```

### AI 제공자 설정

키를 설정한 제공자만 `GET /api/providers`에 노출되고 앱 설정 화면에서 선택할 수 있다. 하나 이상만 넣으면 된다.

| 제공자 (id) | 키 환경변수 | 기본 모델 | 종류 |
|---|---|---|---|
| OpenAI (`openai`) | `OPENAI_API_KEY` | `gpt-4o-mini` | 온라인 |
| Grok / xAI (`xai`) | `XAI_API_KEY` | `grok-2-latest` | 온라인 |
| Gemma / Google AI (`google`) | `GEMINI_API_KEY` | `gemma-3n-e4b-it` | 온라인 |
| Groq 무료 티어 (`groq`) | `GROQ_API_KEY` | `llama-3.3-70b-versatile` | 온라인 |
| 로컬 Ollama (`ollama`) | (불필요) | `qwen2.5:14b` | 로컬 |
| 로컬 LM Studio (`lmstudio`) | (불필요) | `local-model` | 로컬 |

제공자별로 접속 정보를 덮어쓸 수 있다:

| 변수 | 설명 |
|---|---|
| `AI_<ID>_MODEL` | 기본 모델 교체. 예: `AI_XAI_MODEL=grok-3`, `AI_GOOGLE_MODEL=gemma-3-4b-it` |
| `AI_<ID>_BASE_URL` | 엔드포인트 교체. 예: 로컬을 터널로 노출 `AI_OLLAMA_BASE_URL=https://tunnel.example/v1` |
| `AI_<ID>_API_KEY` | 로컬 서버가 키를 요구할 때 (선택) |
| `DEFAULT_AI_PROVIDER` | 앱이 따로 고르지 않았을 때의 기본 제공자 id (미설정 시 사용 가능한 첫 제공자) |

> 로컬 제공자(`localhost`)는 프록시가 그 호스트에 실제로 접근할 수 있어야 한다. Vercel 등 클라우드에 배포했다면 `AI_OLLAMA_BASE_URL`을 공개 접근 가능한 터널 주소로 지정하거나, 프록시를 로컬 네트워크에서 실행한다.

### 그 외 환경변수

| 변수 | 설명 |
|---|---|
| `DAILY_GENERATION_LIMIT` | 일일 전체 생성 한도 — 과금 하드 캡 (기본 500, Supabase 필요) |
| `ANTHROPIC_API_KEY` | Claude Haiku(claude-haiku-4-5) 일관성 검증 패스 — 미설정 시 검증 생략 |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | RAG(pgvector) 검색·저장용 |
| `EMBEDDINGS_API_KEY` | RAG 임베딩 키 (미설정 시 `OPENAI_API_KEY` 사용). 채팅 제공자와 무관하게 항상 OpenAI 호환 임베딩 API를 쓴다 |
| `EMBEDDINGS_BASE_URL` / `EMBEDDINGS_MODEL` | 임베딩 엔드포인트·모델 교체 (기본 OpenAI `text-embedding-3-small`) |

> 하위 호환: `openai` 제공자는 기존 `OPENAI_BASE_URL` / `OPENAI_MODEL`도 계속 존중한다.

배포 후 앱의 `.env`에 `EXPO_PUBLIC_API_URL=https://<배포주소>/api` 를 넣는다.

## 엔드포인트

### `GET /api/providers`

현재 서버에 설정되어 사용 가능한 AI 제공자 목록. 앱 설정 화면이 "연결된 AI"만 골라 보여줄 때 사용한다. 키는 노출하지 않는다.

응답:

```json
{
  "providers": [
    { "id": "openai", "label": "OpenAI GPT-4o mini", "description": "...", "model": "gpt-4o-mini", "isLocal": false },
    { "id": "ollama", "label": "로컬 Ollama", "description": "...", "model": "qwen2.5:14b", "isLocal": true }
  ],
  "defaultProvider": "openai"
}
```

### `POST /api/generate`

요청:

```json
{
  "sessionId": "uuid",
  "profile": { "name": "회귀자", "persona": "office_worker", "regret": "first_love", "returnEra": "high_school" },
  "currentEpisode": 4,
  "summary": "1화에서 ...를 선택했다.",
  "lastChoice": "앞자리의 박서연에게 말을 건다",
  "provider": "xai",
  "model": "grok-3"
}
```

- `provider` (선택): 사용할 제공자 id. 미지정 시 `DEFAULT_AI_PROVIDER`. 설정 안 된 제공자면 `400`.
- `model` (선택): 제공자 기본 모델 대신 쓸 모델명.

응답: `Episode` JSON — `{ episodeNumber, title, content, choices[3] }` (세 번째 선택지는 `isPremium: true`)

## 로드맵

- [x] pgvector RAG 검색 (`story_events` 임베딩 → 관련 사건 주입)
- [x] Claude Haiku 일관성 검증 패스 (모순 발견 시 피드백 재생성 1회)
- [ ] 중요 분기에서 GPT-4o로 승격
- [ ] 스트리밍 응답 (SSE)
