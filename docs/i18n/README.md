# 다국어(i18n)

`apps/app`의 화면 문구와 접근성 label을 ko, en, ja로 제공하는 규칙과, 화면 묶음 하나를 옮기는 실행 워커용 지시서다. 코드 구조는 `apps/app/src/i18n`을 읽는다. 이 문서는 코드에서 읽히지 않는 결정과 작업 절차만 적는다. 작업을 맡기는 사람은 맨 아래 "작업 요청 칸"만 채워 이 문서와 함께 넘긴다.

## 결정

- 범위는 `apps/app`의 화면 문구와 접근성 label이다. 서버 오류 `message`, 푸시 본문, 링크 미리보기, 운영자용 문구는 범위 밖이다.
- 법적 문서(개인정보 처리방침, 약관, 아동 안전 정책)는 첫 릴리스에서 한국어로만 제공하고 키로 옮기지 않는다.
- 게시글 본문, 프로필 이름 같은 사용자 콘텐츠는 번역하지 않는다. 글꼴은 바꾸지 않고, URL에 locale 접두사를 두지 않는다.
- `ko`가 원문이며 모든 키를 가진다. en과 ja는 LLM 초안을 JSON으로 커밋하고, 번역 서비스를 붙이기 전까지 repo의 JSON이 정본이다.
- 화면 문구 이관(phase 1)이 끝나기 전에는 dev 채널에서만 브라우저나 기기 언어를 따르고, prod에서는 앱 locale이 `ko`로 고정된다. 채널은 웹이 BFF `/channel.js`(Helm `env`로 정하는 `ENVIRONMENT`), 네이티브가 Expo Updates channel이나 개발 빌드로 정한다. 같은 규칙이 `src/i18n/LocaleProvider.tsx`의 `isLocaleSwitchingEnabled`와 `public/index.html`의 `locale-bootstrap`에 있고, 둘이 어긋나면 `locales.test.ts`가 실패한다. dev 웹에서는 `localStorage`의 `kosmo.locale`에 `ko`, `en`, `ja`를 넣고 새로고침해도 확인할 수 있다. 마지막 이관 PR에서 두 곳의 dev 조건을 함께 지운다.

## 파일과 namespace

- namespace 하나가 JSON 파일 하나다. 화면 묶음 단위로 나누고 이름은 소문자 한 단어다(`settings`, `onboarding`, `post`). 공용 문구는 `common`에 둔다. 키가 많아져도 쪼개지 않고 키의 첫 단계로 영역을 나눈다.
- 파일은 `apps/app/locales/{ko,en,ja}/<ns>.json` 세 벌을 함께 만든다. en, ja에 키가 빠지거나 남으면 `tsc`가 실패한다.
- 새 namespace는 `apps/app/src/i18n/resources.ts`에 import 세 줄과 `ko`, `en`, `ja` 객체 항목을 추가한다. 등록하지 않으면 `useTranslation('<ns>')`가 `tsc` 오류가 된다.

## 키 이름

키는 점으로 구분한 `lowerCamelCase` 경로이며 4단계를 넘기지 않는다. 형식은 `<영역>.<요소>[.<상태>].<종류>`이다. 영역은 화면이나 컴포넌트 이름, 요소는 사용자가 인식하는 대상이다.

| 용도                               | 마지막 단계          | 예                                  |
| ---------------------------------- | -------------------- | ----------------------------------- |
| 눈에 보이는 이름, 버튼 글자, 제목  | `label` 또는 `title` | `navigation.item.general.label`     |
| 보조 설명                          | `description`        | `notification.native.description`   |
| 입력 안내                          | `placeholder`        | `composer.body.placeholder`         |
| `accessibilityLabel`, `aria-label` | `a11yLabel`          | `navigation.item.general.a11yLabel` |
| 토스트, 오류, 상태 안내            | 사건 이름            | `notification.native.requestFailed` |
| 단독으로 쓰이는 짧은 문구          | 의미 이름            | `navigation.profilePicker.select`   |

- 같은 요소가 보이는 문구와 접근성 label을 함께 가지면 같은 요소 아래에 `label`과 `a11yLabel`을 나란히 둔다.
- 키는 한국어 문구가 아니라 의미를 따른다. 같은 문구라도 맥락이 다르면 키를 나누고, 정말 같은 뜻이면 한 키를 재사용한다.
- 키는 항상 문자열 리터럴이다. ``t(`theme.${mode}`)``처럼 조립하지 않는다. 템플릿 리터럴 키는 추출 도구와 grep이 찾지 못하고, 키가 넓은 string이면 tsc도 잡지 못한다. 값에 따라 달라지면 리터럴 키를 담은 객체나 `switch`를 쓴다.
- 코드에 한국어 문구를 새로 늘리지 않는다. 새 문구는 처음부터 키로 만든다.

## 메시지 형식

메시지는 ICU MessageFormat이고 변수는 `{name}`이다.

- 변수 이름은 `lowerCamelCase` 의미 이름이며 ko, en, ja가 같은 변수 집합을 쓴다(`i18n.test.ts`가 검사한다). 어떤 언어에서 변수가 정말 필요 없으면 문구를 임의로 바꾸지 말고 작업 보고에 적는다.
- 문장 전체를 한 메시지로 두고 변수만 넘긴다. `t('a') + name + t('b')`처럼 조립하지 않는다. 어순이 달라 번역가가 변수 위치를 옮길 수 있어야 한다.
- `{`, `}`를 그대로 쓰려면 `'{'`처럼 작은따옴표로 묶는다. `don't` 같은 아포스트로피는 그대로 쓴다.
- 복수형은 ko와 ja가 `other`만, en이 `one`과 `other`를 쓴다. `#`이 숫자 자리이고 `count`는 숫자로 넘긴다.
  - en: `"{count, plural, one {# unread notification} other {# unread notifications}}"`
  - ko: `"{count, plural, other {읽지 않은 알림 #개}}"`
- 한국어 조사(은/는, 이/가, 을/를)는 ICU가 받침을 계산하지 못한다. 조사가 변수 뒤에 오지 않게 문장을 바꾼다(`"{name} 님을 팔로우했어요"`, `"계정: {name}"`). 바꿀 수 없으면 옮기지 말고 보고한다.

### 문구 톤

- ko: 기존 문구를 그대로 옮긴다. 해요체와 합쇼체가 섞여 있어도 이관 중에는 고치지 않는다.
- en: 짧고 직접적인 문장. 버튼과 menu는 명령형(`Open general settings`)이고, label은 마침표를 쓰지 않는다.
- ja: です、ます調. KOSMO, Byulmaru ID 같은 고유명사는 그대로 둔다.
- 새 문구에 중간점 문자를 쓰지 않는다. `Profile`, `Push` 같은 제품 용어는 그대로 둔다.
- 영어와 일본어는 한국어보다 길 수 있다. 고정 폭 UI는 Storybook에서 `en`으로 확인한다.

## 화면 묶음 이관 지시서

실행 워커는 이 절을 그대로 따른다. 판단이 필요한 상황은 "멈추고 보고할 때"에 모아 두었다.

### 목표와 완료 기준

- 대상 파일의 사용자 노출 한국어 문구를 `ko`, `en`, `ja` 번역 키로 옮긴다.
- `ko`의 화면 출력은 이관 전과 글자 하나까지 같아야 한다. 기존 한국어 단언 테스트는 수정 없이 통과한다.
- 완료 조건: 아래 "검증"의 명령이 성공하고 대상 파일에 사용자 노출 한국어 리터럴이 남지 않는다.

### 건드리지 않는 것

- 법적 문서(`src/app/privacy*`, `src/app/terms*`, `src/app/child-safety.tsx`, `src/app/account-deletion.tsx`).
- 주석, `console` 로그, 개발자용 오류 메시지, 테스트 이름, 테스트 안의 한국어 단언과 fixture.
- Storybook의 story 이름, `args` 기본값, `play` 단언의 한국어(기본 locale이 ko라 통과한다).
- 서버가 내려준 문자열(GraphQL 오류 `message`, 사용자 이름, 게시글 본문).
- 요청한 파일 밖의 파일, 스타일, 레이아웃, props, 로직. 번역 때문에 필요한 최소한의 줄바꿈 정리만 한다.
- 다른 namespace의 JSON과 `resources.ts`의 기존 항목(새 namespace 추가만 한다), `package.json`, 락 파일, `__generated__`.
- 문구를 다듬거나 톤을 통일하는 일. 날짜와 숫자 서식 helper의 동작도 바꾸지 않고 호출만 locale을 넘기도록 고친다.

### 절차

1. 대상 확정. 요청 칸의 대상 파일을 모두 읽고 `rg '[가-힣]' <파일>`로 한국어가 있는 곳을 찾는다. namespace는 요청 칸의 이름을 쓰고, `apps/app/locales/ko/<namespace>.json`이 이미 있으면 키를 추가한다.
2. 문구 목록. JSX 텍스트, 문자열 prop(`title`, `label`, `description`, `placeholder`), `accessibilityLabel`, `accessibilityHint`, `aria-label`, 토스트와 `alert`와 오류 상태의 문자열, 템플릿 리터럴과 문자열 연결로 만든 문구를 모두 센다. 변수가 섞인 문장은 변수만 `{name}`으로 바꾼 한 메시지로 만들고, 위 규칙으로 키를 정한다.
3. JSON 세 벌. 같은 키 구조로 만들고 들여쓰기는 2칸, 키 순서는 화면에 나타나는 순서를 따른다. ko는 코드의 문구를 한 글자도 바꾸지 않고 넣는다. en, ja는 번역하되 키와 `{변수}`는 ko와 같아야 한다. 새 namespace면 `resources.ts`에 등록한다.
4. 코드. `import { useTranslation } from '@/i18n';`을 쓰고(`react-i18next`에서 직접 가져오지 않는다) 컴포넌트 안에서 `const { t } = useTranslation('<ns>');`를 쓴다. 훅은 조건문과 early return 앞에 둔다. 컴포넌트 밖의 문구는 `t`를 인자로 받는 함수로 바꾸거나 `i18n.t('<ns>:키')`를 쓰고, 모듈 로드 시점에 번역을 평가하지 않는다. 변수는 `t('키', { name })`으로 넘긴다.
5. 날짜와 숫자. `@/lib/date`나 `@kosmo/core/datetime`의 함수를 부르면 마지막 인자로 `i18n.language`를 넘긴다(`const { t, i18n } = useTranslation('<ns>')`). 인자 순서는 함수 정의를 확인한다. 생략하면 `ko`다. `toLocaleString('ko-KR')` 같은 직접 호출은 바꾸지 말고 보고한다.
6. 검증. 새 worktree에는 Relay 생성 파일이 없으니 먼저 생성한다. 테스트는 CI에서 돈다. 아래 명령을 모두 실행한다. `pnpm --filter app relay`와 `prettier --check` 줄은 저장소 루트에서, 나머지는 `apps/app`에서 실행한다.

   ```sh
   pnpm --filter app relay                                                    # 저장소 루트
   pnpm exec prettier --check apps/app/locales apps/app/src/components/settings   # 저장소 루트
   cd apps/app
   pnpm exec tsc --noEmit                 # 키 오타, 빠진 키, 등록 누락
   pnpm exec eslint --max-warnings 0 src/<대상 폴더> src/i18n
   rg '[가-힣]' <대상 파일>               # 주석, 테스트, 위에서 제외한 항목만 남아야 한다
   ```

   다른 locale을 확인하는 테스트는 `await i18n.changeLanguage('en')`을 쓰고 `finally`에서 `'ko'`로 되돌린다.

### 전과 후

```tsx
// 전
<SettingsLinkRow accessibilityLabel="일반 설정 열기" label="일반" href="/settings/profile" />;

// 후
const { t } = useTranslation('settings');
<SettingsLinkRow
  accessibilityLabel={t('navigation.item.general.a11yLabel')}
  label={t('navigation.item.general.label')}
  href="/settings/profile"
/>;
```

| 키                                    | ko                       | en                                | ja                             |
| ------------------------------------- | ------------------------ | --------------------------------- | ------------------------------ |
| `navigation.label`                    | 설정 목록                | Settings                          | 設定一覧                       |
| `navigation.item.general.label`       | 일반                     | General                           | 一般                           |
| `navigation.item.general.a11yLabel`   | 일반 설정 열기           | Open general settings             | 一般設定を開く                 |
| `navigation.profilePicker.switchFrom` | {name} 다른 Profile 선택 | {name}, switch to another profile | {name}、別のプロフィールを選択 |

### 멈추고 보고할 때

다음이면 해당 문구는 옮기지 말고 한국어 그대로 두고, 작업 보고에 파일, 줄, 이유를 적는다. 나머지 작업은 계속한다.

- 조사가 변수에 붙어 있어 문장을 바꾸지 않고는 해결되지 않는 경우
- 한 문장이 여러 JSX 조각이나 링크로 쪼개져 있어 한 메시지로 합치기 어려운 경우
- 문구가 서버 값이나 열거형 값에서 동적으로 만들어지는 경우
- 같은 한국어 문구인데 맥락이 달라 번역이 갈릴 수 있는 경우
- 대상 파일 밖의 컴포넌트가 문구를 props로 받아 오는 경우(그 컴포넌트는 이번 범위 밖이다)
- "건드리지 않는 것"에 해당하는지 판단이 서지 않는 경우

### 작업 보고에 넣을 것

바꾼 파일과 추가한 키 개수, 옮기지 않은 문구와 이유, 검증 명령과 결과(실행하지 못한 것은 이유), en, ja 번역 중 확신이 낮은 문구.

### 작업 요청 칸 (요청자가 채운다)

- namespace:
- 대상 파일:
- 함께 확인할 테스트 폴더:
- 추가 참고:
