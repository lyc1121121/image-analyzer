// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// DNS 설정: 시스템 DNS 우회, Google DNS(8.8.8.8) 강제 사용
// Node fetch 내부의 libuv는 dns.setServers()를 따르지 않으므로
// dns.resolve4() → https.request() 조합으로 직접 연결
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');
dns.setServers(['8.8.8.8', '8.8.4.4']);

require('dotenv').config();

const express = require('express');
const multer  = require('multer');
const https   = require('https');
const path    = require('path');
const { createWorker } = require('tesseract.js');

const app  = express();
const PORT = process.env.PORT || 3000;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Hugging Face 엔드포인트
// 구 도메인 api-inference.huggingface.co 는 2025년 폐기됨
// 신 도메인 router.huggingface.co 사용
// 모델: google/vit-base-patch16-224 (ImageNet 1000종 분류, 무료)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const HF_HOSTNAME = 'router.huggingface.co';
const HF_PATH     = '/hf-inference/models/google/vit-base-patch16-224';

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 영→한 번역 사전 (ImageNet 주요 레이블 80개+)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const KOREAN_LABELS = {
  // 개 품종
  'Labrador retriever':       '래브라도 리트리버',
  'Irish setter':             '아이리시 세터',
  'golden retriever':         '골든 리트리버',
  'German shepherd':          '저먼 셰퍼드',
  'bulldog':                  '불독',
  'poodle':                   '푸들',
  'beagle':                   '비글',
  'Chihuahua':                '치와와',
  'Siberian husky':           '시베리안 허스키',
  'Dalmatian':                '달마시안',
  'kelpie':                   '켈피',
  'flat-coated retriever':    '플랫코티드 리트리버',
  'curly-coated retriever':   '컬리코티드 리트리버',
  'groenendael':              '그로넨달',
  'malinois':                 '말리노이즈',
  'retriever':                '리트리버',
  'boxer':                    '복서',
  'dachshund':                '닥스훈트',
  'shih-tzu':                 '시추',
  'Pomeranian':               '포메라니안',
  // 고양이
  'tabby cat':                '줄무늬 고양이',
  'tabby':                    '줄무늬 고양이',
  'Persian cat':              '페르시안 고양이',
  'Siamese cat':              '샴 고양이',
  'tiger cat':                '호랑이 무늬 고양이',
  'Egyptian cat':             '이집트 고양이',
  // 기타 동물
  'ox':                       '황소',
  'water buffalo':            '물소',
  'water ox':                 '물소',
  'bison':                    '들소',
  'oxcart':                   '달구지',
  'cougar':                   '쿠거',
  'puma':                     '퓨마',
  'panther':                  '흑표범',
  'mountain lion':            '퓨마',
  'cat':                      '고양이',
  'dog':                      '강아지',
  'horse':                    '말',
  'elephant':                 '코끼리',
  'lion':                     '사자',
  'tiger':                    '호랑이',
  'bear':                     '곰',
  'polar bear':               '북극곰',
  'cow':                      '소',
  'sheep':                    '양',
  'pig':                      '돼지',
  'rabbit':                   '토끼',
  'fox':                      '여우',
  'deer':                     '사슴',
  'monkey':                   '원숭이',
  'giraffe':                  '기린',
  'zebra':                    '얼룩말',
  'wolf':                     '늑대',
  'leopard':                  '표범',
  'cheetah':                  '치타',
  'jaguar':                   '재규어',
  'crocodile':                '악어',
  'snake':                    '뱀',
  // 새
  'penguin':                  '펭귄',
  'flamingo':                 '홍학',
  'peacock':                  '공작새',
  'eagle':                    '독수리',
  'parrot':                   '앵무새',
  'owl':                      '올빼미',
  'robin':                    '울새',
  'ostrich':                  '타조',
  // 차량·교통
  'car':                      '자동차',
  'sports car':               '스포츠카',
  'convertible':              '컨버터블',
  'pickup':                   '픽업트럭',
  'ambulance':                '구급차',
  'bus':                      '버스',
  'bicycle':                  '자전거',
  'motorcycle':               '오토바이',
  'train':                    '기차',
  'airplane':                 '비행기',
  'boat':                     '보트',
  'truck':                    '트럭',
  'jeep':                     '지프',
  // 음식
  'pizza':                    '피자',
  'hamburger':                '햄버거',
  'hot dog':                  '핫도그',
  'sushi':                    '초밥',
  'ice cream':                '아이스크림',
  'bread':                    '빵',
  'apple':                    '사과',
  'banana':                   '바나나',
  'coffee mug':               '커피잔',
  'coffee':                   '커피',
  'cake':                     '케이크',
  'waffle':                   '와플',
  // 자연
  'tree':                     '나무',
  'flower':                   '꽃',
  'mountain':                 '산',
  'ocean':                    '바다',
  'beach':                    '해변',
  'forest':                   '숲',
  'sky':                      '하늘',
  'water':                    '물',
  'river':                    '강',
  'lake':                     '호수',
  // 사람
  'person':                   '사람',
  'man':                      '남자',
  'woman':                    '여자',
  'child':                    '어린이',
  'baby':                     '아기',
  // 건물·장소
  'building':                 '건물',
  'house':                    '집',
  'castle':                   '성',
  'church':                   '교회',
  'bridge':                   '다리',
  'road':                     '도로',
  // 사물
  'chair':                    '의자',
  'table':                    '테이블',
  'book':                     '책',
  'laptop':                   '노트북',
  'telephone':                '전화기',
  'camera':                   '카메라',
  'umbrella':                 '우산',
  'clock':                    '시계',
  'sunglasses':               '선글라스',
  'ball':                     '공',
  'guitar':                   '기타',
  'violin':                   '바이올린',
};

// 레이블 번역: 정확한 일치 → 단어 단위 매핑(긴 키 우선) → null
// ※ 단어 경계 기반 매칭으로 false positive 방지
//   (예: "oxcart"가 "car"에 매칭되지 않도록)
function translateLabel(label) {
  const lower = label.toLowerCase();

  // 레이블을 공백·쉼표·하이픈 기준으로 단어 배열로 분리
  const labelWords = lower.split(/[\s,\-]+/).filter(Boolean);

  // 1) 대소문자 무시 정확 매핑
  for (const [eng, kor] of Object.entries(KOREAN_LABELS)) {
    if (lower === eng.toLowerCase()) return kor;
  }

  // 2) 단어 단위 부분 매핑 (긴 키 우선 → 더 구체적인 번역 선택)
  //    사전 키의 모든 단어가 레이블 단어 배열에 포함될 때만 매핑
  const sorted = Object.entries(KOREAN_LABELS)
    .sort((a, b) => b[0].length - a[0].length);
  for (const [eng, kor] of sorted) {
    const keyWords = eng.toLowerCase().split(/[\s,\-]+/).filter(Boolean);
    if (keyWords.every((w) => labelWords.includes(w))) return kor;
  }

  return null; // 번역 없음: 영문 그대로 표시
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// DNS 수동 조회 (dns.resolve4는 setServers() 적용됨)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function resolveHost(hostname) {
  return new Promise((resolve, reject) => {
    dns.resolve4(hostname, (err, addrs) => {
      if (!err) return resolve({ ip: addrs[0], family: 4 });
      dns.resolve6(hostname, (err2, addrs6) => {
        if (!err2) return resolve({ ip: addrs6[0], family: 6 });
        reject(new Error(`DNS 조회 실패: ${hostname}`));
      });
    });
  });
}

// HTTPS POST (TLS SNI는 servername으로 처리)
function httpsPost(ip, family, buffer, mimetype, token) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: ip,
        family,
        path: HF_PATH,
        method: 'POST',
        servername: HF_HOSTNAME,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': mimetype,
          Host: HF_HOSTNAME,
          'Content-Length': buffer.length,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString();
          // 민감 정보(토큰)는 절대 로그에 출력하지 않음
          console.log(`[HF API HTTP ${res.statusCode}] ${raw.slice(0, 300)}`);
          try {
            resolve({ status: res.statusCode, data: JSON.parse(raw) });
          } catch {
            reject(new Error(`응답 파싱 오류: ${raw.slice(0, 100)}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.write(buffer);
    req.end();
  });
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Express 설정
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
app.use(express.static(path.join(__dirname, 'public')));

// multer: 메모리 저장, 10MB 제한, 이미지만 허용
// ※ memoryStorage()이므로 업로드 파일이 디스크에 전혀 기록되지 않는다.
//   req.file.buffer는 요청 처리 중에만 메모리에 존재하다가
//   응답 후 가비지 컬렉션 대상이 되므로, 별도의 임시 파일 삭제 로직이 필요 없다.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('이미지 파일만 업로드 가능합니다.'));
  },
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// POST /api/analyze — 이미지 분석 엔드포인트
// 클라이언트에는 분석 결과만 반환 (토큰/환경변수 절대 미포함)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
app.post('/api/analyze', upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: '이미지 파일이 필요합니다.' });
  }

  const token = process.env.HF_API_TOKEN;
  if (!token) {
    return res.status(500).json({ error: 'HF_API_TOKEN 환경변수가 설정되지 않았습니다.' });
  }

  console.log(`\n[분석 요청] ${req.file.originalname} | ${(req.file.size / 1024).toFixed(1)} KB | ${req.file.mimetype}`);

  try {
    const { ip, family } = await resolveHost(HF_HOSTNAME);
    console.log(`[DNS] ${HF_HOSTNAME} → ${ip} (IPv${family})`);

    const { status, data } = await httpsPost(
      ip, family, req.file.buffer, req.file.mimetype, token
    );

    if (status !== 200) {
      return res.status(status).json({ error: data.error || `HF API 오류 (HTTP ${status})` });
    }
    if (!Array.isArray(data)) {
      return res.status(500).json({ error: '예상치 못한 API 응답 형식입니다.' });
    }

    // 상위 5개 결과에 한국어 번역 추가
    const results = data.slice(0, 5).map((item) => ({
      label:    item.label,
      korLabel: translateLabel(item.label), // null이면 영문 사용
      score:    Math.round(item.score * 1000) / 10,
    }));

    console.log('[분석 완료]', results.map(r => `${r.korLabel || r.label}(${r.score}%)`).join(', '));
    res.json({ results });

  } catch (err) {
    console.error('[오류]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// 추출된 텍스트 정리: 각 줄 앞뒤 공백 제거 + 빈 줄 제거
// (줄바꿈 자체는 유지 — 실제 텍스트가 있는 줄 사이의 구분은 남긴다)
function cleanExtractedText(raw) {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// POST /api/extract-text — 이미지 텍스트 추출(OCR) 엔드포인트
// Tesseract.js로 한국어+영어 동시 인식
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
app.post('/api/extract-text', upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: '이미지 파일이 필요합니다.' });
  }

  console.log(`\n[텍스트 추출 요청] ${req.file.originalname} | ${(req.file.size / 1024).toFixed(1)} KB | ${req.file.mimetype}`);

  let worker;
  try {
    // langPath/cachePath 미지정 시 언어 데이터(kor/eng.traineddata)는
    // 프로젝트 루트에 캐시되어 재요청 시 재다운로드 없이 재사용된다.
    worker = await createWorker('kor+eng', 1, {
      logger: (m) => console.log(`[OCR] ${m.status} ${Math.round(m.progress * 100)}%`),
    });

    const { data } = await worker.recognize(req.file.buffer);
    const cleanedText = cleanExtractedText(data.text || '');

    console.log(`[텍스트 추출 완료] 신뢰도 ${data.confidence}% | 정리 후 길이 ${cleanedText.length}자`);
    res.json({ text: cleanedText, confidence: data.confidence });

  } catch (err) {
    console.error('[텍스트 추출 오류]', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    // req.file.buffer는 메모리 버퍼일 뿐 디스크 임시 파일이 아니므로
    // 별도 삭제가 필요 없다 (요청 종료 후 GC 대상)
    if (worker) await worker.terminate();
  }
});
console.log('텍스트 추출 라우트 준비완료');

// multer 에러 핸들러
app.use((err, req, res, next) => {
  res.status(400).json({ error: err.message });
});

app.listen(PORT, () => {
  console.log(`\n서버 실행 중 → http://localhost:${PORT}`);
  console.log(`모델 → https://${HF_HOSTNAME}${HF_PATH}\n`);
});
