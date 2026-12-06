import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { AdminToolsPanel } from './UtilitySidebar.jsx';
import { authFetch } from '../lib/api.js';

vi.mock('../lib/api.js', () => ({ authFetch: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  authFetch.mockImplementation(async (path) => ({ ok: true, json: async () => path === '/api/admin/digest/run' ? { sentCount: 3 } : {} }));
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('manual digest button', () => {
  it('displays background progress instead of reporting premature delivery', async () => {
    authFetch.mockImplementation(async (path) => ({ ok: true, json: async () => path === '/api/admin/digest/run' ? { running: true } : path === '/api/admin/digest/status' ? { status: { running: true, success: false } } : {} }));
    render(<AdminToolsPanel currentUser={{ id: 1, isAdmin: true }} />);
    await screen.findByText('LÄUFT');
    expect(screen.getByRole('button', { name: 'Mails werden versendet…' })).toBeDisabled();
  });
  it('is hidden from normal users and makes no admin requests', () => {
    render(<AdminToolsPanel currentUser={{ id: 2, isAdmin: false }} />);
    expect(screen.queryByRole('button', { name: 'Betreuungs-Mails jetzt senden' })).not.toBeInTheDocument();
    expect(authFetch).not.toHaveBeenCalled();
  });

  it('requires confirmation and reports the number sent', async () => {
    render(<AdminToolsPanel currentUser={{ id: 1, isAdmin: true }} />);
    await screen.findByRole('button', { name: 'Betreuungs-Mails jetzt senden' });
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Betreuungs-Mails jetzt senden' }));
    expect(authFetch.mock.calls.some(([path]) => path === '/api/admin/digest/run')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Betreuungs-Mails jetzt senden' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('3 Betreuungs-Mails versendet.'));
    expect(authFetch).toHaveBeenCalledWith('/api/admin/digest/run', expect.objectContaining({ method: 'POST', body: JSON.stringify({ background: true }) }));
  });

  it('prevents double clicks and shows server errors', async () => {
    let finish;
    authFetch.mockImplementation(async (path) => path === '/api/admin/digest/run' ? new Promise((resolve) => { finish = resolve; }) : { ok: true, json: async () => ({}) });
    render(<AdminToolsPanel currentUser={{ id: 1, isAdmin: true }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Betreuungs-Mails jetzt senden' }));
    const sending = screen.getByRole('button', { name: 'Mails werden versendet…' });
    expect(sending).toBeDisabled();
    fireEvent.click(sending);
    expect(authFetch.mock.calls.filter(([path]) => path === '/api/admin/digest/run')).toHaveLength(1);
    finish({ ok: false, json: async () => ({ error: 'SMTP nicht konfiguriert' }) });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('SMTP nicht konfiguriert'));
    expect(screen.getByRole('button', { name: 'Betreuungs-Mails jetzt senden' })).not.toBeDisabled();
  });
});
