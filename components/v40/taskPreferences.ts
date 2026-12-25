// Local demonstration settings. No notification delivery settings are changed on the server.
export type Quiet = { enabled: boolean; start: string; end: string; group: boolean }
export const quietByUser = new Map<string, Quiet>()
export function isQuiet(id: string) {
  const q = quietByUser.get(id)
  if (!q?.enabled) return false
  const now = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date())
  return q.start < q.end ? now >= q.start && now < q.end : now >= q.start || now < q.end
}
