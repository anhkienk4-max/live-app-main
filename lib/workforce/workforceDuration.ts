export function formatWorkforceDuration(totalSeconds:number,language:'en'|'vi'):string {
  if(!Number.isSafeInteger(totalSeconds)||totalSeconds<0)return '—'
  const hours=Math.floor(totalSeconds/3600)
  const minutes=Math.floor((totalSeconds%3600)/60)
  const seconds=totalSeconds%60
  return language==='en'
    ?`${hours}h ${minutes}m ${seconds}s`
    :`${hours} giờ ${minutes} phút ${seconds} giây`
}
