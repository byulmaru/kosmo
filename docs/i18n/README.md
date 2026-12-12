# 다국어(i18n)

KOSMO 앱(`apps/app`)의 화면 문구를 ko, en, ja로 제공하는 방식을 정한다. 이 문서는 기반 구조와 locale 결정 규칙을
설명한다. 키 이름과 ICU 작성법은 [conventions.md](./conventions.md), 화면 하나를 옮기는 절차는
[migration-template.md](./migration-template.md)에 있다.

## 범위

- 대상은 `apps/app`의 화면 문구와 접근성 label이다. 서버 오류 `message`, 푸시 본문, 링크 미리보기, 운영자용 문구는 이
  단계의 범위가 아니다. 서버 오류는 이후 코드 기반으로 바꾸고 클라이언트가 번역한다.
- 법적 문서(개인정보 처리방침, 약관, 아동 안전 정책)는 첫 릴리스에서 한국어로만 제공한다. 번역 키로 옮기지 않는다.
- 사용자가 만든 콘텐츠(게시글 본문, 프로필 이름)는 번역하지 않는다.
- 글꼴은 바꾸지 않는다.
- URL에 locale 접두사를 두지 않는다. canonical URL과 ActivityPub URI는 하나다.

## 구성

| 항목       | 내용                                                                                                       |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| 라이브러리 | `i18next`, `react-i18next`, `i18next-icu`(ICU 메시지), 날짜와 숫자는 `Intl`                                |
| locale     | `ko`(원문), `en`, `ja`. 목록과 규칙의 출처는 `apps/app/src/i18n/locales.ts`                                |
| 번역 파일  | `apps/app/locales/<locale>/<namespace>.json`. i18next JSON v4 형식이며 Crowdin이나 Weblate가 그대로 읽는다 |
| 키 타입    | `ko` 리소스가 기준 타입이다. 없는 키는 `tsc`가 오류로 알려 준다                                            |
| 전역 상태  | `src/i18n/index.ts`의 `i18n` instance와 `LocaleProvider`(`AppProviders` 맨 바깥)                           |

en과 ja는 LLM이 만든 초안을 파일로 커밋한다. 번역 서비스를 붙이기 전까지 repo의 JSON이 정본이다.

## locale 결정

1. 계정 설정. 서버 단계에서 `Accounts.locale`이 생기면 로그인 뒤 `useLocale().setLocale()`로 적용하고
   `kosmo.locale` 저장소에도 남긴다. 지금은 저장된 값이 있을 때만 이 단계가 동작한다.
2. 기기 또는 브라우저의 선호 언어 목록. 웹은 `navigator.languages`, 네이티브는 `expo-localization`의
   `getLocales()`다. 목록 순서대로 보며 지원하는 첫 항목을 고른다. 지역과 문자 체계는 구분하지 않는다
   (`ko-KR`, `en-GB`, `ja-JP`는 각각 `ko`, `en`, `ja`).
3. 맞는 항목이 없으면 `en`.

번역이 없는 키는 요청 locale, `en`, `ko` 순으로 찾는다. `ko`는 모든 키를 가져야 한다.

웹은 번들이 뜨기 전에 `public/index.html`의 `locale-bootstrap`이 같은 규칙으로 `<html lang>`을 정한다. 그 뒤에는
`LocaleProvider`가 `document.documentElement.lang`을 갱신한다. 규칙을 바꾸면 `locales.ts`와 이 스크립트를 함께
고친다. 네이티브는 locale에 맞는 `Intl` polyfill 데이터를 `LocaleProvider`가 불러온다(`apps/app/intl.ts`의
`loadIntlLocale`).

**전환 게이트.** 화면 문구 이관(phase 1)이 끝나기 전에는 `apps/app/src/i18n/locales.ts`의 `LOCALE_SWITCHING_ENABLED`가
`false`이고, 저장값과 기기 설정을 무시하고 항상 `ko`다(`<html lang>`도 `ko`). 일부 화면만 번역된 채 en, ja로 바꾸면
한국어 화면의 `lang`이 어긋나기 때문이다. 이관이 끝나는 PR에서 이 값을 `true`로 바꾸고 `public/index.html`의
`locale-bootstrap`의 `enabled`도 같은 값으로 맞춘다(`locales.test.ts`가 둘이 같은지 검사한다). 게이트가 꺼진 동안
번역은 Storybook(toolbar Locale)과 `i18n.changeLanguage`를 쓰는 테스트에서만 확인한다.

## 날짜와 숫자

`@kosmo/core/datetime`과 `apps/app/src/lib/date.ts`의 함수는 마지막 인자로 locale(`'ko' | 'en' | 'ja'`)을 받는다.
생략하면 `ko`라서 아직 옮기지 않은 화면의 출력은 그대로다. 화면을 옮길 때 `useTranslation().i18n.language`를 넘긴다.
새 날짜나 숫자 서식을 문자열 연결로 만들지 말고 `Intl`과 이 helper를 쓴다.

## 테스트

- 단위 테스트와 Storybook의 기본 locale은 `ko`다. 기존 한국어 단언은 그대로 통과한다.
- 다른 locale을 검증하는 테스트는 `await i18n.changeLanguage('en')`을 쓰고 `finally`에서 `'ko'`로 되돌린다.
- Storybook은 toolbar의 Locale로 전환하며 story에 `globals: { locale: 'en' }`을 주면 그 locale로 고정된다.
  locale마다 별도 instance를 `I18nextProvider`로 주입하므로 전역 `i18n`은 바뀌지 않는다.
- `src/i18n/i18n.test.ts`가 en, ja의 키 집합과 ICU 변수 이름이 ko와 같은지 검사한다.

## 이관 상태

| 영역                                           | 상태                 |
| ---------------------------------------------- | -------------------- |
| `SettingsNavigationList`(`settings` namespace) | 완료(파일럿)         |
| 그 밖의 `apps/app` 화면                        | 한국어 리터럴 그대로 |
