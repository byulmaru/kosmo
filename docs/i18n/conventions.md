# i18n 키와 메시지 규칙

## 파일과 namespace

- namespace 하나가 JSON 파일 하나다. 화면 묶음 단위로 나눈다: `settings`, `onboarding`, `post`, `profile`처럼
  소문자 한 단어(필요하면 `lowerCamelCase`). 공용 문구는 `common`에 둔다.
- 파일은 `apps/app/locales/ko/<ns>.json`, `en/<ns>.json`, `ja/<ns>.json` 세 벌을 함께 만든다.
- 새 namespace는 `apps/app/src/i18n/resources.ts`에 import와 세 곳(`ko`, `en`, `ja` 객체) 등록을 추가한다.
  등록하지 않으면 `useTranslation('<ns>')`가 `tsc` 오류가 된다.
- 한 namespace에 키가 많아져도 쪼개지 않고, 키의 첫 단계로 화면 영역을 나눈다.

## 키 이름

키는 점으로 구분한 `lowerCamelCase` 경로다. 최대 4단계를 넘기지 않는다.

```
<영역>.<요소>[.<상태>].<종류>
```

- 영역: 화면 또는 컴포넌트 이름(`navigation`, `notification`, `composer`).
- 요소: 사용자가 인식하는 대상(`item.general`, `profilePicker`, `native`).
- 종류: 마지막 단계가 문구의 용도를 말한다.

| 용도                               | 마지막 단계          | 예                                  |
| ---------------------------------- | -------------------- | ----------------------------------- |
| 눈에 보이는 이름, 버튼 글자, 제목  | `label` 또는 `title` | `navigation.item.general.label`     |
| 보조 설명                          | `description`        | `notification.native.description`   |
| 입력 안내                          | `placeholder`        | `composer.body.placeholder`         |
| `accessibilityLabel`, `aria-label` | `a11yLabel`          | `navigation.item.general.a11yLabel` |
| 토스트, 오류, 상태 안내            | 사건 이름            | `notification.native.requestFailed` |
| 단독으로 쓰이는 짧은 문구          | 의미 이름            | `navigation.profilePicker.select`   |

- 요소가 눈에 보이는 문구와 접근성 label을 함께 가지면 같은 요소 아래에 `label`과 `a11yLabel`을 나란히 둔다.
- 키는 한국어 문구가 아니라 의미를 따른다. 문구를 고쳐도 키는 바뀌지 않는다.
- 같은 문구라도 맥락이 다르면 키를 나눈다. 번역이 달라질 수 있기 때문이다. 정말 같은 뜻이면 한 키를 재사용한다.
- 키를 문자열 조립으로 만들지 않는다(``t(`theme.${mode}`)`` 금지). 정적 분석과 `tsc`가 못 잡는다. 값에 따라 달라지면
  리터럴 키를 담은 객체나 `switch`를 쓴다.
- 코드의 한국어 문구를 새로 늘리지 않는다. 새 문구는 처음부터 키로 만든다.

## 메시지 형식(ICU)

메시지는 ICU MessageFormat이다. 변수는 `{name}`이다.

```json
{ "greeting": "{name} 님, 안녕하세요" }
```

- 변수 이름은 `lowerCamelCase` 의미 이름이다(`name`, `count`, `current`). ko, en, ja가 같은 변수 집합을 써야 하며
  `i18n.test.ts`가 검사한다. 어떤 언어에서 변수가 정말 필요 없다면 그 문구를 임의로 바꾸지 말고 작업 보고에 적는다.
- 값은 코드에서 만들어 넘긴다. 문장을 코드에서 이어 붙이지 않는다. 문장 전체를 한 메시지로 두고 변수만 넘긴다.
- 어순이 다르므로 번역가가 문장 안에서 변수 위치를 옮길 수 있어야 한다. `t('a') + name + t('b')` 같은 조립은 금지다.
- 값은 이스케이프하지 않는다(`escapeValue: false`). React가 문자열로 그린다.
- 작은따옴표는 `{`, `}` 앞에서만 인용으로 취급된다. 문구에 `{`나 `}`를 그대로 쓰려면 `'{'`처럼 작은따옴표로 묶는다.
  `don't` 같은 일반 아포스트로피는 그대로 쓴다.

### 복수형

```json
"unreadCount": "{count, plural, one {# unread notification} other {# unread notifications}}"
```

- `#`은 숫자 자리다. `count`는 숫자로 넘긴다.
- ko와 ja는 복수형이 없으므로 `other`만 쓴다: `"{count, plural, other {읽지 않은 알림 #개}}"`.
- en은 `one`과 `other`를 쓴다. `=0 {…}`처럼 정확한 값으로 문구를 따로 줄 수 있다.
- 단위가 붙은 한국어 수 표기(`3번째`)는 변수 뒤에 붙여 쓰면 된다: `"{count}번째"`.

### 조사

한국어 조사(은/는, 이/가, 을/를)는 앞말의 받침에 따라 달라지고 ICU는 이를 계산하지 못한다. 우선순위는 다음과 같다.

1. 조사가 변수 뒤에 붙지 않도록 문장을 바꾼다. `"{name} 님을 팔로우했어요"`, `"계정: {name}"`처럼 `님`, `:` 등이
   변수를 받치게 한다. 가장 단순하고 번역가도 이해하기 쉽다.
2. 불가능하면 코드에서 받침 여부를 계산해 `select`로 넘긴다.

   ```json
   "followed": "{hasFinalConsonant, select, true {{name}이} other {{name}가}} 팔로우했어요"
   ```

   `hasFinalConsonant`는 `'true'` 또는 `'false'` 문자열이다. 받침 계산 helper는 첫 사용처가 생길 때 `src/i18n`에
   함께 추가한다. 변수가 사용자 이름처럼 한글이 아닐 수 있으면 1번을 택한다.

en과 ja는 이 문제가 없다. 번역가가 각 언어에서 자연스러운 어순으로 쓴다.

### 문구 톤

- ko: 기존 문구를 그대로 옮긴다. 해요체와 합쇼체가 섞여 있지만 이관 중에는 고치지 않는다.
- en: 짧고 직접적인 문장. 버튼과 menu는 동사로 시작하는 명령형(`Open general settings`)이다. 문장형 안내는 마침표로
  끝내고, label은 마침표를 쓰지 않는다. ko 문구의 끝 마침표 유무는 따르지 않아도 된다.
- ja: です、ます調. 외래어와 고유명사(KOSMO, Byulmaru ID)는 그대로 둔다.
- 영어와 일본어는 한국어보다 길 수 있다. 고정 폭 UI는 Storybook에서 `en`으로 확인한다.
- 새 문구에 `·`(중간점)을 쓰지 않는다.
- ko 문구에서 고유명사와 제품 용어(`Profile`, `Push`)는 이관할 때 그대로 둔다.
