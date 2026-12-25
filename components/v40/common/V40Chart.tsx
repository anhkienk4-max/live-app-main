'use client'

import * as echarts from 'echarts'
import * as React from 'react'

export function V40Chart({
  option,
  height = 280,
  className = 'chart20',
  ariaLabel,
}: {
  option: echarts.EChartsCoreOption
  height?: number | string
  className?: string
  ariaLabel?: string
}) {
  const hostRef = React.useRef<HTMLDivElement>(null)
  const chartRef = React.useRef<echarts.ECharts | null>(null)

  React.useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const instance = echarts.init(el)
    chartRef.current = instance
    const ro = new ResizeObserver(() => {
      instance.resize()
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      instance.dispose()
      chartRef.current = null
    }
  }, [])

  React.useEffect(() => {
    chartRef.current?.setOption(option, true)
  }, [option])

  return (
    <div
      ref={hostRef}
      className={className}
      style={{ height, width: '100%' }}
      role="img"
      aria-label={ariaLabel}
    />
  )
}
