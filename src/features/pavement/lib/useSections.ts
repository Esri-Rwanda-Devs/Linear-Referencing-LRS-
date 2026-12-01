import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { createStore } from './store'
import { loadRoadNetwork, loadSections, loadYearStats } from './pavement'

const yearStore = createStore<{ year: string | null }>('pms.year', { year: null })

/** Sections for a survey year (the newest by default). Every screen shares the year and the cached data. */
export function useSections() {
  const { year } = yearStore.use()
  const stats = useQuery({ queryKey: ['year-stats'], queryFn: loadYearStats })
  const years = (stats.data ?? []).map((s) => s.year)
  const effective = year && years.includes(year) ? year : (years[0] ?? null)

  useEffect(() => {
    if (stats.data && effective !== year) yearStore.set({ year: effective })
  }, [stats.data, effective, year])

  const sections = useQuery({
    queryKey: ['sections', effective],
    queryFn: () => loadSections(effective),
    enabled: stats.isSuccess,
  })
  return {
    year: effective,
    setYear: (y: string) => yearStore.set({ year: y }),
    years,
    yearStats: stats.data ?? [],
    sections: sections.data ?? [],
    loading: stats.isLoading || sections.isLoading,
    error: (stats.error ?? sections.error) as Error | null,
  }
}

export function useNetwork() {
  return useQuery({ queryKey: ['network'], queryFn: loadRoadNetwork, staleTime: Infinity })
}
