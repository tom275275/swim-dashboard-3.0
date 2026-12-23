import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SwimDashboardClient from '../SwimDashboardClient'
import type { Schedule } from '../../page'

const MOCK_SCHEDULE: Schedule = {
  generated_at: '2026-12-23T12:00:00Z',
  total_events: 12,
  centres: {
    'Glen Abbey Community Centre': {
      city: 'Oakville',
      address: '1415 Third Line, Oakville, ON',
    },
    'Tansley Woods Community Centre': {
      city: 'Burlington',
      address: '1996 Itabashi Way, Burlington, ON',
    },
    'Clarkson Community Centre': {
      city: 'Mississauga',
      address: '2475 Truscott Dr, Mississauga, ON',
    },
    'YMCA Oakville': {
      city: 'YMCA',
      address: '410 Rebecca St, Oakville, ON L6K 1K7',
    },
  },
  events: [
    // Today (2026-12-23) - Family: already ended earlier (before 10:30 EST)
    {
      city: 'Oakville',
      center: 'Glen Abbey Community Centre',
      facility: 'Warm Pool',
      activity: 'Parent & Tot Swim',
      date: '2026-12-23',
      start_time: '08:00',
      end_time: '09:30',
      source: 'perfectmind',
    },
    // Today - Family: active now (at 10:30 EST)
    {
      city: 'Oakville',
      center: 'Glen Abbey Community Centre',
      facility: 'Leisure Pool',
      activity: 'Leisure Swim',
      date: '2026-12-23',
      start_time: '10:00',
      end_time: '11:30',
      source: 'perfectmind',
    },
    // Today - Family: starting soon (within 90 mins of 10:30 EST)
    {
      city: 'Burlington',
      center: 'Tansley Woods Community Centre',
      facility: 'Leisure Pool',
      activity: 'Fun Swim',
      date: '2026-12-23',
      start_time: '11:30',
      end_time: '13:00',
      source: 'perfectmind',
    },
    // Today - Family: sensory swim later today
    {
      city: 'Mississauga',
      center: 'Clarkson Community Centre',
      facility: 'Clarkson CC Warm Water Pool',
      activity: 'Sensory Friendly Swim',
      date: '2026-12-23',
      start_time: '15:00',
      end_time: '16:30',
      source: 'active_communities',
    },
    // Today - Family: trailing whitespace + centre without address in centres map
    {
      city: 'Oakville',
      center: 'Sixteen Mile Sports Complex',
      facility: 'Pool',
      activity: 'Combo Swim ',
      date: '2026-12-23',
      start_time: '17:00',
      end_time: '18:30',
      source: 'perfectmind',
    },
    // Today - Family: previously misclassified combo variant
    {
      city: 'Burlington',
      center: 'Tansley Woods Community Centre',
      facility: 'Lap Pool',
      activity: 'Combo Swim - Lap Pool Only',
      date: '2026-12-23',
      start_time: '17:00',
      end_time: '18:30',
      source: 'perfectmind',
    },
    // Today - Adult
    {
      city: 'Oakville',
      center: 'Glen Abbey Community Centre',
      facility: 'Pool',
      activity: 'Length Swim',
      date: '2026-12-23',
      start_time: '12:00',
      end_time: '13:30',
      source: 'perfectmind',
    },
    {
      city: 'Mississauga',
      center: 'Clarkson Community Centre',
      facility: 'Clarkson CC Main Pool',
      activity: 'Adult Leisure Swim',
      date: '2026-12-23',
      start_time: '18:00',
      end_time: '19:00',
      source: 'active_communities',
    },
    {
      city: 'Mississauga',
      center: 'Clarkson Community Centre',
      facility: 'Clarkson CC Main Pool',
      activity: 'Lane & Leisure Swim',
      date: '2026-12-23',
      start_time: '19:30',
      end_time: '20:30',
      source: 'active_communities',
    },
    // Tomorrow (2026-12-24) - Family
    {
      city: 'YMCA',
      center: 'YMCA Oakville',
      facility: 'Leisure Pool',
      activity: 'Family Swim',
      date: '2026-12-24',
      start_time: '10:00',
      end_time: '11:30',
      source: 'static',
    },
    // Tomorrow (2026-12-24) - Adult
    {
      city: 'Burlington',
      center: 'Tansley Woods Community Centre',
      facility: 'Lap Pool',
      activity: 'Lap Swim',
      date: '2026-12-24',
      start_time: '08:00',
      end_time: '09:30',
      source: 'perfectmind',
    },
  ],
}

describe('SwimDashboardClient', () => {
  beforeEach(() => {
    // Freeze Date at 10:30 AM EST (America/Toronto) on 2026-12-23 regardless of host timezone
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-23T10:30:00-05:00'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('renders Family sessions (including normalized trailing-space and combo variants) and excludes Adult sessions', () => {
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    expect(screen.getByRole('heading', { name: /Halton & Peel Swim Times/i })).toBeInTheDocument()
    expect(screen.getByText('Leisure Swim')).toBeInTheDocument()
    expect(screen.getByText('Fun Swim')).toBeInTheDocument()
    expect(screen.getByText('Sensory Friendly Swim')).toBeInTheDocument()
    expect(screen.getByText('Combo Swim')).toBeInTheDocument()
    expect(screen.getByText('Combo Swim - Lap Pool Only')).toBeInTheDocument()

    expect(screen.queryByText('Length Swim')).not.toBeInTheDocument()
    expect(screen.queryByText('Adult Leisure Swim')).not.toBeInTheDocument()
    expect(screen.queryByText('Lane & Leisure Swim')).not.toBeInTheDocument()
  })

  it('switches to Adult mode and shows Adult Leisure Swim and Lane & Leisure Swim', async () => {
    const user = userEvent.setup()
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    await user.click(screen.getByRole('button', { name: 'Adult' }))

    expect(screen.getByText('Length Swim')).toBeInTheDocument()
    expect(screen.getByText('Adult Leisure Swim')).toBeInTheDocument()
    expect(screen.getByText('Lane & Leisure Swim')).toBeInTheDocument()
    expect(screen.queryByText('Leisure Swim')).not.toBeInTheDocument()
    expect(screen.queryByText('Fun Swim')).not.toBeInTheDocument()
  })

  it('highlights Open Now and Starting Soon sessions on Today only', async () => {
    const user = userEvent.setup()
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    expect(screen.getByText('OPEN NOW')).toBeInTheDocument()
    expect(screen.getByText('STARTING SOON')).toBeInTheDocument()
    expect(screen.getByText(/Later today/i)).toBeInTheDocument()

    // Switching to Tomorrow clears Today-only live status badges and Earlier today disclosure
    await user.click(screen.getByRole('button', { name: 'Tomorrow' }))
    expect(screen.getByText('Family Swim')).toBeInTheDocument()
    expect(screen.queryByText('OPEN NOW')).not.toBeInTheDocument()
    expect(screen.queryByText('STARTING SOON')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Earlier today/i })).not.toBeInTheDocument()
  })

  it('keeps ended sessions out of Later today behind a collapsed Earlier today disclosure', async () => {
    const user = userEvent.setup()
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    // Ended morning session (08:00-09:30) is hidden by default and not under Later today
    expect(screen.queryByText('Parent & Tot Swim')).not.toBeInTheDocument()

    const toggle = screen.getByRole('button', { name: /Earlier today \(1\)/i })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    await user.click(toggle)

    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Parent & Tot Swim')).toBeInTheDocument()
  })

  it('uses America/Toronto date even after UTC midnight and shows ended-day state when all sessions have finished', async () => {
    // 2026-12-24T03:00:00Z is 2026-12-23 22:00 EST in Toronto (UTC is already Dec 24!)
    vi.setSystemTime(new Date('2026-12-24T03:00:00Z'))
    const user = userEvent.setup()

    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    // Today must still be 2026-12-23 in Toronto (6 family sessions, all ended by 22:00 EST)
    expect(screen.getByText(/No remaining family swims today/i)).toBeInTheDocument()
    expect(screen.queryByText(/Later today/i)).not.toBeInTheDocument()

    const earlierButton = screen.getByRole('button', { name: /Earlier today \(6\)/i })
    expect(earlierButton).toHaveAttribute('aria-expanded', 'false')

    await user.click(earlierButton)
    expect(screen.getByText('Leisure Swim')).toBeInTheDocument()
    expect(screen.getByText('Parent & Tot Swim')).toBeInTheDocument()
  })

  it('filters sessions by city chip and shows empty state when none match', async () => {
    const user = userEvent.setup()
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    await user.click(screen.getByRole('button', { name: 'Burlington' }))
    expect(screen.getByText('Fun Swim')).toBeInTheDocument()
    expect(screen.queryByText('Leisure Swim')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'YMCA' }))
    expect(screen.getByText(/No family swims on this day/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getByText('Leisure Swim')).toBeInTheDocument()
  })

  it('renders sensory badge and Google Maps links when centre address is present', () => {
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    expect(screen.getByText('SENSORY SWIM')).toBeInTheDocument()

    const mapsLink = screen.getByRole('link', { name: 'Glen Abbey Community Centre' })
    expect(mapsLink).toHaveAttribute(
      'href',
      expect.stringContaining('https://www.google.com/maps/search/?api=1&query='),
    )
    expect(mapsLink).toHaveAttribute('target', '_blank')

    // Centre missing from schedule.centres renders as plain text (no link)
    expect(
      screen.getByText('Sixteen Mile Sports Complex', { selector: 'span' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'Sixteen Mile Sports Complex' }),
    ).not.toBeInTheDocument()
  })

  it('renders concurrent sessions at the same centre and start time without duplicate React key warnings', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const concurrentSchedule: Schedule = {
      generated_at: '2026-12-23T12:00:00Z',
      total_events: 3,
      centres: {},
      events: [
        {
          city: 'Burlington',
          center: 'Angela Coughlan Pool',
          facility: 'Main Pool',
          activity: 'Combo Swim',
          date: '2026-12-23',
          start_time: '15:00',
          end_time: '16:30',
          source: 'perfectmind',
        },
        {
          city: 'Burlington',
          center: 'Angela Coughlan Pool',
          facility: 'Warm Pool',
          activity: 'Leisure Swim',
          date: '2026-12-23',
          start_time: '15:00',
          end_time: '16:30',
          source: 'perfectmind',
        },
        // Exact duplicate row to confirm duplicate-safe key fallback
        {
          city: 'Burlington',
          center: 'Angela Coughlan Pool',
          facility: 'Warm Pool',
          activity: 'Leisure Swim',
          date: '2026-12-23',
          start_time: '15:00',
          end_time: '16:30',
          source: 'perfectmind',
        },
      ],
    }

    render(<SwimDashboardClient schedule={concurrentSchedule} />)

    expect(screen.getByText('Combo Swim')).toBeInTheDocument()
    expect(screen.getAllByText('Leisure Swim')).toHaveLength(2)

    const duplicateKeyErrors = errorSpy.mock.calls.filter((args) =>
      args.some((arg) => typeof arg === 'string' && arg.includes('same key')),
    )
    expect(duplicateKeyErrors).toHaveLength(0)
  })

  it('hydrates cleanly from SSR without React hydration warnings even when server and client clocks differ', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    // Render server HTML (uses deterministic server snapshot without live clock)
    const serverHtml = renderToString(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)
    expect(serverHtml).not.toContain('OPEN NOW')
    expect(serverHtml).not.toContain('STARTING SOON')

    // Simulate client hydrating later at 10:30 AM EST
    const container = document.createElement('div')
    container.innerHTML = serverHtml
    document.body.appendChild(container)

    let root: ReturnType<typeof hydrateRoot> | null = null
    await act(async () => {
      root = hydrateRoot(container, <SwimDashboardClient schedule={MOCK_SCHEDULE} />)
    })

    // After hydration, client live clock activates OPEN NOW / STARTING SOON
    expect(container.textContent).toContain('OPEN NOW')
    expect(container.textContent).toContain('STARTING SOON')

    const hydrationErrors = errorSpy.mock.calls.filter((args) =>
      args.some(
        (arg) =>
          typeof arg === 'string' &&
          (arg.toLowerCase().includes('hydrat') || arg.includes('did not match')),
      ),
    )
    expect(hydrationErrors).toHaveLength(0)

    await act(async () => {
      root?.unmount()
    })
    container.remove()
  })

  it('updates live session status automatically on the 60-second clock tick', async () => {
    vi.useFakeTimers()
    // 11:29 AM EST: Leisure Swim (10:00-11:30) is OPEN NOW; Fun Swim (11:30-13:00) is STARTING SOON
    vi.setSystemTime(new Date('2026-12-23T11:29:00-05:00'))

    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    expect(screen.getByText('OPEN NOW')).toBeInTheDocument()
    expect(screen.getByText('STARTING SOON')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Earlier today \(1\)/i })).toBeInTheDocument()

    // Advance 1 minute to 11:30 AM EST: Leisure Swim ends -> Earlier today (2), Fun Swim becomes OPEN NOW
    await act(async () => {
      vi.advanceTimersByTime(60_000)
    })

    expect(screen.getByText('OPEN NOW')).toBeInTheDocument()
    expect(screen.queryByText('STARTING SOON')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Earlier today \(2\)/i })).toBeInTheDocument()
  })

  it('renders 14 date tabs by default, respects days_fetched, and allows selecting a week 2 day', async () => {
    const user = userEvent.setup()
    const week2Schedule: Schedule = {
      ...MOCK_SCHEDULE,
      total_events: MOCK_SCHEDULE.events.length + 1,
      events: [
        ...MOCK_SCHEDULE.events,
        // Day +10 (2027-01-02, Sat, Jan 2) - Week 2 holiday family swim
        {
          city: 'Oakville',
          center: 'Glen Abbey Community Centre',
          facility: 'Leisure Pool',
          activity: 'Holiday Family Swim',
          date: '2027-01-02',
          start_time: '13:00',
          end_time: '14:30',
          source: 'perfectmind',
        },
      ],
    }

    const { rerender } = render(<SwimDashboardClient schedule={week2Schedule} />)

    const dateNav = screen.getByRole('navigation', { name: 'Schedule dates' })
    const defaultDateButtons = within(dateNav).getAllByRole('button')
    expect(defaultDateButtons).toHaveLength(14)
    expect(defaultDateButtons[0]).toHaveAccessibleName('Today')
    expect(defaultDateButtons[0]).toHaveTextContent('TODAY23')
    expect(defaultDateButtons[1]).toHaveAccessibleName('Tomorrow')
    expect(defaultDateButtons[1]).toHaveTextContent('THU24')
    expect(defaultDateButtons[10]).toHaveAccessibleName('Sat, Jan 2')
    expect(defaultDateButtons[13]).toHaveAccessibleName('Tue, Jan 5')

    // Click day +10 in week 2
    await user.click(within(dateNav).getByRole('button', { name: 'Sat, Jan 2' }))
    expect(screen.getByText('Holiday Family Swim')).toBeInTheDocument()
    expect(screen.queryByText('Leisure Swim')).not.toBeInTheDocument()

    // Respects explicit days_fetched < 14
    rerender(<SwimDashboardClient schedule={{ ...week2Schedule, days_fetched: 10 }} />)
    expect(within(dateNav).getAllByRole('button')).toHaveLength(10)

    // Clamps days_fetched > 14 cleanly to 14
    rerender(<SwimDashboardClient schedule={{ ...week2Schedule, days_fetched: 21 }} />)
    expect(within(dateNav).getAllByRole('button')).toHaveLength(14)
  })

  it('toggles mobile Filter drawer state and groups upcoming sessions chronologically into Afternoon and Evening', async () => {
    const user = userEvent.setup()
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    // Chronological headings present for Today's upcoming sessions (15:00 Afternoon, 17:00 Evening)
    expect(screen.getByRole('heading', { name: /Later today · Afternoon/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /^Evening$/i })).toBeInTheDocument()

    const filterToggle = screen.getByRole('button', { name: /Filter/i })
    expect(filterToggle).toHaveAttribute('aria-expanded', 'false')

    await user.click(filterToggle)
    expect(filterToggle).toHaveAttribute('aria-expanded', 'true')

    await user.click(filterToggle)
    expect(filterToggle).toHaveAttribute('aria-expanded', 'false')
  })

  it('filters by search query across activity, centre, and sub-facility (case-insensitive) and clears search', async () => {
    const user = userEvent.setup()
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    const searchInput = screen.getByRole('textbox', {
      name: /Search activity, pool, or centre/i,
    })
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument()
    expect(screen.getByText('6 sessions')).toBeInTheDocument()

    // Match by activity (case-insensitive)
    await user.type(searchInput, 'sensory')
    expect(screen.getByText('Sensory Friendly Swim')).toBeInTheDocument()
    expect(screen.queryByText('Leisure Swim')).not.toBeInTheDocument()
    expect(screen.queryByText('Fun Swim')).not.toBeInTheDocument()
    expect(screen.getByText('Showing 1 of 6 sessions')).toBeInTheDocument()

    // Clear button resets search input and restores all sessions
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(searchInput).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument()
    expect(screen.getByText('Leisure Swim')).toBeInTheDocument()
    expect(screen.getByText('6 sessions')).toBeInTheDocument()

    // Match by centre name (uppercase)
    await user.type(searchInput, 'TANSLEY')
    expect(screen.getByText('Fun Swim')).toBeInTheDocument()
    expect(screen.getByText('Combo Swim - Lap Pool Only')).toBeInTheDocument()
    expect(screen.queryByText('Leisure Swim')).not.toBeInTheDocument()
    expect(screen.queryByText('Sensory Friendly Swim')).not.toBeInTheDocument()
    expect(screen.getByText('Showing 2 of 6 sessions')).toBeInTheDocument()

    // Match by sub-facility name (case-insensitive)
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    await user.type(searchInput, 'warm water')
    expect(screen.getByText('Sensory Friendly Swim')).toBeInTheDocument()
    expect(screen.queryByText('Fun Swim')).not.toBeInTheDocument()
    expect(screen.queryByText('Leisure Swim')).not.toBeInTheDocument()
  })

  it('filters by centre dropdown, narrows centre options by city, and resets centre on incompatible city switch', async () => {
    const user = userEvent.setup()
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    const centreSelect = screen.getByRole('combobox', {
      name: /Filter by community centre/i,
    })
    expect(centreSelect).toHaveValue('')

    // Sorted unique centres across all cities
    const allOptions = within(centreSelect)
      .getAllByRole('option')
      .map((opt) => opt.textContent)
    expect(allOptions).toEqual([
      'All centres',
      'Clarkson Community Centre',
      'Glen Abbey Community Centre',
      'Sixteen Mile Sports Complex',
      'Tansley Woods Community Centre',
      'YMCA Oakville',
    ])

    // Filter to Glen Abbey Community Centre (has Leisure Swim now + Parent & Tot earlier)
    await user.selectOptions(centreSelect, 'Glen Abbey Community Centre')
    expect(centreSelect).toHaveValue('Glen Abbey Community Centre')
    expect(screen.getByText('Leisure Swim')).toBeInTheDocument()
    expect(screen.queryByText('Fun Swim')).not.toBeInTheDocument()
    expect(screen.queryByText('Combo Swim')).not.toBeInTheDocument()
    expect(screen.getByText('Showing 2 of 6 sessions')).toBeInTheDocument()

    // Narrow to Oakville: centre options shrink to Oakville centres while preserving Glen Abbey selection
    await user.click(screen.getByRole('button', { name: 'Oakville' }))
    const oakvilleOptions = within(centreSelect)
      .getAllByRole('option')
      .map((opt) => opt.textContent)
    expect(oakvilleOptions).toEqual([
      'All centres',
      'Glen Abbey Community Centre',
      'Sixteen Mile Sports Complex',
    ])
    expect(centreSelect).toHaveValue('Glen Abbey Community Centre')
    expect(screen.getByText('Leisure Swim')).toBeInTheDocument()

    // Switch to Burlington: Glen Abbey is not in Burlington, so centre resets to All centres
    await user.click(screen.getByRole('button', { name: 'Burlington' }))
    const burlingtonOptions = within(centreSelect)
      .getAllByRole('option')
      .map((opt) => opt.textContent)
    expect(burlingtonOptions).toEqual(['All centres', 'Tansley Woods Community Centre'])
    expect(centreSelect).toHaveValue('')
    expect(screen.getByText('Fun Swim')).toBeInTheDocument()
    expect(screen.getByText('Combo Swim - Lap Pool Only')).toBeInTheDocument()
    expect(screen.queryByText('Leisure Swim')).not.toBeInTheDocument()

    // Switching back to Oakville keeps All centres selected (no stale centre re-applied)
    await user.click(screen.getByRole('button', { name: 'Oakville' }))
    expect(centreSelect).toHaveValue('')
    expect(screen.getByText('Leisure Swim')).toBeInTheDocument()
    expect(screen.getByText('Combo Swim')).toBeInTheDocument()
  })

  it('combines mode, city, centre, and search filters and resets all via Clear filters in empty state', async () => {
    const user = userEvent.setup()
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    const searchInput = screen.getByRole('textbox', {
      name: /Search activity, pool, or centre/i,
    })
    const centreSelect = screen.getByRole('combobox', {
      name: /Filter by community centre/i,
    })

    // Switch to Adult mode
    await user.click(screen.getByRole('button', { name: 'Adult' }))
    expect(screen.getByText('3 sessions')).toBeInTheDocument()

    // Combine city + centre + search
    await user.click(screen.getByRole('button', { name: 'Mississauga' }))
    await user.selectOptions(centreSelect, 'Clarkson Community Centre')
    await user.type(searchInput, 'lane')

    expect(screen.getByText('Lane & Leisure Swim')).toBeInTheDocument()
    expect(screen.queryByText('Adult Leisure Swim')).not.toBeInTheDocument()
    expect(screen.queryByText('Length Swim')).not.toBeInTheDocument()
    expect(screen.getByText('Showing 1 of 3 sessions')).toBeInTheDocument()

    // Narrow further to 0 results -> empty state with single Clear filters button
    await user.clear(searchInput)
    await user.type(searchInput, 'nonexistent pool')
    expect(screen.getByText('No matching adult swims')).toBeInTheDocument()
    expect(screen.getByText('Showing 0 of 3 sessions')).toBeInTheDocument()

    const clearFiltersButton = screen.getByRole('button', { name: 'Clear filters' })
    await user.click(clearFiltersButton)

    // All filters reset while remaining in Adult mode
    expect(searchInput).toHaveValue('')
    expect(centreSelect).toHaveValue('')
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('3 sessions')).toBeInTheDocument()
    expect(screen.getByText('Length Swim')).toBeInTheDocument()
    expect(screen.getByText('Adult Leisure Swim')).toBeInTheDocument()
    expect(screen.getByText('Lane & Leisure Swim')).toBeInTheDocument()
  })

  it('scrolls back to top when switching dates or modes while scrolled down', async () => {
    const user = userEvent.setup()
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    Object.defineProperty(window, 'scrollY', { value: 420, configurable: true })

    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    await user.click(screen.getByRole('button', { name: 'Tomorrow' }))
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0 })

    scrollToSpy.mockClear()
    await user.click(screen.getByRole('button', { name: 'Adult' }))
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0 })

    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })
})
