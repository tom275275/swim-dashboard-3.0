import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SwimDashboardClient from '../SwimDashboardClient'
import type { Schedule } from '../../page'

const MOCK_SCHEDULE: Schedule = {
  generated_at: '2026-12-23T12:00:00Z',
  total_events: 8,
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
    // Today (2026-12-23) - Family: active now (at 10:30 local)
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
    // Today - Family: starting soon (within 90 mins of 10:30)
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
    // Today - Family: centre without address in centres map
    {
      city: 'Oakville',
      center: 'Sixteen Mile Sports Complex',
      facility: 'Pool',
      activity: 'Combo Swim',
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
    // Freeze Date only (leaving timers real so userEvent resolves immediately)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 23, 10, 30, 0))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders Family sessions by default and excludes Adult sessions', () => {
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    expect(screen.getByRole('heading', { name: /Swim Dashboard/i })).toBeInTheDocument()
    expect(screen.getByText('Leisure Swim')).toBeInTheDocument()
    expect(screen.getByText('Fun Swim')).toBeInTheDocument()
    expect(screen.getByText('Sensory Friendly Swim')).toBeInTheDocument()
    expect(screen.getByText('Combo Swim')).toBeInTheDocument()

    expect(screen.queryByText('Length Swim')).not.toBeInTheDocument()
    expect(screen.queryByText('Adult Leisure Swim')).not.toBeInTheDocument()
  })

  it('switches to Adult mode and shows adult sessions including Adult Leisure Swim', async () => {
    const user = userEvent.setup()
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    await user.click(screen.getByRole('button', { name: 'Adult' }))

    expect(screen.getByText('Length Swim')).toBeInTheDocument()
    expect(screen.getByText('Adult Leisure Swim')).toBeInTheDocument()
    expect(screen.queryByText('Leisure Swim')).not.toBeInTheDocument()
    expect(screen.queryByText('Fun Swim')).not.toBeInTheDocument()
  })

  it('highlights Open Now and Starting Soon sessions on Today only', async () => {
    const user = userEvent.setup()
    render(<SwimDashboardClient schedule={MOCK_SCHEDULE} />)

    expect(screen.getByText('OPEN NOW')).toBeInTheDocument()
    expect(screen.getByText('STARTING SOON')).toBeInTheDocument()
    expect(screen.getByText(/Later today/i)).toBeInTheDocument()

    // Switching to Tomorrow clears Today-only live status badges
    await user.click(screen.getByRole('button', { name: 'Tomorrow' }))
    expect(screen.getByText('Family Swim')).toBeInTheDocument()
    expect(screen.queryByText('OPEN NOW')).not.toBeInTheDocument()
    expect(screen.queryByText('STARTING SOON')).not.toBeInTheDocument()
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
    expect(screen.getByText('Sixteen Mile Sports Complex')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Sixteen Mile Sports Complex' })).not.toBeInTheDocument()
  })
})
