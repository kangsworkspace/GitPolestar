// `/…/<home>/work/shop-web` → `~/work/shop-web`, on screen only. Paths sent to git, saved or passed on stay whole.
// The main process knows the home folder: it sets it for its own menus and puts it in the page's address (main/index.ts).

let home = ''

export function setHome(dir: string): void {
  home = dir.replace(/\/+$/, '')
}

/** Every mention of the home folder in a path or a message (git's errors name full paths). A neighbour that only starts the same (`me` · `me2`) stays whole. */
export function shortHome(text: string, dir = home): string {
  const h = dir.replace(/\/+$/, '')
  if (!h) return text
  return text.replace(new RegExp(`(?<![\\w.~/-])${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.-])`, 'g'), '~')
}
