import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import EventCard, { formatSubFacility, isEventFull } from '../EventCard'
import type { SwimEvent } from '../../page'

function makeEvent(overrides: Partial<SwimEvent> = {}): SwimEvent {
  return {
    city: 'Oakville',
    center: 'Oakville Trafalgar Community Centre',
    facility: 'Leisure Pool',
    activity: 'Leisure Swim',
    date: '2026-12-23',
    start_time: '18:30',
    end_time: '20:00',
    source: 'perfectmind',
    ...overrides,
  }
}

describe('formatSubFacility', () => {
  it('returns informative PerfectMind and YMCA sub-facilities as-is', () => {
    expect(formatSubFacility('Leisure Pool', 'Oakville Trafalgar Community Centre')).toBe(
      'Leisure Pool',
    )
    expect(formatSubFacility('Lap Pool', 'Tansley Woods Community Centre')).toBe('Lap Pool')
    expect(formatSubFacility('Pool', 'Glen Abbey Community Centre')).toBe('Pool')
  })

  it('omits empty, identical, and legacy street-address copies of the centre name', () => {
    expect(formatSubFacility('', 'Glen Abbey Community Centre')).toBeNull()
    expect(formatSubFacility('   ', 'Glen Abbey Community Centre')).toBeNull()
    expect(
      formatSubFacility('Glen Abbey Community Centre', 'Glen Abbey Community Centre'),
    ).toBeNull()
    expect(
      formatSubFacility(
        'Oakville Trafalgar Community Centre-325 Reynolds',
        'Oakville Trafalgar Community Centre',
      ),
    ).toBeNull()
  })

  it('strips redundant Mississauga centre abbreviations cleanly', () => {
    expect(formatSubFacility('Clarkson CC Warm Water Pool', 'Clarkson Community Centre')).toBe(
      'Warm Water Pool',
    )
    expect(
      formatSubFacility(
        'Carmen Corbasson CC Therapeutic Pool',
        'Carmen Corbasson Community Centre',
      ),
    ).toBe('Therapeutic Pool')
    expect(
      formatSubFacility(
        'Miss Valley CC Terry Fox Main Pool',
        'Mississauga Valley Community Centre',
      ),
    ).toBe('Terry Fox Main Pool')
    expect(
      formatSubFacility(
        'Huron Park RC Main & Therapeutic Pool',
        'Huron Park Recreation Centre',
      ),
    ).toBe('Main & Therapeutic Pool')
  })
})

describe('isEventFull', () => {
  it('detects full sessions from is_full or spots text without false positives', () => {
    expect(isEventFull({ is_full: true })).toBe(true)
    expect(isEventFull({ spots: 'Full' })).toBe(true)
    expect(isEventFull({ spots: ' full ' })).toBe(true)
    expect(isEventFull({ spots: '0 spots left' })).toBe(true)
    expect(isEventFull({ spots: '0 spot(s) left' })).toBe(true)

    expect(isEventFull({ spots: '6 spots left' })).toBe(false)
    expect(isEventFull({ spots: '10 spot(s) left' })).toBe(false)
    expect(isEventFull({ spots: '20 spots left' })).toBe(false)
    expect(isEventFull({})).toBe(false)
  })
})

describe('EventCard', () => {
  it('displays informative sub-facility label and strips Mississauga prefix', () => {
    const { rerender } = render(<EventCard event={makeEvent()} />)
    expect(screen.getByText('Leisure Pool')).toBeInTheDocument()

    rerender(
      <EventCard
        event={makeEvent({
          city: 'Mississauga',
          center: 'Clarkson Community Centre',
          facility: 'Clarkson CC Warm Water Pool',
          source: 'active_communities',
        })}
      />,
    )
    expect(screen.getByText('Warm Water Pool')).toBeInTheDocument()
    expect(screen.queryByText('Clarkson CC Warm Water Pool')).not.toBeInTheDocument()
  })

  it('hides redundant or street-address sub-facility values', () => {
    const { rerender } = render(
      <EventCard
        event={makeEvent({
          center: 'Oakville Trafalgar Community Centre',
          facility: 'Oakville Trafalgar Community Centre-325 Reynolds',
        })}
      />,
    )
    expect(
      screen.queryByText('Oakville Trafalgar Community Centre-325 Reynolds'),
    ).not.toBeInTheDocument()

    rerender(
      <EventCard
        event={makeEvent({
          center: 'Glen Abbey Community Centre',
          facility: 'Glen Abbey Community Centre',
        })}
      />,
    )
    expect(screen.getAllByText('Glen Abbey Community Centre')).toHaveLength(1)
  })

  it('renders a FULL badge with muted styling when is_full is true or spots is Full', () => {
    const { container, rerender } = render(
      <EventCard event={makeEvent({ spots: 'Full', is_full: true })} />,
    )

    expect(screen.getByText('FULL')).toBeInTheDocument()
    // Should not redundantly duplicate "Full" as remaining-spots text
    expect(screen.queryByText('Full')).not.toBeInTheDocument()
    expect(container.firstChild).toHaveClass('bg-subtle/60')

    // Also works when only spots: "full" is provided without is_full boolean
    rerender(<EventCard event={makeEvent({ spots: 'full' })} />)
    expect(screen.getByText('FULL')).toBeInTheDocument()
  })

  it('shows subtle remaining spots text when session is not full', () => {
    render(<EventCard event={makeEvent({ spots: '6 spots left' })} />)

    expect(screen.getByText('6 spots')).toHaveTextContent('6 spots left')
    expect(screen.queryByText('FULL')).not.toBeInTheDocument()
  })

  it('renders an external Details link for valid https booking_url and ignores non-https URLs', () => {
    const bookingUrl =
      'https://townofoakville.perfectmind.com/24974/Clients/BookMe4?widgetId=9defe1d4-77c5-443d-9302-4960d6d2ee7b'
    const { rerender } = render(
      <EventCard event={makeEvent({ booking_url: bookingUrl })} />,
    )

    const link = screen.getByRole('link', { name: /Details/i })
    expect(link).toHaveAttribute('href', bookingUrl)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')

    rerender(
      <EventCard event={makeEvent({ booking_url: 'javascript:alert(1)' })} />,
    )
    expect(screen.queryByRole('link', { name: /Details/i })).not.toBeInTheDocument()
  })

  it('stays backwards-compatible when optional fields are omitted (legacy schedule.json / YMCA)', () => {
    render(
      <EventCard
        event={{
          city: 'YMCA',
          center: 'YMCA Oakville',
          facility: 'Leisure Pool',
          activity: 'Family Swim',
          date: '2026-12-24',
          start_time: '10:00',
          end_time: '11:30',
          source: 'static',
        }}
        address="410 Rebecca St, Oakville, ON L6K 1K7"
      />,
    )

    expect(screen.getByText('Family Swim')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'YMCA Oakville' })).toBeInTheDocument()
    expect(screen.getByText('Leisure Pool')).toBeInTheDocument()
    expect(screen.getByText('YMCA')).toBeInTheDocument()
    expect(screen.getByText('10:00 AM')).toBeInTheDocument()
    expect(screen.getByText(/11:30 AM/)).toBeInTheDocument()
    expect(screen.queryByText('FULL')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Details/i })).not.toBeInTheDocument()
  })

  it('supports combined sensory, full, live status with remaining minutes, and booking link metadata', () => {
    render(
      <EventCard
        event={makeEvent({
          activity: 'Sensory Swim',
          spots: '0 spots left',
          is_full: true,
          booking_url: 'https://cityofburlington.perfectmind.com/22818/Clients/BookMe4?widgetId=abc',
        })}
        highlight="now"
        nowMin={19 * 60 + 15}
      />,
    )

    expect(screen.getByText('SENSORY SWIM')).toBeInTheDocument()
    expect(screen.getByText('FULL')).toBeInTheDocument()
    expect(screen.getByText('OPEN NOW')).toBeInTheDocument()
    expect(screen.getByText('· 45m left')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Details/i })).toBeInTheDocument()
  })
})
