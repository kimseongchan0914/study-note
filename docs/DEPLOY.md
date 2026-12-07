# 배포

대상: Render 무료 웹서비스(Docker) + Neon 무료 Postgres. 비용 0원: 유료 플랜·결제 수단을 등록하지 않는다.
배포 단계(8단계)에서 Render·Neon 설정, 확인 결과, 되돌리는 법을 채운다.

## 환경 변수

이름 목록은 `.env.example`과 `docs/ARCHITECTURE.md` §8. 비밀 값(DB 비밀번호, `APP_OWNER_PASSWORD_HASH`, `GEMINI_API_KEY`)은 Render 환경변수에만 넣고 레포·채팅·이슈에 적지 않는다.

## 로그인 계정

- 계정은 `APP_OWNER_USERNAME`과 `APP_OWNER_PASSWORD_HASH`(BCrypt 해시) 두 환경변수로만 정한다. DB에 사용자 테이블은 없다.
- **비밀번호는 16자 이상 무작위로 만든다.** 로그인 시도 제한 카운터는 메모리에 있어 서버가 재시작(Render 무료는 잠들었다 깨면 재시작)될 때마다 초기화되므로, 제한만으로는 추측 공격을 충분히 막지 못한다. 비밀번호 관리자로 생성해 보관한다.
- 해시 만들기(비밀번호를 명령줄 인자로 넘기지 않아 셸 기록에 남지 않음):

  ```bash
  htpasswd -nBC 10 '' | tr -d ':\n'; echo
  # 비밀번호를 두 번 입력하면 $2y$10$... 로 시작하는 해시가 나온다. 이 값을 APP_OWNER_PASSWORD_HASH에 넣는다.
  ```

  `htpasswd`가 없으면 macOS는 기본 포함, Linux는 `apache2-utils`(Debian/Ubuntu) 패키지. Spring Security의 BCrypt는 `$2a`/`$2b`/`$2y`를 모두 받는다.
- 비밀번호를 바꾸려면 새 해시를 만들어 Render 환경변수를 바꾸고 재배포한다.

## AI

`AI_PROVIDER`는 로컬·CI 기본 `fake`, 운영만 `gemini`. 무료 등급 안내는 [AI.md](AI.md).
