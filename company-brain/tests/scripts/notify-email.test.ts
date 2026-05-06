import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { formatEmailBody, formatEmailSubject, sendNotification, type WatcherSummary } from '../../scripts/notify-email.js';

describe('formatEmailSubject', () => {
  it('uses singular form for one issue', () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [{ id: '1', title: 't', confidence: 'High', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'new' }],
      skipped: [],
      errors: [],
    };
    expect(formatEmailSubject(summary)).toBe('[company-brain] joygram: 1 new Sentry issue triaged');
  });

  it('uses plural form for multiple issues', () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [
        { id: '1', title: 't', confidence: 'High', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'new' },
        { id: '2', title: 't', confidence: 'Low', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'escalating' },
      ],
      skipped: [],
      errors: [],
    };
    expect(formatEmailSubject(summary)).toBe('[company-brain] joygram: 2 new Sentry issues triaged');
  });
});

describe('formatEmailBody', () => {
  it('includes a numbered entry per triaged issue', () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '2026-05-06T14:30:00Z',
      triaged: [
        { id: '12345', title: 'TypeError on /generate-card-preview', confidence: 'High', hypothesis_summary: 'Likely regression from a3f2c1d.', proposal_path: '.company-brain/agent-proposals/sentry/2026-05-06/issue-12345.md', trigger: 'new' },
        { id: '12346', title: 'Lock broken on Supabase auth', confidence: 'Low', hypothesis_summary: 'Speculative — needs more data.', proposal_path: '.company-brain/agent-proposals/sentry/2026-05-06/issue-12346.md', trigger: 'escalating' },
      ],
      skipped: [],
      errors: [],
    };
    const body = formatEmailBody(summary);
    expect(body).toContain('joygram');
    expect(body).toContain('1. issue-12345');
    expect(body).toContain('TypeError on /generate-card-preview');
    expect(body).toContain('High confidence');
    expect(body).toContain('Likely regression from a3f2c1d');
    expect(body).toContain('2. issue-12346');
    expect(body).toContain('Lock broken on Supabase auth');
    expect(body).toContain('Low confidence');
    expect(body).toContain('— company-brain agent at 2026-05-06T14:30:00Z');
  });

  it('marks escalating triggers visibly', () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [
        { id: '12345', title: 't', confidence: 'High', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'escalating' },
      ],
      skipped: [],
      errors: [],
    };
    expect(formatEmailBody(summary)).toContain('escalating');
  });
});

describe('sendNotification', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'email_test_id' }),
    });
    globalThis.fetch = mockFetch as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not send when triaged is empty', async () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [],
      skipped: [],
      errors: [],
    };
    const result = await sendNotification(summary, {
      apiKey: 'fake_key',
      to: 'a@b.com',
      from: 'c@d.com',
    });
    expect(result.sent).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('POSTs to Resend with correct headers and body', async () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [
        { id: '1', title: 't', confidence: 'High', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'new' },
      ],
      skipped: [],
      errors: [],
    };
    const result = await sendNotification(summary, {
      apiKey: 'fake_key',
      to: 'a@b.com',
      from: 'c@d.com',
    });
    expect(result.sent).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer fake_key',
          'Content-Type': 'application/json',
        }),
      })
    );
    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body as string);
    expect(callBody.from).toBe('c@d.com');
    expect(callBody.to).toEqual(['a@b.com']);
    expect(callBody.subject).toContain('joygram');
  });

  it('returns sent:false when Resend returns non-2xx', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => 'Unauthorized',
    });
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [
        { id: '1', title: 't', confidence: 'High', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'new' },
      ],
      skipped: [],
      errors: [],
    };
    const result = await sendNotification(summary, {
      apiKey: 'bad_key',
      to: 'a@b.com',
      from: 'c@d.com',
    });
    expect(result.sent).toBe(false);
    expect(result.error).toContain('401');
  });

  it('returns sent:false with error when fetch throws', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'));
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [
        { id: '1', title: 't', confidence: 'High', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'new' },
      ],
      skipped: [],
      errors: [],
    };
    const result = await sendNotification(summary, {
      apiKey: 'fake_key',
      to: 'a@b.com',
      from: 'c@d.com',
    });
    expect(result.sent).toBe(false);
    expect(result.error).toContain('fetch failed');
  });
});
