#!/bin/zsh
# A .dmg that opens without a warning: Developer ID signature + notarization + stapled tickets.
#   scripts/release.sh           build, sign, notarize, check
#   scripts/release.sh --check   only look: certificate, notary login (no build, nothing uploaded)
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

# 2. Certificate and notary login, before a long build.
step "확인"
CERT=$(node -e 'process.stdout.write(require("./scripts/builder-config.cjs").config(process.env).mac.identity)' 2>/dev/null) \
  || die "CSC_NAME 에 맞는 Developer ID Application 인증서가 하나가 아님 — security find-identity -v -p codesigning"
xcrun --find stapler >/dev/null || die "stapler 없음 — xcode-select --install"
xcrun notarytool history $LOGIN >/dev/null || die "공증 로그인 실패"
print "인증서 · 공증 로그인 OK"
[[ -z $(git status --porcelain) ]] || print "! 커밋하지 않은 변경이 있음"
[[ $1 == --check ]] && exit 0

# 3. Build. electron-builder signs the .app, has it notarized and staples it, then makes the .dmg.
step "빌드 · 앱 서명 · 앱 공증"
VERSION=$(node -p 'require("./package.json").version')
rm -f release/GitPolestar-$VERSION-*.dmg(N)
npm run dist
APP=(release/mac*/GitPolestar.app(N)); DMG=(release/GitPolestar-$VERSION-*.dmg(N))
(( $#APP == 1 && $#DMG == 1 )) || die "release/ 에 앱 ${#APP}개 · dmg ${#DMG}개 — 하나씩이어야 함"

step "앱 확인"
codesign --verify --deep --strict --verbose=2 "$APP"
INFO=$(codesign -dvv "$APP" 2>&1)
[[ $INFO == *"Authority=Developer ID Application:"* ]] || die "Developer ID 서명이 아님"
[[ $INFO == *flags=*runtime* ]] || die "hardened runtime 이 꺼져 있음"
[[ $INFO == *Timestamp=* ]] || die "서명에 시각 도장이 없음"
xcrun stapler validate "$APP"
spctl -a -vvv -t exec "$APP"

# 4. The .dmg is a file of its own: signed, notarized and stapled again.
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

step "끝"
print "파일    $DMG ($(du -h "$DMG" | cut -f1 | tr -d ' '))"
print "sha256  $(shasum -a 256 "$DMG" | cut -d' ' -f1)"
print "서명    Developer ID · hardened runtime"
print "공증    앱 · dmg 둘 다 · 공증표 붙음"
