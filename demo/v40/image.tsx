import type { ComponentProps } from 'react'
export default function Image(
  source: ComponentProps<'img'> & { unoptimized?: boolean; priority?: boolean; fill?: boolean },
) {
  const props = { ...source }
  delete props.unoptimized
  delete props.priority
  delete props.fill
  return <img {...props} alt={props.alt || ''} />
}
