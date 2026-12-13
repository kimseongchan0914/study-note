## PostgreSQL 문자열 타입: char, varchar, text

MySQL 하다 와서 varchar(255)만 쓰고 있었는데 PostgreSQL은 좀 다르다.

| 타입 | 특징 |
|---|---|
| `char(n)` | 고정 길이. 짧으면 뒤를 공백으로 채움 |
| `varchar(n)` | 최대 n자. 넘으면 오류 |
| `varchar` (n 없음) | 길이 제한 없음 |
| `text` | 길이 제한 없음 |

### 핵심
- PostgreSQL 공식 문서 기준으로 이 셋은 **성능 차이가 거의 없다.**
- 오히려 `char(n)`은 공백 채우는 처리 때문에 셋 중 가장 느린 편이라 잘 안 쓴다.
- 그래서 길이 제한이 진짜 규칙일 때만 `varchar(n)`, 아니면 그냥 `text` 써도 됨.
- `varchar(n)`의 n은 바이트가 아니라 **글자 수**다. 한글도 1글자로 센다.

### 메모
- 길이 제한을 나중에 바꾸려면 `ALTER TABLE ... ALTER COLUMN ... TYPE varchar(500)` 같은 변경이 필요하다.
- 제한을 DB 말고 체크 제약으로 거는 방법도 있음: `CHECK (char_length(title) <= 100)`
