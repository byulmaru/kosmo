# 화면 묶음 i18n 이관 지시서

이 문서는 맥락 없이 일하는 실행 워커가 화면 묶음 하나를 기계적으로 옮기도록 쓴 지시서다. 작업을 맡기는 사람은 맨 아래
"작업 요청 칸"만 채워 이 문서와 함께 넘긴다. 규칙의 근거는 [conventions.md](./conventions.md), 구조는
[README.md](./README.md)에 있다. 판단이 필요한 상황은 "멈추고 보고할 때"에 모아 두었다. 그 외에는 이 문서대로만 한다.

## 목표와 완료 기준

- 대상 파일의 사용자 노출 한국어 문구를 `ko`, `en`, `ja` 번역 키로 옮긴다.
- `ko`의 화면 출력은 이관 전과 글자 하나까지 같아야 한다. 기존 한국어 단언 테스트는 수정 없이 통과한다.
- 완료 조건: 아래 "검증"의 명령이 모두 성공하고, 대상 파일에 사용자 노출 한국어 리터럴이 남지 않는다.

## 건드리지 않는 것

- 법적 문서(`app/privacy*`, `app/terms*`, `app/child-safety.tsx`, `app/account-deletion.tsx`)는 옮기지 않는다.
- 주석, `console` 로그, 개발자용 오류 메시지, 테스트 이름, 테스트 안의 한국어 단언과 fixture는 그대로 둔다.
- Storybook의 story 이름, `args` 기본값, `play` 단언의 한국어는 그대로 둔다(기본 locale이 ko라 통과한다).
- 서버가 내려준 문자열(GraphQL 오류 `message`, 사용자 이름, 게시글 본문)은 옮기지 않는다.
- 요청한 파일 밖의 파일, 스타일, 레이아웃, props, 로직은 바꾸지 않는다. 번역 때문에 필요한 최소한의 줄바꿈 정리만 한다.
- 다른 namespace의 JSON과 `resources.ts`의 기존 항목은 수정하지 않는다(새 namespace 추가만 한다).
- `package.json`, 락 파일, 생성 파일(`__generated__`)은 건드리지 않는다.
- 문구를 다듬거나 톤을 통일하지 않는다. ko는 현재 문구를 그대로 옮긴다.
- 날짜와 숫자 서식 helper의 동작은 바꾸지 않는다. 호출만 locale을 넘기도록 고친다(5단계).

## 절차

### 1. 대상과 namespace 확정

- 요청 칸의 대상 파일을 모두 읽는다. 한국어가 있는 곳을 찾는다: `rg '[가-힣]' <파일>`.
- namespace는 요청 칸에 적힌 이름을 쓴다. 이미 `apps/app/locales/ko/<namespace>.json`이 있으면 그 파일에 키를 추가한다.
  없으면 새로 만든다(3단계).

### 2. 문구 목록 만들기

대상에서 다음을 모두 문구로 센다.

- JSX 텍스트와 문자열 prop: `title`, `label`, `description`, `placeholder`, `children` 등
- `accessibilityLabel`, `accessibilityHint`, `aria-label`
- 토스트, `alert`, 오류 상태에 쓰이는 문자열
- 템플릿 리터럴과 문자열 연결로 만든 문구

각 문구마다 [conventions.md](./conventions.md)의 규칙으로 키를 정한다. 변수가 섞인 문장은 변수만 `{name}`으로 바꾼 한 메시지로
만든다. 문자열 연결은 한 메시지로 합친다. 복수형이나 조사가 보이면 conventions.md의 복수형, 조사 절을 따른다.

### 3. JSON 세 벌 작성

`apps/app/locales/ko/<ns>.json`, `en/<ns>.json`, `ja/<ns>.json`을 같은 키 구조로 만든다.

- ko는 코드에 있던 문구를 한 글자도 바꾸지 않고 넣는다. 변수 자리만 `{name}`으로 바꾼다.
- en과 ja는 번역한다. 키와 `{변수}`는 ko와 완전히 같아야 한다. 고유명사(KOSMO, Profile, Push, Byulmaru ID)는 conventions.md를
  따른다.
- 들여쓰기 2칸, 키 순서는 화면에 나타나는 순서를 따른다.
- 새 namespace면 `apps/app/src/i18n/resources.ts`에 import 세 줄과 `ko`, `en`, `ja` 객체 항목을 추가한다.

### 4. 코드 바꾸기

- `import { useTranslation } from '@/i18n';`를 추가한다(`react-i18next`에서 직접 가져오지 않는다).
- 컴포넌트 안에서 `const { t } = useTranslation('<ns>');`를 쓴다. 훅은 조건문과 early return 앞에 둔다.
- 컴포넌트가 아닌 곳(모듈 상수, 훅 밖 함수)의 문구는 `t`를 인자로 받는 함수로 바꾸거나 `import { i18n } from '@/i18n'`의
  `i18n.t('<ns>:키')`를 쓴다. 모듈 로드 시점에 번역을 평가하지 않는다(locale이 바뀌어도 갱신되지 않는다).
- 리터럴 문구를 `t('키')`로 바꾼다. 변수는 `t('키', { name })`으로 넘긴다.
- 키는 항상 문자열 리터럴로 쓴다(템플릿 리터럴, 변수 금지). 값에 따라 달라지면 리터럴 키를 담은 객체를 만든다.

  ```ts
  const label = { dark: t('x.dark'), light: t('x.light') }[mode];
  ```

### 5. 날짜와 숫자

대상에서 `@/lib/date`나 `@kosmo/core/datetime`의 함수를 호출하면 마지막 인자로 `i18n.language`를 넘긴다
(`const { t, i18n } = useTranslation('<ns>')`). 인자 순서는 함수 정의를 확인한다. `toLocaleString('ko-KR')` 같은 직접
호출을 발견하면 바꾸지 말고 보고한다.

### 6. 검증

저장소 루트가 아니라 `apps/app`에서 실행한다. 테스트는 CI에서 도므로 여기서는 아래 둘을 필수로, 세 번째는 가능하면 실행한다.

```sh
pnpm exec tsc --noEmit                 # 키 오타, 빠진 키, 등록 누락을 잡는다
pnpm exec prettier --write locales src/<대상 폴더>
pnpm exec eslint --max-warnings 0 src/<대상 폴더> src/i18n
node --experimental-test-module-mocks --import tsx --test src/i18n/*.test.ts 'src/<대상 폴더>/**/*.test.ts'
```

그 다음 대상에 한국어가 남았는지 확인한다.

```sh
rg '[가-힣]' <대상 파일>   # 주석, 테스트, 위에서 제외한 항목만 남아야 한다
```

## 전과 후 예시

전(`SettingsNavigationList.tsx` 일부):

```tsx
<View accessibilityLabel="설정 목록" role="navigation">
  <SettingsLinkRow accessibilityLabel="일반 설정 열기" label="일반" href="/settings/profile" />
</View>
```

후:

```tsx
import { useTranslation } from '@/i18n';

const { t } = useTranslation('settings');

<View accessibilityLabel={t('navigation.label')} role="navigation">
  <SettingsLinkRow
    accessibilityLabel={t('navigation.item.general.a11yLabel')}
    label={t('navigation.item.general.label')}
    href="/settings/profile"
  />
</View>;
```

`locales/ko/settings.json`:

```json
{
  "navigation": {
    "label": "설정 목록",
    "item": { "general": { "label": "일반", "a11yLabel": "일반 설정 열기" } }
  }
}
```

`locales/en/settings.json`:

```json
{
  "navigation": {
    "label": "Settings",
    "item": { "general": { "label": "General", "a11yLabel": "Open general settings" } }
  }
}
```

`locales/ja/settings.json`:

```json
{
  "navigation": {
    "label": "設定一覧",
    "item": { "general": { "label": "一般", "a11yLabel": "一般設定を開く" } }
  }
}
```

변수가 있는 문구. 전: `` `${name} 다른 Profile 선택` ``, 후: `t('navigation.profilePicker.switchFrom', { name })`와
ko `"{name} 다른 Profile 선택"`, en `"{name}, switch to another profile"`.

## 멈추고 보고할 때

다음 중 하나면 해당 문구는 옮기지 말고 한국어 그대로 두고, 작업 보고에 파일, 줄, 이유를 적는다. 나머지 작업은 계속한다.

- 조사가 변수에 붙어 있는데 문장을 바꾸지 않고는 해결되지 않는 경우
- 한 문장이 여러 JSX 조각이나 링크로 쪼개져 있어 한 메시지로 합치기 어려운 경우
- 문구가 서버 값이나 열거형 값에서 동적으로 만들어지는 경우
- 같은 한국어 문구인데 맥락이 달라 번역이 갈릴 수 있는 경우
- 대상 파일 밖의 컴포넌트가 문구를 props로 받아 오는 경우(그 컴포넌트의 문구는 이번 범위 밖이다)
- 위 "건드리지 않는 것"에 해당하는지 판단이 서지 않는 경우

## 작업 보고에 넣을 것

- 바꾼 파일 목록과 추가한 키 개수
- 옮기지 않은 문구와 이유
- 검증 명령과 결과(실행하지 못한 것은 이유)
- en, ja 번역 중 확신이 낮은 문구

## 작업 요청 칸 (요청자가 채운다)

- namespace:
- 대상 파일:
- 함께 확인할 테스트 폴더:
- 추가 참고:
