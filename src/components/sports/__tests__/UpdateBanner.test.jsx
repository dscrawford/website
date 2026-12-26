// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import UpdateBanner from '../UpdateBanner.jsx'

describe('UpdateBanner', () => {
  afterEach(cleanup)

  it('renders nothing without an update', () => {
    render(<UpdateBanner visible={false} onUpdate={() => {}} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('reloads into the new build when tapped', () => {
    const onUpdate = vi.fn()
    render(<UpdateBanner visible onUpdate={onUpdate} />)
    fireEvent.click(screen.getByRole('button', { name: /update available/i }))
    expect(onUpdate).toHaveBeenCalledTimes(1)
  })
})
