'use client'

import dynamic from 'next/dynamic'
import { CompetitorWithCount, ArticleRow } from '@/types'

// ApexCharts accesses `window` — must be loaded client-side only
const Chart = dynamic(() => import('react-apexcharts'), { ssr: false })

const SERIES_COLORS = ['#00D4FF','#A78BFA','#34D399','#F59E0B','#F472B6','#60A5FA','#FB7185','#4ADE80','#FACC15','#38BDF8']

interface Props {
  competitors: CompetitorWithCount[]
  articles: Record<string, ArticleRow[]>
}

function buildSeries(competitors: CompetitorWithCount[], articles: Record<string, ArticleRow[]>) {
  const days = 14
  const dates: string[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    dates.push(d.toISOString().slice(0, 10))
  }

  return {
    categories: dates.map(d => {
      const [, month, day] = d.split('-')
      return `${new Date(d + 'T12:00:00').toLocaleString('default', { month: 'short' })} ${parseInt(day)}`
    }),
    series: competitors.map(c => ({
      name: c.name,
      data: dates.map(date =>
        (articles[c.id] ?? []).filter(a => a.publishedAt.slice(0, 10) === date).length,
      ),
    })),
  }
}

export function ActivityChart({ competitors, articles }: Props) {
  const { categories, series } = buildSeries(competitors, articles)

  const options: ApexCharts.ApexOptions = {
    chart: {
      type: 'line',
      background: 'transparent',
      toolbar: { show: false },
      animations: { enabled: true, speed: 600 },
    },
    theme: { mode: 'dark' },
    colors: SERIES_COLORS.slice(0, competitors.length),
    stroke: { curve: 'smooth', width: 2.5 },
    markers: { size: 0, hover: { size: 5 } },
    grid: {
      borderColor: '#2A3A4A',
      strokeDashArray: 3,
      xaxis: { lines: { show: false } },
      yaxis: { lines: { show: true } },
    },
    xaxis: {
      categories,
      labels: { style: { colors: '#8899AA', fontSize: '10px' } },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      labels: {
        style: { colors: '#8899AA', fontSize: '10px' },
        formatter: (v: number) => String(Math.round(v)),
      },
      min: 0,
    },
    tooltip: { theme: 'dark', style: { fontSize: '11px' } },
    legend: { show: false },
  }

  return (
    <div className="bg-navy border-b border-border px-5 pt-4 pb-3 flex-shrink-0">
      <div className="flex items-baseline gap-2.5 mb-1">
        <span className="text-[13px] font-semibold">News Activity</span>
        <span className="text-[11px] text-muted">Articles per day · last 14 days</span>
      </div>
      <Chart type="line" series={series} options={options} height={150} />
      <div className="flex flex-wrap gap-1.5 mt-1">
        {competitors.map((c, i) => (
          <span
            key={c.id}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-medium"
            style={{
              background: `${SERIES_COLORS[i % SERIES_COLORS.length]}18`,
              border: `1px solid ${SERIES_COLORS[i % SERIES_COLORS.length]}40`,
              color: SERIES_COLORS[i % SERIES_COLORS.length],
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
              style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }}
            />
            {c.name}
          </span>
        ))}
      </div>
    </div>
  )
}
