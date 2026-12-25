import type { V40Language } from '../contracts'
import dictionaryJson from './v40Dictionary.json'

const UI_DICTIONARY: Readonly<Record<string, string>> = dictionaryJson

const UNITS_EN: Readonly<Record<string, string>> = {
  ca: 'shifts',
  'bản ghi': 'records',
  'sự kiện': 'events',
  'kết quả': 'results',
  dòng: 'rows',
  đơn: 'requests',
}

export function tV40(language: V40Language, vi: string, en: string): string {
  return language === 'en' ? en : vi
}

export function translateV40Text(value: string, language: V40Language): string {
  if (language === 'vi') return value
  const key = value.trim()
  if (!key) return value
  if (Object.hasOwn(UI_DICTIONARY, key)) {
    return value.replace(key, UI_DICTIONARY[key])
  }
  if (key.includes(' · ')) {
    const translated = key
      .split(' · ')
      .map(part => (Object.hasOwn(UI_DICTIONARY, part) ? UI_DICTIONARY[part] : part))
      .join(' · ')
    return value.replace(key, translated)
  }
  const match = key.match(/^(\d+)(\s+)(ca|bản ghi|sự kiện|kết quả|dòng|đơn)$/u)
  if (match && UNITS_EN[match[3]]) {
    return value.replace(key, `${match[1]}${match[2]}${UNITS_EN[match[3]]}`)
  }
  return value
}

export function formatIctDate(value: string, language: V40Language, withTime = false): string {
  if (!value) return '—'
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00+07:00`)
    : new Date(value)
  if (Number.isNaN(date.valueOf())) return '—'
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'short',
    ...(withTime ? { timeStyle: 'short' } : {}),
  }).format(date)
}
