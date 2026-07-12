# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 프로젝트 개요

이미지를 업로드하면 Hugging Face의 이미지 분류 모델(`google/vit-base-patch16-224`)로 분석하고, 결과를 한국어로 번역해 보여주는 단일 페이지 웹 앱. 백엔드는 Node.js/Express 단일 파일(`server.js`), 프론트엔드는 빌드 과정 없는 단일 HTML 파일(`public/index.html`).

## 명령어

```
npm install       # 의존성 설치
npm start          # node server.js 실행 → http://localhost:3000
```

- 테스트 프레임워크, 린터 설정 없음 (test/lint 스크립트 없음).
- 실행 전 프로젝트 루트에 `.env` 파일 필요:
  - `HF_API_TOKEN` (필수) — Hugging Face API 토큰. 없으면 서버가 500 에러 반환.
  - `PORT` (선택, 기본 3000)
- `.env`는 `.gitignore`에 포함되어 있으므로 절대 커밋하지 말 것.

## 아키텍처

### 서버 (`server.js`)

- **DNS 우회 처리**: 시스템 DNS 대신 Google DNS(8.8.8.8/8.8.4.4)를 강제 사용. Node의 내장 `fetch`는 내부적으로 libuv를 사용하며 `dns.setServers()`를 따르지 않기 때문에, `dns.resolve4()`로 직접 IP를 조회한 뒤 `https.request()`로 해당 IP에 직접 연결하고 TLS SNI는 `servername` 옵션으로 처리한다. Hugging Face API 호출을 `fetch`/`axios` 등으로 단순화하면 이 DNS 우회가 깨질 수 있으므로 주의.
- **Hugging Face 엔드포인트**: `router.huggingface.co/hf-inference/models/google/vit-base-patch16-224` 사용. 구 도메인(`api-inference.huggingface.co`)은 2025년 폐기되어 더 이상 동작하지 않는다.
- **`POST /api/analyze`**: `multer`로 이미지를 메모리에 받아(10MB 제한, `image/*` mimetype만 허용) HF API에 전달, 상위 5개 분류 결과를 반환. 토큰과 환경변수는 응답/로그에 절대 노출하지 않는다.
- **한→영 번역 (`KOREAN_LABELS` / `translateLabel`)**: ImageNet 라벨 80여 개를 한국어로 매핑하는 사전. 매칭은 (1) 대소문자 무시 정확 일치 → (2) 단어 경계 기반 부분 매칭(사전 키를 길이순 정렬해 더 구체적인 키 우선) 순으로 시도하며, 매핑이 없으면 `null`을 반환해 프론트엔드가 영문 라벨을 그대로 표시하도록 한다. 단어 경계 매칭을 쓰는 이유는 `"oxcart"`가 `"car"`에 잘못 매칭되는 것과 같은 false positive를 막기 위함(주석 참고).
- **`POST /api/extract-text`**: `tesseract.js`(`createWorker`)로 업로드 이미지에서 텍스트를 추출(OCR)하는 엔드포인트. `kor+eng` 언어를 동시에 로드해 한국어/영어를 함께 인식한다. `/api/analyze`와 동일한 `upload`(multer) 인스턴스를 재사용하므로 업로드 크기 제한(10MB)·이미지 mimetype 검증·에러 핸들러가 동일하게 적용된다. 요청마다 워커를 새로 생성/종료(`worker.terminate()`)하며 재사용(pool)하지 않으므로, 매 요청마다 언어 데이터 로딩 오버헤드가 있다 — 트래픽이 늘면 워커 재사용을 고려할 것. 인식 결과는 `cleanExtractedText()`로 각 줄 trim + 빈 줄 제거를 거친 뒤 반환한다(줄바꿈 자체는 유지). 응답 형식은 `{ text, confidence }`이며 `confidence`는 Tesseract가 반환하는 페이지 단위 신뢰도(0~100).
- **업로드 파일은 디스크에 기록되지 않음**: `upload`가 `multer.memoryStorage()`를 사용하므로 `req.file.buffer`는 요청 처리 동안만 메모리에 존재하다 응답 후 GC 대상이 된다. 즉 "임시 파일 삭제" 로직 자체가 불필요 — 애초에 디스크에 쓰이지 않는다. (단, `tesseract.js`는 언어 모델 캐시로 `kor.traineddata` / `eng.traineddata` 파일을 프로젝트 루트에 자체 생성한다 — 이건 사용자 업로드 파일이 아니라 최초 OCR 요청 시 자동 다운로드되는 재사용 가능한 캐시이며, `.gitignore`에 등록되어 있어 커밋되지 않는다.)

### 프론트엔드 (`public/index.html`)

- 빌드 도구/프레임워크 없는 순수 HTML+CSS+바닐라 JS 단일 파일. Express의 `express.static`으로 서빙.
- 드래그앤드롭/파일선택 업로드, 클라이언트 측 5MB 크기 제한(서버 측 제한은 10MB로 서로 다름 — 프론트가 더 엄격하게 먼저 걸러낸다), 미리보기까지는 단순한 순차 흐름이며 결과 표시부터는 탭 구조를 사용한다.
- API 토큰은 오직 서버에서만 사용되며 클라이언트 코드에는 절대 포함되지 않는다.
- **`#btn-row`(분석 시작 / 텍스트 추출)**: 파일 선택 전까지 `display:none`으로 숨겨져 있다가 `handleFile()`에서 `flex`로 노출.
- **결과 탭 구조(`#result-tabs` + `#tab-panel-analyze` / `#tab-panel-ocr`)**: 이미지 분석 결과와 OCR 결과는 각각 독립된 탭 패널에 렌더링되며, `switchTab('analyze' | 'ocr')`으로 전환한다. 두 기능은 순서 상관없이 각각 실행할 수 있고 결과는 서로 덮어쓰지 않으므로(패널이 분리되어 있음) 동시에 사용해도 안전하다 — 어느 쪽이 먼저 끝나든 `showResultsArea(tab)`이 해당 탭을 활성화하고 자동 스크롤한다. 액션을 아직 실행하지 않은 패널은 안내 문구(`ANALYZE_PLACEHOLDER` / `OCR_PLACEHOLDER`)를 보여준다.
- **결과 초기화(`resetResultPanels`)**: 새 파일을 선택할 때마다(같은 파일 재선택 포함, `fileInput.value = ''`로 매번 `change` 이벤트가 다시 발생하도록 처리) `handleFile()`에서 호출되어 두 탭 패널을 플레이스홀더로 되돌리고 탭/구분선/`#btn-reset-all`을 숨긴다. `#btn-reset-all`("다시 시작")은 선택 파일·미리보기·버튼까지 포함한 전체 초기화를 수행한다.
- **처리 지연 안내(`#status-msg`)**: `/api/analyze`, `/api/extract-text` 요청이 `SLOW_NOTICE_MS`(5000ms)를 넘기면 "이미지 처리 중... 잠시만 기다려주세요"를 표시하고, 응답이 오면(`finally`) 숨긴다.
- **OCR 결과 렌더링(`renderOcrPanel`)**: `/api/extract-text`가 반환한 텍스트는 사용자가 업로드한 이미지에서 나온 임의 문자열이므로, `escapeHtml()`로 이스케이프한 뒤에만 `innerHTML`에 삽입한다(이미지 내 텍스트를 통한 self-XSS 방지). 복사 버튼은 이스케이프 이전의 원문 텍스트를 `navigator.clipboard.writeText()`로 복사하고 성공 시 "복사됨!"(실패 시 "복사 실패")을 1.5초간 표시한다. 텍스트가 비어 있으면(정리 후에도 내용 없음) 텍스트 박스 대신 "텍스트를 찾을 수 없어요. 더 선명한 이미지를 사용해보세요" 안내 박스를 보여준다.

### 기타

- `image/`: 수동 테스트용 샘플 이미지 (동물/음식 등). 코드에서 참조되지 않음, 수동 업로드 테스트용.
- `*.traineddata`(`kor.traineddata`, `eng.traineddata`)는 `tesseract.js`가 최초 OCR 요청 시 프로젝트 루트에 자동 생성하는 언어 모델 캐시 파일. `.gitignore`에 등록되어 있으며, 삭제해도 다음 OCR 요청 시 자동으로 다시 다운로드된다.

## 변경 이력 기록 지침

**이 프로젝트에서 코드 변경(기능 추가, 버그 수정, 리팩터링 등)이 발생할 때마다, 아래 "변경 이력" 섹션에 새 항목을 추가할 것.** 각 항목에는 날짜, 무엇을 왜 변경했는지, 영향받는 파일을 상세히 기록한다. 항목은 최신이 위로 오도록 추가한다.

### 변경 이력

- **2026-07-12**: 텍스트 추출 기능 완성도 개선 및 마무리 작업.
  - **`server.js`**: `cleanExtractedText()` 헬퍼 추가 — OCR 결과의 각 줄을 trim하고 빈 줄을 제거해(줄바꿈은 유지) `/api/extract-text` 응답에 반영. `upload`가 `memoryStorage()`를 쓰므로 임시 파일이 애초에 디스크에 생기지 않는다는 점, `tesseract.js` 언어 데이터 캐시(`kor.traineddata`/`eng.traineddata`)가 프로젝트 루트에 자동 생성된다는 점을 주석으로 명시.
  - **`.gitignore`**: `*.traineddata`, `*.traineddata.gz` 추가 — OCR 언어 모델 캐시(수십 MB 바이너리, 재다운로드 가능)가 실수로 커밋되지 않도록 함.
  - **`public/index.html`**: 결과 UI를 탭 구조로 전면 재구성. 기존의 분리된 `#result-wrap`/`#ocr-result-wrap`(각각 자체 "다시 분석하기" 버튼 보유)를 없애고, `#result-tabs`(이미지 분석/텍스트 추출 탭) + `#tab-panel-analyze`/`#tab-panel-ocr` + 단일 `#btn-reset-all`("다시 시작")로 통합. 결과가 없을 때 탭 패널에 안내 문구 표시. OCR 빈 결과 메시지를 "텍스트를 찾을 수 없어요. 더 선명한 이미지를 사용해보세요"로 지정하고 전용 `.ocr-empty-box` 스타일 추가. 복사 버튼 "복사됨!" 피드백은 유지하되 1.5초 후 자동 복귀하도록 정리. 5초 이상 걸리는 요청에 "이미지 처리 중... 잠시만 기다려주세요"를 보여주는 `#status-msg` + `SLOW_NOTICE_MS` 타이머 추가(analyze/extract 양쪽 모두 적용). 새 파일 선택 시(동일 파일 재선택 포함) `resetResultPanels()`가 항상 두 탭을 초기화하도록 정리.
  - **테스트**: 서버 재시작 후 Playwright로 실제 Chromium 구동, 아래 시나리오 모두 통과 확인 — (1) 한국어 전용 텍스트 이미지 인식(신뢰도 94%, 원문과 정확히 일치), (2) 영문 전용 텍스트 이미지 인식(신뢰도 96%, 정확히 일치), (3) 텍스트 없는 단색 이미지 → "텍스트를 찾을 수 없어요..." 안내 정상 표시, (4) 텍스트가 아닌 실제 사진(`image/2.jpg`)에서는 노이즈 섞인 텍스트가 나오되(신뢰도 35%) 에러 없이 처리, (5) 같은 이미지에서 이미지 분석 + 텍스트 추출을 모두 실행해도 두 탭 결과가 서로 덮어쓰지 않고 독립적으로 유지("동시 사용" 시나리오), (6) 새 이미지 업로드 시 이전 결과가 자동으로 초기화됨, (7) `/api/extract-text` 응답을 인위적으로 6.5초 지연시켜 "이미지 처리 중..." 안내가 나타났다가 응답 후 사라짐을 확인, (8) "다시 시작" 클릭 시 전체 초기 상태로 복귀, (9) 콘솔 에러 없음. 영향 파일: `server.js`, `public/index.html`, `.gitignore`.
- **2026-07-12**: `public/index.html`에 텍스트 추출(OCR) UI 추가. 기존 "분석 시작" 버튼 옆에 "텍스트 추출" 버튼을 나란히 배치(`#btn-row` 컨테이너, 공통 `.btn-action` 스타일 + 색상만 구분: 분석=초록/청록, 추출=보라). `/api/extract-text` 호출 후 결과를 `#ocr-result-wrap`에 별도 카드(📄 추출된 텍스트 / 텍스트 박스 / 신뢰도 %)로 렌더링하고, 클립보드 복사 버튼(`navigator.clipboard.writeText`) 추가. 추출 텍스트는 사용자 이미지에서 나온 임의 문자열이라 `escapeHtml()`로 이스케이프 후 삽입(self-XSS 방지). 파일 미선택 상태에서 "텍스트 추출" 클릭 시 경고 alert 표시, 5MB 초과 업로드 차단 로직은 기존 그대로 유지. 새 파일 선택 시 분석 결과와 OCR 결과를 모두 초기화(`clearOcrResult()` 추가). 기존 "분석 시작"(`/api/analyze`) 로직/마크업은 변경하지 않음. Playwright로 실제 Chromium 구동 후 검증: 텍스트 이미지("HELLO WORLD 123", "안녕하세요" 등) 업로드 → 추출 결과 신뢰도 95%로 원문과 거의 일치하게 인식, 복사 버튼 정상 동작(클립보드 권한 있을 때 실제 복사 확인, 없을 때도 에러 없이 "복사 실패" 표시), 기존 이미지 분석 플로우 회귀 없음 확인. 영향 파일: `public/index.html`.
- **2026-07-12**: `server.js`에 `POST /api/extract-text` 라우트 추가 (`tesseract.js` 기반 OCR, `kor+eng` 동시 인식). 기존 `/api/analyze`의 `upload`(multer) 설정을 재사용했고, 라우트 등록 시 콘솔에 "텍스트 추출 라우트 준비완료" 출력. DNS 우회 코드·dotenv 설정·기존 `/api/analyze` 로직은 변경하지 않음. 서버 재시작 후 `curl -F "image=@image/2.jpg" http://localhost:3000/api/extract-text`로 동작 확인(HTTP 200, `{text, confidence}` 정상 반환) 및 `/api/analyze` 회귀 테스트 통과 확인. 영향 파일: `server.js`.
- **2026-07-12**: `CLAUDE.md` 최초 작성. 기존 코드베이스(`server.js`, `public/index.html`) 분석 후 아키텍처/명령어 문서화 및 변경 이력 기록 규칙 추가.
