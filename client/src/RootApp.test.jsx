import { render, screen } from '@testing-library/react';
import { RootApp } from './RootApp.jsx';
import { getStoredCalendarSlug } from './lib/api.js';

vi.mock('./App.jsx', () => ({ default: () => <div>Kalender-App</div> }));
vi.mock('./components/CookieConsentBanner.jsx', () => ({ CookieConsentBanner: () => null }));

describe('calendar links from digest emails', () => {
  it('preserves the requested year and calendar', async () => {
    window.history.replaceState(null, '', '/k/family-calendar?year=2027');
    render(<RootApp />);
    expect(await screen.findByText('Kalender-App')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/app');
    expect(window.location.search).toBe('?year=2027');
    expect(getStoredCalendarSlug()).toBe('family-calendar');
  });

  it('preserves a direct link to email settings', async () => {
    window.history.replaceState(null, '', '/k/family-calendar?tab=notifications');
    render(<RootApp />);
    expect(await screen.findByText('Kalender-App')).toBeInTheDocument();
    expect(window.location.search).toBe('?tab=notifications');
    expect(getStoredCalendarSlug()).toBe('family-calendar');
  });
});
