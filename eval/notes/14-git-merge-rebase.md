## git merge vs rebase

feature 브랜치 작업을 main에 합칠 때 두 방법이 있다.

### merge
```bash
git switch main
git merge feature
```
- **fast-forward**: main이 feature를 만든 뒤 앞으로 안 나갔으면, 새 커밋 없이 main 포인터만 feature 끝으로 옮긴다.
- **3-way merge**: 둘 다 각자 커밋이 생겼으면 공통 조상, main 끝, feature 끝 세 커밋을 비교해서 **머지 커밋**을 새로 만든다. 머지 커밋은 부모가 2개.
- `--no-ff`: fast-forward가 가능해도 일부러 머지 커밋을 만든다. 브랜치 단위로 기록을 남기고 싶을 때.
- 장점: 기존 커밋을 안 바꾼다. 안전.
- 단점: 머지 커밋이 쌓여 그래프가 복잡해짐.

### rebase
```bash
git switch feature
git rebase main
```
- feature에서 만든 커밋들을 떼어서 main의 최신 커밋 위에 **하나씩 다시 적용**한다.
- 내용이 같아도 다시 만든 커밋이라 **커밋 해시가 바뀐다.**
- 결과 히스토리가 한 줄로 깔끔하다. 그다음 main에서 merge하면 fast-forward 된다.

### 황금 규칙
- **이미 push해서 다른 사람이 쓰는 브랜치는 rebase 하지 않는다.**
- 해시가 바뀐 커밋을 올리려면 강제 푸시가 필요하고, 다른 사람 로컬 히스토리랑 갈라져서 꼬인다.
- 혼자 쓰는 로컬 브랜치를 정리할 때만 쓰자. 굳이 강제 푸시해야 하면 `--force` 대신 `--force-with-lease`가 더 안전(원격이 내가 마지막으로 본 상태일 때만 덮어씀). 우리 팀은 강제 푸시 자체를 금지함.

### rebase 중 충돌 나면
1. 충돌 파일 고치기
2. `git add <파일>`
3. `git rebase --continue`
- 그만두고 원래대로 → `git rebase --abort`
- 이 커밋은 건너뛰기 → `git rebase --skip`

### pull할 때
- `git pull` = `git fetch` + `git merge` (기본)
- `git pull --rebase` = `git fetch` + `git rebase`. 내 로컬 커밋을 원격 최신 위로 올려서 불필요한 머지 커밋이 안 생긴다.

### squash merge
- GitHub의 "Squash and merge"는 PR의 커밋 여러 개를 **커밋 하나**로 합쳐서 main에 올린다.
- main 히스토리가 PR 단위로 깔끔해지는 대신 브랜치의 세부 커밋은 main에 안 남는다.
