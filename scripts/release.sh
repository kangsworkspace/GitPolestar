#!/bin/zsh
# One release: Developer ID signature + notarization + stapled tickets, then a DRAFT on GitHub Releases.
#   scripts/release.sh                build, sign, notarize, check, upload the draft
#   scripts/release.sh --prerelease   the same, marked as a pre-release (installed apps do not update to it)
#   scripts/release.sh --check        only look: certificate, notary login (no build, nothing uploaded)
#
# It runs only on a clean `main` that is what origin/main is, with the tag v<package.json version> pushed.
# GITPOLESTAR_RELEASE_ALLOW_ANY_BRANCH=1 skips that to try the signing out; then nothing is uploaded.
#
# Values come from the environment, else from ~/.config/gitpolestar/release.env (KEY=value, mode 600):
#   CSC_NAME                 which Developer ID Application certificate (name, team or SHA-1)
#   and one notary login:
#   APPLE_KEYCHAIN_PROFILE                                     saved by `notarytool store-credentials`
#   APPLE_API_KEY (.p8 path) APPLE_API_KEY_ID APPLE_API_ISSUER
#   APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID
set -e -o pipefail
cd "$(dirname "$0")/.."

die() { print -u2 "✕ $1"; exit 1 }
step() { print "\n— $1" }

CHECK=; PRE=()
for a in "$@"; do
  case $a in
    --check) CHECK=1 ;;
    --prerelease) PRE=(--prerelease) ;;
    *) die "모르는 선택지: $a" ;;
  esac
done
# Where installed apps look too (builder-config.cjs): the origin of this clone.
REPO=$(node -p 'require("./scripts/builder-config.cjs").releases() ?? ""')
VERSION=$(node -p 'require("./package.json").version')
TAG=v$VERSION

KEYS=(CSC_NAME APPLE_KEYCHAIN_PROFILE APPLE_KEYCHAIN APPLE_API_KEY APPLE_API_KEY_ID APPLE_API_ISSUER APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID)
FILE=${GITPOLESTAR_RELEASE_ENV:-$HOME/.config/gitpolestar/release.env}

# 1. Values. The file is read, never run; a value already in the environment wins.
if [[ -f $FILE ]]; then
  [[ $(stat -f %Lp "$FILE") == 600 ]] || die "release.env 권한이 600 이 아님 — chmod 600"
  while IFS= read -r line || [[ -n $line ]]; do
    [[ $line == \#* || $line != *=* ]] && continue
    k=${line%%=*}; v=${line#*=}
    (( ${KEYS[(Ie)$k]} )) || die "release.env 에 모르는 이름: $k"
    [[ $v == \"*\" || $v == \'*\' ]] && v=${v[2,-2]}
    [[ -n ${(P)k} ]] || export "$k=${v/#\~\//$HOME/}"
  done < "$FILE"
fi
[[ -n $CSC_NAME ]] || die "CSC_NAME 없음 — 환경 변수나 ~/.config/gitpolestar/release.env"
export CSC_NAME

WAYS=0
if [[ -n $APPLE_KEYCHAIN_PROFILE ]]; then
  (( ++WAYS )); LOGIN=(--keychain-profile "$APPLE_KEYCHAIN_PROFILE")
  [[ -n $APPLE_KEYCHAIN ]] && LOGIN+=(--keychain "$APPLE_KEYCHAIN")
fi
if [[ -n $APPLE_API_KEY$APPLE_API_KEY_ID$APPLE_API_ISSUER ]]; then
  [[ -n $APPLE_API_KEY && -n $APPLE_API_KEY_ID && -n $APPLE_API_ISSUER ]] || die "API 키는 APPLE_API_KEY · APPLE_API_KEY_ID · APPLE_API_ISSUER 셋 다"
  [[ -f $APPLE_API_KEY ]] || die "APPLE_API_KEY 자리에 .p8 파일이 없음"
  (( ++WAYS )); LOGIN=(--key "$APPLE_API_KEY" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER")
fi
if [[ -n $APPLE_ID$APPLE_APP_SPECIFIC_PASSWORD ]]; then
  [[ -n $APPLE_ID && -n $APPLE_APP_SPECIFIC_PASSWORD && -n $APPLE_TEAM_ID ]] || die "Apple ID 는 APPLE_ID · APPLE_APP_SPECIFIC_PASSWORD · APPLE_TEAM_ID 셋 다"
  (( ++WAYS )); LOGIN=(--apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" --team-id "$APPLE_TEAM_ID")
fi
(( WAYS == 1 )) || die "공증 로그인이 ${WAYS}개 — 한 가지만"

# 2. Is this commit the release? Before anything is signed.
if [[ -z $CHECK && $GITPOLESTAR_RELEASE_ALLOW_ANY_BRANCH == 1 ]]; then
  print -u2 "\n!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  print -u2 "!! 시험 빌드 — 브랜치 · 태그를 보지 않는다. 배포하지 말 것"
  print -u2 "!! GitHub 에 올리지 않는다"
  print -u2 "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  TRIAL=1
elif [[ -z $CHECK ]]; then
  step "릴리스 커밋 확인"
  [[ $(git symbolic-ref --short -q HEAD) == main ]] || die "main 브랜치가 아님"
  [[ -z $(git status --porcelain) ]] || die "커밋하지 않은 변경이 있음"
  HEAD=$(git rev-parse HEAD)
  git fetch --quiet origin main || die "origin 을 읽지 못함"
  [[ $(git rev-parse FETCH_HEAD) == $HEAD ]] || die "origin/main 과 다른 커밋"
  [[ $(git rev-parse -q --verify "refs/tags/$TAG^{commit}") == $HEAD ]] || die "이 커밋에 태그 $TAG 가 없음"
  # An annotated tag is listed twice; the line ending in ^{} is the commit.
  [[ $(git ls-remote origin "refs/tags/$TAG" "refs/tags/$TAG^{}" | tail -1 | cut -f1) == $HEAD ]] || die "태그 $TAG 가 origin 에 없거나 다른 커밋"
  # What the app shows as 패치노트 is what GitHub gets too.
  CHANGES=$(node scripts/release-note.mjs $VERSION) || die "CHANGELOG.md · CHANGELOG.en.md 에 $VERSION 을 적지 않음"
  [[ -n $REPO ]] || die "origin 이 GitHub 저장소가 아님"
  gh auth status >/dev/null 2>&1 || die "gh 로그인 안 됨"
  ! gh release view "$TAG" --repo $REPO >/dev/null 2>&1 || die "릴리스 $TAG 가 이미 있음"
  print "main · $TAG · ${HEAD[1,7]} OK"
fi

# 3. Certificate and notary login, before a long build.
step "확인"
CERT=$(node -e 'process.stdout.write(require("./scripts/builder-config.cjs").config(process.env).mac.identity)' 2>/dev/null) \
  || die "CSC_NAME 에 맞는 Developer ID Application 인증서가 하나가 아님 — security find-identity -v -p codesigning"
xcrun --find stapler >/dev/null || die "stapler 없음 — xcode-select --install"
xcrun notarytool history $LOGIN >/dev/null || die "공증 로그인 실패"
print "인증서 · 공증 로그인 OK"
[[ -z $(git status --porcelain) ]] || print "! 커밋하지 않은 변경이 있음"
[[ -n $CHECK ]] && exit 0

# 4. Build. electron-builder signs the .app, has it notarized and staples it, then makes the .dmg and the .zip.
step "빌드 · 앱 서명 · 앱 공증"
rm -f release/GitPolestar-$VERSION-*.(dmg|zip|blockmap)(N) release/latest-mac.yml
npm run dist
APP=(release/mac*/GitPolestar.app(N)); DMG=(release/GitPolestar-$VERSION-*.dmg(N))
(( $#APP == 1 && $#DMG == 1 )) || die "release/ 에 앱 ${#APP}개 · dmg ${#DMG}개 — 하나씩이어야 함"
ZIP=${DMG%.dmg}.zip; YML=release/latest-mac.yml
for f in "$ZIP" "$ZIP.blockmap" $YML "$APP/Contents/Resources/app-update.yml"; do
  [[ -s $f ]] || die "업데이트 파일이 없음: $f"
done

step "앱 확인"
codesign --verify --deep --strict --verbose=2 "$APP"
INFO=$(codesign -dvv "$APP" 2>&1)
[[ $INFO == *"Authority=Developer ID Application:"* ]] || die "Developer ID 서명이 아님"
[[ $INFO == *flags=*runtime* ]] || die "hardened runtime 이 꺼져 있음"
[[ $INFO == *Timestamp=* ]] || die "서명에 시각 도장이 없음"
xcrun stapler validate "$APP"
spctl -a -vvv -t exec "$APP"

# The .zip is what an installed app downloads: the same signed app, and the hash it will be checked against.
step "업데이트 파일 확인"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
ditto -xk "$ZIP" "$TMP"
codesign --verify --deep --strict "$TMP/GitPolestar.app"
xcrun stapler validate "$TMP/GitPolestar.app"
[[ -n $TRIAL ]] || { grep -qx "owner: ${REPO%/*}" "$APP/Contents/Resources/app-update.yml" && grep -qx "repo: ${REPO#*/}" "$APP/Contents/Resources/app-update.yml" } || die "앱이 $REPO 를 보지 않음"
grep -qx "version: $VERSION" $YML || die "latest-mac.yml 의 버전이 $VERSION 이 아님"
grep -qxF "path: ${ZIP:t}" $YML || die "latest-mac.yml 이 ${ZIP:t} 를 가리키지 않음"
grep -qxF "sha512: $(openssl dgst -sha512 -binary "$ZIP" | base64 | tr -d '\n')" $YML || die "latest-mac.yml 의 sha512 가 zip 과 다름"

# 5. The .dmg is a file of its own: signed, notarized and stapled again.
step "dmg 서명 · 공증 · 공증표"
codesign --force --sign "$CERT" --timestamp "$DMG"
OUT=$(xcrun notarytool submit "$DMG" $LOGIN --wait --output-format json) || { print -r -- "$OUT"; die "dmg 공증 실패" }
STATUS=$(print -r -- "$OUT" | plutil -extract status raw -o - -)
ID=$(print -r -- "$OUT" | plutil -extract id raw -o - -)
if [[ $STATUS != Accepted ]]; then
  xcrun notarytool log "$ID" $LOGIN || true
  die "dmg 공증 결과: $STATUS"
fi
xcrun stapler staple "$DMG"

step "dmg 확인"
codesign --verify --strict --verbose=2 "$DMG"
xcrun stapler validate "$DMG"
spctl -a -vvv -t install "$DMG"

FILES=("$DMG" "$ZIP" "$ZIP.blockmap" $YML)
if [[ -z $TRIAL ]]; then
  # 6. A draft: nobody sees it, and no app updates to it, until it is published on GitHub.
  step "GitHub 릴리스 초안"
  # Which file to take comes first: the page lists four, and only the .dmg is for people. gh puts its own notes after it.
  # The same .dmg once more under a name without the version: releases/latest/download/<that name> is then one
  # address that always gives the newest release. Nothing of the update reads it (latest-mac.yml names the .zip).
  F=${DMG:t}; FIXED=${F/-$VERSION/}
  [[ $FIXED != $F ]] || die "dmg 이름에 버전이 없음: $F"
  cp "$DMG" "$TMP/$FIXED"
  FILES+=("$TMP/$FIXED")
  # A pre-release is never "latest": its notes point at its own file.
  SAME=
  if [[ -n $PRE ]]; then
    URL=https://github.com/$REPO/releases/download/$TAG/$F
  else
    URL=https://github.com/$REPO/releases/latest/download/$FIXED
    SAME="> \`$F\` 는 같은 파일이에요. · \`$F\` is the same file."
    F=$FIXED
  fi
  case $F in
    *-arm64.dmg) MAC="macOS (Apple Silicon)"; ELSE="> Intel 맥 판은 아직 없어요. · No Intel build yet." ;;
    *-x64.dmg) MAC="macOS (Intel)"; ELSE="> Apple Silicon 판은 아직 없어요. · No Apple Silicon build yet." ;;
    *) MAC=macOS; ELSE= ;;
  esac
  NOTES=$TMP/notes.md
  print -r -- "## 받기 · Download

**$MAC** → [\`$F\`]($URL) 하나만 받으면 돼요. 열어서 앱을 「응용 프로그램」 폴더로 끌어 놓으세요.

Download **\`$F\`** only, open it, and drag the app to Applications.

> \`.zip\` · \`.blockmap\` · \`latest-mac.yml\` 은 앱 자동 업데이트가 쓰는 파일이에요. 받지 않아도 돼요. · The other files are for in-app updates.
$SAME
$ELSE

$CHANGES" > $NOTES
  UP=(gh release create "$TAG" $FILES --repo $REPO --verify-tag --draft $PRE --title "GitPolestar $VERSION" --notes-file $NOTES --generate-notes)
  $UP || die "올리기 실패 — 서명 · 공증은 끝났다. 다시 빌드하지 말고, 초안이 남았으면 지운 뒤: ${(j: :)${(@q)UP}}"
fi

step "끝"
print "파일    $DMG ($(du -h "$DMG" | cut -f1 | tr -d ' '))"
print "sha256  $(shasum -a 256 "$DMG" | cut -d' ' -f1)"
print "서명    Developer ID · hardened runtime"
print "공증    앱 · dmg 둘 다 · 공증표 붙음"
[[ -n $TRIAL ]] && print "릴리스  올리지 않음 (시험 빌드)" || print "릴리스  $TAG 초안 — GitHub 에서 보고 공개"
