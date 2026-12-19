import { env } from 'vscode'

export function t(english: string, chinese: string) {
  return env.language.toLowerCase().startsWith('zh') ? chinese : english
}
