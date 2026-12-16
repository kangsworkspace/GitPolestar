// The app's name, in one place. GitPolestar (결정 2026-12-13; was Tail).
// Renaming = change APP_NAME here + package.json productName + electron-builder.yml productName
// (test/brand.test.ts keeps the three equal).
//
// ⚠️ app.setName(APP_NAME) also names the settings folder (~/Library/Application Support/<name>).
// OLD_APP_NAMES lists the folders main/settings.ts moves settings from on first start.

export const APP_NAME = 'GitPolestar'
/** Copyright holder in the about panel (LICENSE says the same). */
export const APP_AUTHOR = 'GitPolestar contributors'
/** Earlier names, newest first — their settings.json is copied over once (main/settings.ts). */
export const OLD_APP_NAMES = ['Tail']
